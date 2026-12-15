import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import db, { reconnectDatabase, getDatabase } from '../database/connection.js';
import { runMigrations } from '../database/migrationRunner.js';
import { resetStaleChainGuardSuspension } from './workPeriodService.js';
import { databaseConfig } from '../config/database.js';
import { formatDate } from '../utils/timezone.js';

// Backup directory (outside server folder)
const BACKUP_DIR = path.join(process.cwd(), '../backups');
// Use the correct database path based on environment (development vs production)
const DB_PATH = databaseConfig.path;

console.log('💾 Backup Service initialized');
console.log('📁 Database path:', DB_PATH);
console.log('📁 Backup directory:', BACKUP_DIR);

/**
 * Ensure backup directory exists
 */
function ensureBackupDir(): void {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    console.log('✅ Backup directory created:', BACKUP_DIR);
  }
}

/**
 * Ein vom Client gelieferter Backup-Dateiname ist unbrauchbar.
 * Eigene Klasse, damit die Routen 400 statt 500 antworten können.
 */
export class InvalidBackupFilenameError extends Error {
  constructor(filename: string) {
    super(`Ungültiger Backup-Dateiname: ${filename}`);
    this.name = 'InvalidBackupFilenameError';
  }
}

/**
 * Löst einen Backup-Dateinamen zu einem Pfad im Backup-Verzeichnis auf — und nur dorthin.
 *
 * WARUM: Alle drei Backup-Routen (Download, Restore, Delete) reichen `req.params.filename`
 * durch. Ein blankes `path.join(BACKUP_DIR, filename)` verlässt bei `../` das Verzeichnis;
 * `/api/backup/download/..%2f..%2fdatabases%2fproduction.db` hätte die Produktionsdatenbank
 * ausgeliefert, und `DELETE` steht direkt vor einem `fs.unlinkSync`. Die bisherige, als
 * "Security check" kommentierte Prüfung testete nur Existenz, nicht Lage.
 *
 * Drei Schranken, jede für sich ausreichend:
 *   1. Der Name muss sein eigener Basename sein — schließt Trennzeichen und `..` aus.
 *   2. Endung `.db` — Begleitdateien (`-shm`/`-wal`) und alles andere sind kein Ziel.
 *   3. Der aufgelöste Pfad muss unterhalb von BACKUP_DIR liegen (Gürtel und Hosenträger,
 *      fängt auch Symlink-freie Sonderfälle wie `C:` unter Windows ab).
 *
 * Siehe `.planning/debug/backup-download-name-format.md`.
 */
function resolveBackupPath(filename: string): string {
  if (!filename || path.basename(filename) !== filename) {
    throw new InvalidBackupFilenameError(filename);
  }

  if (!filename.endsWith('.db')) {
    throw new InvalidBackupFilenameError(filename);
  }

  const resolvedDir = path.resolve(BACKUP_DIR);
  const resolvedPath = path.resolve(resolvedDir, filename);

  if (resolvedPath !== path.join(resolvedDir, filename)) {
    throw new InvalidBackupFilenameError(filename);
  }

  return resolvedPath;
}

/**
 * Zeitstempel für Backup-Dateinamen in deutscher Ortszeit (Europe/Berlin).
 *
 * WARUM NICHT `toISOString()`: Das liefert UTC. Die Backup-Liste in der App zeigt den
 * Erstellzeitpunkt dagegen über `toLocaleString('de-DE')` in Ortszeit
 * (`desktop/src/pages/BackupPage.tsx`, Spalte „Erstellt am"). Ein und dasselbe Backup
 * trug dadurch zwei verschiedene Zeiten — bei MESZ zwei Stunden auseinander — und ein
 * Backup zwischen 00:00 und 02:00 Berliner Zeit bekam sogar den Vortag in den Namen.
 * Genau an dieser Grenze feuert der nächtliche Cron (02:00, `cronService.ts`).
 * `toISOString()` zur Datumsbildung ist in `.claude/CLAUDE.md` ausdrücklich verboten.
 *
 * Format: `2026-09-03_08-14-22` — sortierbar, ohne für Windows verbotene Zeichen.
 * Siehe `.planning/debug/backup-download-name-format.md`.
 */
function backupTimestamp(): string {
  return formatDate(new Date(), 'yyyy-MM-dd_HH-mm-ss');
}

/**
 * Erzeugt einen im Backup-Verzeichnis noch nicht vergebenen Dateipfad.
 *
 * Der Zeitstempel löst auf Sekunden auf (vorher: Millisekunden). Zwei Backups in
 * derselben Sekunde — etwa der Cronlauf und ein gleichzeitiger Klick auf „Jetzt Backup
 * erstellen" — bekämen sonst denselben Namen, und `fs.copyFileSync` überschriebe das
 * erste stillschweigend. Bei Kollision wird `-2`, `-3`, … angehängt.
 */
function uniqueBackupPath(baseName: string): string {
  let candidate = path.join(BACKUP_DIR, `${baseName}.db`);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(BACKUP_DIR, `${baseName}-${counter}.db`);
    counter++;
  }
  return candidate;
}

/** Endung der Begleitdatei, die zu jeder planmäßigen Sicherung geschrieben wird */
export const MANIFEST_SUFFIX = '.manifest';

/**
 * Pfad der Begleitdatei zu einer Sicherung: `x.db` → `x.manifest`.
 */
function manifestPathFor(backupPath: string): string {
  return backupPath.replace(/\.db$/, MANIFEST_SUFFIX);
}

/**
 * Schreibt die Begleitdatei einer frischen Sicherung.
 *
 * WARUM (Plan .planning/quick/261215-bak-automatische-datensicherung): Die nächtliche
 * Prüfung außerhalb des Serverprozesses (`ops/backup/server/timetracker-backup.sh`) stellt
 * die Sicherung probeweise wieder her und vergleicht die Zeilenzahlen. Den Vergleichswert
 * darf sie NICHT selbst aus `production.db` lesen — ein fremder Prozess auf der Live-Datei
 * hat zweimal die WAL abgehängt (`.claude/CLAUDE.md`, „Produktionsdatenbank"). Deshalb zählt
 * der Server selbst, über seine eigene Verbindung.
 *
 * Muss im selben synchronen Block wie `copyFileSync` laufen: Node ist einthreadig, und
 * kein anderer Prozess schreibt in die Datei — zwischen Kopie und Zählung kann also keine
 * Schreibung liegen, der Vergleich ist exakt. Nur lesende Zugriffe.
 *
 * Format zeilenweise statt JSON, weil auf dem Server kein `jq` installiert ist.
 * Geschrieben wird erst nach `.tmp` und dann umbenannt — nie eine halbe Datei.
 */
function writeBackupManifest(backupPath: string): void {
  const tables = (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all() as Array<{ name: string }>
  ).map((row) => row.name);

  // Tabellennamen stammen aus sqlite_master, nicht aus einer Eingabe; Bezeichner lassen sich
  // nicht als Parameter binden, deshalb gequotet.
  const counts = tables.map((name) => {
    const quoted = `"${name.replace(/"/g, '""')}"`;
    const row = db.prepare(`SELECT COUNT(*) AS c FROM ${quoted}`).get() as { c: number };
    return { name, count: row.c };
  });

  let lastMigration = 'keine';
  if (tables.includes('migrations')) {
    const row = db.prepare('SELECT name FROM migrations ORDER BY id DESC LIMIT 1').get() as
      | { name: string }
      | undefined;
    lastMigration = row?.name ?? 'keine';
  }

  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex');
  const now = new Date();

  const lines = [
    'format=1',
    `erstellt_unix=${Math.floor(now.getTime() / 1000)}`,
    `erstellt_berlin=${formatDate(now, 'yyyy-MM-dd HH:mm:ss')}`,
    `datei=${path.basename(backupPath)}`,
    `sha256=${sha256}`,
    `letzte_migration=${lastMigration}`,
    ...counts.map(({ name, count }) => `tabelle ${name} ${count}`),
  ];

  const target = manifestPathFor(backupPath);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, `${lines.join('\n')}\n`, { mode: 0o600 });
  fs.renameSync(tmp, target);
}

/**
 * Create database backup
 * Returns: backup file path
 */
export function createBackup(): string {
  try {
    ensureBackupDir();

    // Dateiname mit Zeitstempel in deutscher Ortszeit (siehe backupTimestamp)
    const backupPath = uniqueBackupPath(`database-backup-${backupTimestamp()}`);
    const backupFilename = path.basename(backupPath);

    // Force checkpoint to write WAL to main database.
    //
    // Das Ergebnis wird ausgewertet (15.12.2026): better-sqlite3 wirft bei einem blockierten
    // Prüfpunkt nicht, sondern liefert busy=1. Bisher wurde danach trotzdem kopiert — die
    // Kopie hätte dann still alles gefehlt, was nur in der WAL stand. Lieber eine sichtbar
    // gescheiterte Sicherung als eine stillschweigend unvollständige.
    // Der Prüfpunkt selbst bleibt unverändert: er ist der Rettungsweg bei abgehängter WAL.
    const checkpoint = db.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number }>;
    const outcome = Array.isArray(checkpoint) ? checkpoint[0] : undefined;
    if (outcome && outcome.busy !== 0) {
      throw new Error('WAL-Prüfpunkt blockiert (busy) — Sicherung abgebrochen, sie wäre unvollständig');
    }

    // Copy database file
    fs.copyFileSync(DB_PATH, backupPath);

    // Begleitdatei im selben synchronen Block (siehe writeBackupManifest)
    writeBackupManifest(backupPath);

    console.log(`✅ Database backup created: ${backupFilename}`);

    // Clean up old backups (keep last 30)
    cleanOldBackups();

    return backupPath;
  } catch (error) {
    console.error('❌ Backup creation failed:', error);
    throw error;
  }
}

/** Präfix der planmäßigen Sicherungen (Scheduler und „Backup erstellen") */
const BACKUP_PREFIX = 'database-backup-';
/** Präfix der Sicherheitskopien, die `restoreBackup()` vor dem Überschreiben anlegt */
const PRE_RESTORE_PREFIX = 'database-before-restore-';

type BackupEntry = { filename: string; size: number; created: Date };

/**
 * Listet die Dateien eines Präfixes, neueste zuerst.
 *
 * Sortiert nach `birthtime` und nicht nach dem Namen: Der Name ist zwar seit dem
 * Ortszeit-Umbau lexikografisch sortierbar, aber die Altbestände im UTC-ISO-Schema
 * sortieren sich dazwischen falsch ein, und `-2`-Suffixe aus `uniqueBackupPath()`
 * würden vor der Datei ohne Suffix landen.
 */
function listBackupFiles(prefix: string): BackupEntry[] {
  ensureBackupDir();

  return fs
    .readdirSync(BACKUP_DIR)
    .filter((file) => file.startsWith(prefix) && file.endsWith('.db'))
    .map((file) => {
      const stats = fs.statSync(path.join(BACKUP_DIR, file));
      return { filename: file, size: stats.size, created: stats.birthtime };
    })
    .sort((a, b) => b.created.getTime() - a.created.getTime());
}

/**
 * List all backups (sorted by date, newest first)
 *
 * Liefert bewusst nur die planmäßigen Sicherungen — die Sicherheitskopien vor einem
 * Restore gehören nicht in die Auswahlliste der Oberfläche, sonst könnte man sie als
 * Wiederherstellungsziel anklicken.
 */
export function listBackups(): BackupEntry[] {
  try {
    return listBackupFiles(BACKUP_PREFIX);
  } catch (error) {
    console.error('❌ Failed to list backups:', error);
    return [];
  }
}

/**
 * Validate backup file integrity
 * Returns true if backup is valid SQLite database
 */
function validateBackupIntegrity(backupPath: string): boolean {
  try {
    // Try to open the backup file as SQLite database
    const testDb = new Database(backupPath, { readonly: true });

    // Run integrity check
    const result = testDb.pragma('integrity_check', { simple: true });
    testDb.close();

    if (result === 'ok') {
      console.log('✅ Backup integrity check passed');
      return true;
    } else {
      console.error('❌ Backup integrity check failed:', result);
      return false;
    }
  } catch (error) {
    console.error('❌ Backup validation failed:', error);
    return false;
  }
}

/**
 * Restore database from backup
 * HOT-SWAP: No server restart required!
 * WARNING: This will overwrite the current database!
 */
export async function restoreBackup(backupFilename: string): Promise<void> {
  // Der Rollback braucht beides: den Pfad der Sicherheitskopie und die Information, ob
  // die Datenbankdatei überhaupt schon angefasst wurde. Scheitert der Vorgang vor
  // `db.close()`, ist nichts passiert und ein Rollback wäre nur ein unnötiger Dateitausch.
  let safetyBackupPath: string | null = null;
  let databaseTouched = false;

  try {
    const backupPath = resolveBackupPath(backupFilename);

    if (!fs.existsSync(backupPath)) {
      throw new Error(`Backup file not found: ${backupFilename}`);
    }

    // Step 1: Validate backup integrity
    console.log('🔍 Validating backup integrity...');
    if (!validateBackupIntegrity(backupPath)) {
      throw new Error('Backup file is corrupted or invalid');
    }

    // Step 2: Create safety backup of current database
    // Zeitstempel wie beim regulären Backup in deutscher Ortszeit, damit beide
    // Dateisorten im selben Verzeichnis dieselbe Zeitbasis haben.
    safetyBackupPath = uniqueBackupPath(`${PRE_RESTORE_PREFIX}${backupTimestamp()}`);
    const safetyBackupFilename = path.basename(safetyBackupPath);

    console.log('💾 Creating safety backup...');
    // Force checkpoint to ensure WAL is written.
    // Ausgewertet wie in createBackup(): Bei busy fehlte der Sicherheitskopie der WAL-Inhalt —
    // und die Datenbank würde danach trotzdem überschrieben. Abbruch, solange noch nichts
    // angefasst ist (databaseTouched ist hier noch false, es gibt nichts zurückzurollen).
    const checkpoint = db.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number }>;
    const outcome = Array.isArray(checkpoint) ? checkpoint[0] : undefined;
    if (outcome && outcome.busy !== 0) {
      throw new Error('WAL-Prüfpunkt blockiert (busy) — Wiederherstellung abgebrochen, nichts verändert');
    }
    fs.copyFileSync(DB_PATH, safetyBackupPath);
    console.log(`✅ Safety backup created: ${safetyBackupFilename}`);

    // Step 3: Close old database connection
    console.log('🔌 Closing database connection...');
    db.close();
    // Ab hier ist der Server ohne Verbindung und die Datei wird gleich überschrieben —
    // jeder Fehler von hier an braucht den Rollback.
    databaseTouched = true;

    // Step 4: Replace database file
    console.log('📋 Replacing database file...');
    // Eine nach dem Schließen liegengebliebene WAL gehört zur ALTEN Datenbank und würde beim
    // Öffnen auf die eingespielte Sicherung angewendet. Sie ist leer bzw. bedeutungslos: der
    // Prüfpunkt in Step 2 war erfolgreich (sonst Abbruch), und zwischen Step 2 und Step 3
    // liegt keine Schreibung (synchroner Code). Ihr Inhalt steckt in der Sicherheitskopie.
    fs.rmSync(`${DB_PATH}-wal`, { force: true });
    fs.rmSync(`${DB_PATH}-shm`, { force: true });
    fs.copyFileSync(backupPath, DB_PATH);

    // Step 5: Hot-swap - reopen database connection
    console.log('🔄 Reconnecting to database...');
    reconnectDatabase();

    // Step 6: Was der Serverstart nach dem Öffnen tut, muss auch hier passieren (15.12.2026).
    // Eine Sicherung kann älter sein als der laufende Code. Ohne diesen Schritt lief der
    // Server nach dem Hot-Swap auf dem alten Schema weiter, bis jemand neu startete —
    // gemessen: Sicherung vor Migration 016 eingespielt → Sonderurlaub vom CHECK abgewiesen,
    // obwohl die Oberfläche „Kein Neustart nötig" meldete. Reihenfolge wie in server.ts:
    // erst runMigrations(), dann den Kettenriegel zurücksetzen (die Tabelle entsteht erst in
    // Migration 013). Scheitert eine Migration, greift der Rollback unten.
    console.log('🗄️  Running migrations on restored database...');
    await runMigrations(getDatabase());
    resetStaleChainGuardSuspension();

    console.log(`✅ Database restored from: ${backupFilename}`);
    console.log('✅ HOT-SWAP complete - No server restart required!');
  } catch (error) {
    console.error('❌ Restore failed:', error);

    if (databaseTouched && safetyBackupPath) {
      // Die Datenbankdatei ist möglicherweise halb überschrieben und die Verbindung ist
      // zu. Ohne Rollback bliebe der Server auf einer kaputten Datei sitzen, bis jemand
      // von Hand eingreift. Bis zum 04.09.2026 stand hier nur ein Kommentar.
      try {
        console.log('⏪ Rollback: Sicherheitskopie wird zurückgespielt...');
        // Seit dem Migrationsschritt (Step 6) kann die eingespielte Datenbank hier GEÖFFNET
        // sein und eine eigene WAL tragen. Würde die Sicherheitskopie darüberkopiert, während
        // diese WAL noch liegt, spielte SQLite sie beim Öffnen auf die Sicherheitskopie ein.
        // Deshalb erst schließen (SQLite schreibt die WAL zurück und entfernt sie), dann
        // übrig gebliebene Begleitdateien der verworfenen Datenbank entfernen. Kein anderer
        // Prozess hält die Datei — die Verbindung dieses Prozesses war die einzige.
        try {
          getDatabase().close();
        } catch {
          // Keine offene Verbindung (z. B. scheiterte schon das Öffnen) — nichts zu schließen
        }
        fs.copyFileSync(safetyBackupPath, DB_PATH);
        fs.rmSync(`${DB_PATH}-wal`, { force: true });
        fs.rmSync(`${DB_PATH}-shm`, { force: true });
        reconnectDatabase();
        console.log(`✅ Rollback erfolgreich — Stand vor dem Restore ist wieder aktiv.`);
      } catch (rollbackError) {
        // Schlimmstmöglicher Ausgang: Wiederherstellung UND Rollback gescheitert. Die
        // Meldung muss den Pfad nennen, denn ohne ihn sucht man im Ernstfall im Blindflug.
        console.error('❌ Rollback fehlgeschlagen:', rollbackError);
        console.error(
          `🚨 Datenbank in unklarem Zustand. Server stoppen und von Hand zurückspielen:\n` +
            `   cp "${safetyBackupPath}" "${DB_PATH}"`
        );
      }
    }

    throw error;
  }
}

/** Wie viele planmäßige Sicherungen aufgehoben werden */
const KEEP_BACKUPS = 30;
/**
 * Wie viele Sicherheitskopien vor Restores aufgehoben werden.
 *
 * Deutlich weniger als bei den planmäßigen Sicherungen: Diese Dateien entstehen nur bei
 * einer Wiederherstellung — ein seltener, manuell ausgelöster Vorgang. Zehn decken jede
 * realistische Kette von Rückholversuchen ab.
 */
const KEEP_PRE_RESTORE = 10;

/**
 * Räumt alte Sicherungen ab — beide Sorten, jede mit eigenem Kontingent.
 *
 * Die Sicherheitskopien werden getrennt gezählt und nicht gemeinsam mit den planmäßigen:
 * sonst verdrängte eine Kette von Restore-Versuchen die regulären Sicherungen aus dem
 * Kontingent. Bis zum 04.09.2026 fielen sie durch den Präfix-Filter und wurden überhaupt
 * nie abgeräumt — das Verzeichnis wuchs unbegrenzt.
 */
function cleanOldBackups(): void {
  for (const { prefix, keep, label } of [
    { prefix: BACKUP_PREFIX, keep: KEEP_BACKUPS, label: 'Backup' },
    { prefix: PRE_RESTORE_PREFIX, keep: KEEP_PRE_RESTORE, label: 'Sicherheitskopie' },
  ]) {
    try {
      for (const backup of listBackupFiles(prefix).slice(keep)) {
        const backupPath = path.join(BACKUP_DIR, backup.filename);
        fs.unlinkSync(backupPath);
        // Begleitdatei mitnehmen (gibt es nur bei planmäßigen Sicherungen ab 15.12.2026)
        fs.rmSync(manifestPathFor(backupPath), { force: true });
        console.log(`🗑️  ${label} abgeräumt: ${backup.filename}`);
      }
    } catch (error) {
      // Aufräumen darf das Backup selbst nie scheitern lassen — es ist bereits geschrieben.
      console.error(`⚠️  Aufräumen fehlgeschlagen (${label}):`, error);
    }
  }
}

/**
 * Get backup statistics
 */
export function getBackupStats(): {
  totalBackups: number;
  oldestBackup: Date | null;
  newestBackup: Date | null;
  totalSize: number;
} {
  const backups = listBackups();

  return {
    totalBackups: backups.length,
    oldestBackup: backups.length > 0 ? backups[backups.length - 1].created : null,
    newestBackup: backups.length > 0 ? backups[0].created : null,
    totalSize: backups.reduce((sum, backup) => sum + backup.size, 0),
  };
}

/**
 * Get full path to a backup file
 * @param filename Backup filename
 * @returns Full path to backup file
 */
export function getBackupPath(filename: string): string {
  return resolveBackupPath(filename);
}

/**
 * Delete a specific backup
 */
export function deleteBackup(backupFilename: string): void {
  try {
    const backupPath = resolveBackupPath(backupFilename);

    if (!fs.existsSync(backupPath)) {
      throw new Error(`Backup file not found: ${backupFilename}`);
    }

    // Safety check: Don't delete if it's the only backup
    const backups = listBackups();
    if (backups.length <= 1) {
      throw new Error('Cannot delete the only backup');
    }

    fs.unlinkSync(backupPath);
    fs.rmSync(manifestPathFor(backupPath), { force: true });
    console.log(`✅ Backup deleted: ${backupFilename}`);
  } catch (error) {
    console.error('❌ Failed to delete backup:', error);
    throw error;
  }
}
