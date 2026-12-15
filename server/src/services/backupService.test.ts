import { describe, it, expect, vi, afterEach } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';

/**
 * Begleitdatei (Manifest) zu jeder Sicherung — Plan
 * `.planning/quick/261215-bak-automatische-datensicherung/PLAN.md`, Schritt A1.
 *
 * Die nächtliche Prüfung außerhalb des Servers vergleicht die probeweise wiederhergestellte
 * Sicherung mit diesen Zahlen. Stimmen sie hier nicht exakt, schlägt dort jede Nacht ein
 * Fehlalarm an — oder schlimmer, ein echter Fehler fällt nicht auf.
 *
 * Jeder Test arbeitet auf einer eigenen Datenbank in einem Temp-Verzeichnis; das
 * Sicherungsverzeichnis (`<cwd>/../backups`) liegt ebenfalls dort, weil `process.cwd()`
 * vor dem Import umgebogen wird.
 */
describe('createBackup — Begleitdatei', () => {
  const aufraeumen: string[] = [];
  const verbindungen: Array<() => void> = [];

  afterEach(() => {
    // Mocks zuerst zurücknehmen, dann schließen: Unter Windows lässt sich der Ordner nur
    // löschen, wenn die Datenbankdatei geschlossen ist.
    vi.restoreAllMocks();
    for (const schliessen of verbindungen.splice(0)) schliessen();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
    for (const dir of aufraeumen.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function umgebung() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-backup-'));
    aufraeumen.push(dir);
    const srv = path.join(dir, 'srv');
    fs.mkdirSync(srv);
    const dbPath = path.join(dir, 'test.db');

    // Beides muss VOR dem Import stehen: Pfad und Sicherungsverzeichnis werden beim Laden
    // der Module ausgewertet.
    vi.stubEnv('DATABASE_PATH', dbPath);
    vi.spyOn(process, 'cwd').mockReturnValue(srv);
    vi.resetModules();

    const connection = await import('../database/connection.js');
    const service = await import('./backupService.js');
    verbindungen.push(() => connection.shutdownDatabase());
    return { dir, dbPath, backupDir: path.join(dir, 'backups'), db: connection.default, connection, service };
  }

  function manifestLesen(file: string) {
    const text = fs.readFileSync(file, 'utf8');
    const werte = new Map<string, string>();
    const tabellen = new Map<string, number>();
    for (const zeile of text.trim().split('\n')) {
      if (zeile.startsWith('tabelle ')) {
        const [, name, anzahl] = zeile.split(' ');
        tabellen.set(name, Number(anzahl));
      } else {
        const i = zeile.indexOf('=');
        werte.set(zeile.slice(0, i), zeile.slice(i + 1));
      }
    }
    return { text, werte, tabellen };
  }

  it('schreibt neben jede Sicherung eine Begleitdatei mit Prüfsumme, Migration und exakten Zeilenzahlen', async () => {
    const { db, service, connection } = await umgebung();

    db.prepare(
      `CREATE TABLE IF NOT EXISTS migrations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        executed_at TEXT DEFAULT (datetime('now'))
      )`
    ).run();
    db.prepare('INSERT INTO migrations (name) VALUES (?)').run('015_beispiel');
    db.prepare('INSERT INTO migrations (name) VALUES (?)').run('016_beispiel');
    db.prepare('CREATE TABLE pruef (id INTEGER PRIMARY KEY, wert TEXT)').run();
    const einfuegen = db.prepare('INSERT INTO pruef (wert) VALUES (?)');
    for (let i = 0; i < 37; i++) einfuegen.run(`Zeile ${i}`);

    const backupPath = service.createBackup();
    const manifestPath = backupPath.replace(/\.db$/, '.manifest');
    expect(fs.existsSync(manifestPath)).toBe(true);
    expect(fs.existsSync(`${manifestPath}.tmp`)).toBe(false);

    const { werte, tabellen } = manifestLesen(manifestPath);
    expect(werte.get('format')).toBe('1');
    expect(werte.get('datei')).toBe(path.basename(backupPath));
    expect(werte.get('letzte_migration')).toBe('016_beispiel');
    expect(Number(werte.get('erstellt_unix'))).toBeGreaterThan(1_700_000_000);

    // Prüfsumme = tatsächliche Kopie
    const sha = crypto.createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex');
    expect(werte.get('sha256')).toBe(sha);

    // Zeilenzahlen = das, was in der KOPIE steht — Tabelle für Tabelle, keine fehlt, keine zu viel
    connection.shutdownDatabase();
    const kopie = new Database(backupPath, { readonly: true, fileMustExist: true });
    const namen = (
      kopie
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all() as Array<{ name: string }>
    ).map((r) => r.name);
    expect([...tabellen.keys()]).toEqual(namen);
    for (const name of namen) {
      const c = (kopie.prepare(`SELECT COUNT(*) AS c FROM "${name}"`).get() as { c: number }).c;
      expect(tabellen.get(name)).toBe(c);
    }
    expect(tabellen.get('pruef')).toBe(37);
    kopie.close();
  });

  it('meldet "keine" Migration, wenn die Tabelle migrations fehlt', async () => {
    const { db, service } = await umgebung();
    db.prepare('DROP TABLE IF EXISTS migrations').run();

    const backupPath = service.createBackup();
    const { werte } = manifestLesen(backupPath.replace(/\.db$/, '.manifest'));
    expect(werte.get('letzte_migration')).toBe('keine');
  });

  it('bricht ab, wenn der WAL-Prüfpunkt blockiert ist, und legt keine Sicherung an', async () => {
    const { service, backupDir, connection } = await umgebung();
    // Auf die echte Instanz, nicht auf den Proxy `db` — der Proxy reicht Zugriffe nur durch.
    const instanz = connection.getDatabase();
    const original = instanz.pragma.bind(instanz);
    vi.spyOn(instanz, 'pragma').mockImplementation(((sql: string, options?: unknown) => {
      if (sql.startsWith('wal_checkpoint')) return [{ busy: 1, log: 5, checkpointed: 3 }];
      return original(sql, options as never);
    }) as typeof instanz.pragma);

    expect(() => service.createBackup()).toThrow(/blockiert/);
    const dateien = fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : [];
    expect(dateien.filter((f) => f.endsWith('.db') || f.endsWith('.manifest'))).toEqual([]);
  });

  it('räumt mit einer gelöschten Sicherung auch deren Begleitdatei ab', async () => {
    const { service } = await umgebung();

    const erste = service.createBackup();
    const zweite = service.createBackup();
    expect(path.basename(zweite)).not.toBe(path.basename(erste));

    service.deleteBackup(path.basename(erste));
    expect(fs.existsSync(erste)).toBe(false);
    expect(fs.existsSync(erste.replace(/\.db$/, '.manifest'))).toBe(false);
    expect(fs.existsSync(zweite.replace(/\.db$/, '.manifest'))).toBe(true);

    // Die Liste der Oberfläche zeigt weiterhin nur .db-Dateien
    expect(service.listBackups().map((b) => b.filename)).toEqual([path.basename(zweite)]);
  });

  it('nimmt beim Rotieren die Begleitdateien der abgeräumten Sicherungen mit', async () => {
    const { service, backupDir } = await umgebung();

    // 31 Sicherungen → die älteste fällt aus dem Kontingent von 30
    const pfade: string[] = [];
    for (let i = 0; i < 31; i++) pfade.push(service.createBackup());

    const dbs = fs.readdirSync(backupDir).filter((f) => f.endsWith('.db'));
    const manifeste = fs.readdirSync(backupDir).filter((f) => f.endsWith('.manifest'));
    expect(dbs).toHaveLength(30);
    expect(manifeste).toHaveLength(30);
    // Zu jeder verbliebenen Sicherung gehört genau ihre Begleitdatei
    expect(manifeste.map((m) => m.replace(/\.manifest$/, '.db')).sort()).toEqual([...dbs].sort());
  });
});

/**
 * Wiederherstellung über die App (Plan 261215-bak, Teil B1).
 *
 * Gemessen am 15.12.2026: Eine Sicherung von vor Migration 016 eingespielt → der Server lief
 * auf dem alten Schema weiter (Sonderurlaub vom CHECK abgewiesen), obwohl die Oberfläche
 * „Kein Neustart nötig" meldete. restoreBackup() holt die Migrationen jetzt selbst nach.
 */
describe('restoreBackup — Migrationen und Rollback', () => {
  const aufraeumen: string[] = [];
  const verbindungen: Array<() => void> = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const schliessen of verbindungen.splice(0)) schliessen();
    vi.doUnmock('../database/migrationRunner.js');
    vi.unstubAllEnvs();
    vi.resetModules();
    for (const dir of aufraeumen.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function umgebung() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-restore-'));
    aufraeumen.push(dir);
    const srv = path.join(dir, 'srv');
    fs.mkdirSync(srv);
    vi.stubEnv('DATABASE_PATH', path.join(dir, 'test.db'));
    vi.spyOn(process, 'cwd').mockReturnValue(srv);
    vi.resetModules();
    const connection = await import('../database/connection.js');
    const service = await import('./backupService.js');
    verbindungen.push(() => connection.shutdownDatabase());
    return { backupDir: path.join(dir, 'backups'), connection, service };
  }

  /** Alle Migrationen als angewendet verbuchen — wie auf einer Produktionsdatenbank */
  function alleMigrationenVerbuchen(db: Database.Database) {
    db.prepare(
      `CREATE TABLE IF NOT EXISTS migrations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        executed_at TEXT DEFAULT (datetime('now'))
      )`
    ).run();
    const dir = path.join(__dirname, '..', 'database', 'migrations');
    const namen = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.ts') && !/\.(test|spec)\.ts$/.test(f) && !f.endsWith('.d.ts'))
      .map((f) => f.replace(/\.ts$/, ''))
      .sort();
    const einfuegen = db.prepare('INSERT OR IGNORE INTO migrations (name) VALUES (?)');
    for (const n of namen) einfuegen.run(n);
    return namen;
  }

  const migrationen = (db: Database.Database) =>
    (db.prepare('SELECT name FROM migrations ORDER BY id').all() as Array<{ name: string }>).map((r) => r.name);

  it('holt nach dem Einspielen einer älteren Sicherung die fehlenden Migrationen nach', async () => {
    const { backupDir, connection, service } = await umgebung();
    const namen = alleMigrationenVerbuchen(connection.getDatabase());
    const juengste = namen[namen.length - 1];

    // Ältere Sicherung simulieren: Kopie, in der die jüngste Migration noch fehlt
    const aktuell = service.createBackup();
    const alt = path.join(backupDir, 'database-backup-2026-01-01_00-00-00.db');
    fs.copyFileSync(aktuell, alt);
    const kopie = new Database(alt);
    kopie.prepare('DELETE FROM migrations WHERE name = ?').run(juengste);
    kopie.pragma('wal_checkpoint(TRUNCATE)');
    kopie.close();

    await service.restoreBackup('database-backup-2026-01-01_00-00-00.db');

    const nachher = migrationen(connection.getDatabase());
    expect(nachher).toContain(juengste);
    expect(nachher).toHaveLength(namen.length);
    expect(connection.getDatabase().pragma('integrity_check', { simple: true })).toBe('ok');
    expect(fs.readdirSync(backupDir).some((f) => f.startsWith('database-before-restore-'))).toBe(true);
  });

  it('spielt bei einer gescheiterten Migration den Stand vor der Wiederherstellung zurück', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-restore-'));
    aufraeumen.push(dir);
    const srv = path.join(dir, 'srv');
    fs.mkdirSync(srv);
    vi.stubEnv('DATABASE_PATH', path.join(dir, 'test.db'));
    vi.spyOn(process, 'cwd').mockReturnValue(srv);
    vi.resetModules();
    vi.doMock('../database/migrationRunner.js', () => ({
      runMigrations: vi.fn().mockRejectedValue(new Error('Migration absichtlich gescheitert')),
    }));
    const connection = await import('../database/connection.js');
    const service = await import('./backupService.js');
    verbindungen.push(() => connection.shutdownDatabase());

    // Sicherung OHNE die Prüftabelle, danach die Prüftabelle im laufenden Stand anlegen
    const sicherung = path.basename(service.createBackup());
    const db = connection.getDatabase();
    db.prepare('CREATE TABLE pruef (id INTEGER PRIMARY KEY, wert TEXT)').run();
    for (let i = 0; i < 5; i++) db.prepare('INSERT INTO pruef (wert) VALUES (?)').run(`Zeile ${i}`);

    await expect(service.restoreBackup(sicherung)).rejects.toThrow(/absichtlich gescheitert/);

    // Der Stand VOR der Wiederherstellung ist wieder aktiv — samt der Zeilen, die nur er kannte
    const nachher = connection.getDatabase();
    expect((nachher.prepare('SELECT COUNT(*) AS c FROM pruef').get() as { c: number }).c).toBe(5);
    expect(nachher.pragma('integrity_check', { simple: true })).toBe('ok');
  });

  it('bricht bei blockiertem Prüfpunkt ab, bevor irgendetwas angefasst wird', async () => {
    const { backupDir, connection, service } = await umgebung();
    const sicherung = path.basename(service.createBackup());
    const db = connection.getDatabase();
    db.prepare('CREATE TABLE pruef (id INTEGER PRIMARY KEY)').run();
    db.prepare('INSERT INTO pruef DEFAULT VALUES').run();

    const original = db.pragma.bind(db);
    vi.spyOn(db, 'pragma').mockImplementation(((sql: string, options?: unknown) => {
      if (sql.startsWith('wal_checkpoint')) return [{ busy: 1, log: 5, checkpointed: 3 }];
      return original(sql, options as never);
    }) as typeof db.pragma);

    await expect(service.restoreBackup(sicherung)).rejects.toThrow(/nichts verändert/);
    vi.restoreAllMocks();

    expect(connection.getDatabase()).toBe(db); // dieselbe, nie geschlossene Verbindung
    expect((db.prepare('SELECT COUNT(*) AS c FROM pruef').get() as { c: number }).c).toBe(1);
    expect(fs.readdirSync(backupDir).some((f) => f.startsWith('database-before-restore-'))).toBe(false);
  });
});
