import { describe, it, expect, afterAll } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { initializeDatabase } from '../schema.js';
import migration016 from './016_add_special_absence_type.js';
import { isMigrationFile } from '../migrationRunner.js';

/**
 * Verhaltensnachweis für Migration 016 (Sonderurlaub, 14.12.2026).
 *
 * Eigene Dateidatenbanken in os.tmpdir() (Muster 015): Der Altzustand — CHECK ohne 'special',
 * zusätzliche Indizes wie in Produktion, ein AUTOINCREMENT-Zähler ÜBER der höchsten ID (früher
 * gelöschte Anträge) — wird gezielt hergestellt. Der Lauf erfolgt wie im migrationRunner in
 * einer Transaktion.
 */

const OLD_TABLE_SQL = `
  CREATE TABLE absence_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('vacation', 'sick', 'unpaid', 'overtime_comp')),
    startDate TEXT NOT NULL,
    endDate TEXT NOT NULL,
    days REAL NOT NULL,
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    reason TEXT,
    adminNote TEXT,
    approvedBy INTEGER,
    approvedAt TEXT,
    createdAt TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (approvedBy) REFERENCES users(id)
  )
`;

const PRODUCTION_INDEXES = [
  'CREATE INDEX idx_absence_requests_userId ON absence_requests(userId)',
  'CREATE INDEX idx_absence_requests_status ON absence_requests(status)',
  'CREATE INDEX idx_absences_dates ON absence_requests(startDate, endDate)',
  'CREATE INDEX idx_absences_user_status ON absence_requests(userId, status, createdAt DESC)',
];

// WICHTIG: Vitest-Hooks nur innerhalb von describe(). Diese Datei liegt im Migrationsordner;
// ältere Runner-Fassungen importierten sie beim Serverstart, und ein afterAll() auf oberster
// Ebene wirft außerhalb von Vitest (siehe isMigrationFile in migrationRunner.ts).
const createdPaths: string[] = [];

function cleanupTempDatabases(): void {
  for (const p of createdPaths) {
    for (const suffix of ['', '-wal', '-shm']) {
      const file = `${p}${suffix}`;
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  }
}

function runMigration(db: Database.Database): void {
  db.transaction(() => migration016.up(db))();
}

type Row = Record<string, unknown>;

/** Frische Datenbank im Altzustand mit Bestandsdaten und einer ID-Lücke am Ende. */
function createLegacyDatabase(label: string): { db: Database.Database; userId: number } {
  const dbPath = path.join(os.tmpdir(), `mig016-${label}-${Date.now()}-${process.pid}.db`);
  createdPaths.push(dbPath);
  const db = new Database(dbPath);
  initializeDatabase(db);

  db.pragma('foreign_keys = OFF');
  db.exec('DROP TABLE absence_requests');
  db.exec(OLD_TABLE_SQL);
  for (const sql of PRODUCTION_INDEXES) db.exec(sql);
  db.pragma('foreign_keys = ON');

  const userId = Number(
    db
      .prepare(
        `INSERT INTO users (username, email, firstName, lastName, password, role, weeklyHours, hireDate)
         VALUES ('mig016', 'mig016@test.local', 'M', 'Sechzehn', 'hash', 'employee', 40, '2020-01-01')`
      )
      .run().lastInsertRowid
  );

  const insert = db.prepare(
    `INSERT INTO absence_requests (userId, type, startDate, endDate, days, status, reason, adminNote, approvedBy, approvedAt, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insert.run(userId, 'vacation', '2026-03-02', '2026-03-06', 5, 'approved', 'Ostsee', null, userId, '2026-02-01 10:00:00', '2026-01-15 09:00:00');
  insert.run(userId, 'sick', '2026-04-01', '2026-04-01', 1, 'approved', null, null, null, null, '2026-04-01 07:00:00');
  insert.run(userId, 'unpaid', '2026-05-04', '2026-05-04', 0.5, 'rejected', 'Umzug', 'kein Bedarf', userId, null, '2026-04-20 12:00:00');
  insert.run(userId, 'overtime_comp', '2026-06-01', '2026-06-02', 2, 'pending', null, null, null, null, '2026-05-30 08:30:00');
  // Zwei weitere Anträge anlegen und hart löschen → sqlite_sequence (6) liegt über MAX(id) (4).
  insert.run(userId, 'vacation', '2026-07-01', '2026-07-01', 1, 'pending', null, null, null, null, '2026-06-01 08:00:00');
  insert.run(userId, 'vacation', '2026-07-02', '2026-07-02', 1, 'pending', null, null, null, null, '2026-06-01 08:00:00');
  db.exec('DELETE FROM absence_requests WHERE id IN (5, 6)');

  return { db, userId };
}

function snapshot(db: Database.Database): {
  rows: Row[];
  indexes: Array<{ name: string; sql: string }>;
  seq: number | undefined;
} {
  return {
    rows: db.prepare('SELECT * FROM absence_requests ORDER BY id').all() as Row[],
    indexes: db
      .prepare(`SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='absence_requests' AND sql IS NOT NULL ORDER BY name`)
      .all() as Array<{ name: string; sql: string }>,
    seq: (db.prepare(`SELECT seq FROM sqlite_sequence WHERE name='absence_requests'`).get() as { seq: number } | undefined)?.seq,
  };
}

describe('Migration 016: Sonderurlaub (special) in absence_requests', () => {
  afterAll(cleanupTempDatabases);

  it('Altzustand weist special ab (Vorbedingung des Tests)', () => {
    const { db, userId } = createLegacyDatabase('pre');
    expect(() =>
      db
        .prepare(`INSERT INTO absence_requests (userId, type, startDate, endDate, days, status) VALUES (?, 'special', '2026-08-03', '2026-08-03', 1, 'approved')`)
        .run(userId)
    ).toThrow(/CHECK constraint failed/);
    db.close();
  });

  it('übernimmt jede Zeile in jeder Spalte, alle Indizes wortgleich und den Zählerstand', () => {
    const { db } = createLegacyDatabase('copy');
    const before = snapshot(db);
    expect(before.seq).toBe(6);
    expect(before.rows).toHaveLength(4);

    runMigration(db);

    const after = snapshot(db);
    expect(after.rows).toEqual(before.rows);
    expect(after.indexes).toEqual(before.indexes);
    expect(after.seq).toBe(6);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });

  it('danach ist special erlaubt, eine neue Zeile bekommt id 7 (keine Wiederverwendung von 5/6), unbekannte Arten bleiben verboten', () => {
    const { db, userId } = createLegacyDatabase('after');
    runMigration(db);

    const id = Number(
      db
        .prepare(`INSERT INTO absence_requests (userId, type, startDate, endDate, days, status) VALUES (?, 'special', '2026-08-03', '2026-08-03', 1, 'approved')`)
        .run(userId).lastInsertRowid
    );
    expect(id).toBe(7);

    expect(() =>
      db
        .prepare(`INSERT INTO absence_requests (userId, type, startDate, endDate, days, status) VALUES (?, 'holiday', '2026-08-04', '2026-08-04', 1, 'approved')`)
        .run(userId)
    ).toThrow(/CHECK constraint failed/);
    db.close();
  });

  it('ON DELETE CASCADE zu users bleibt erhalten', () => {
    const { db, userId } = createLegacyDatabase('cascade');
    runMigration(db);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    expect((db.prepare('SELECT COUNT(*) c FROM absence_requests').get() as { c: number }).c).toBe(0);
    db.close();
  });

  it('ist idempotent: zweiter Lauf ändert nichts', () => {
    const { db } = createLegacyDatabase('twice');
    runMigration(db);
    const first = snapshot(db);
    const sqlFirst = (db.prepare(`SELECT sql FROM sqlite_master WHERE name='absence_requests'`).get() as { sql: string }).sql;
    runMigration(db);
    expect(snapshot(db)).toEqual(first);
    expect((db.prepare(`SELECT sql FROM sqlite_master WHERE name='absence_requests'`).get() as { sql: string }).sql).toBe(sqlFirst);
    db.close();
  });

  it('frische Datenbank aus schema.ts: Migration ist ein No-Op', () => {
    const dbPath = path.join(os.tmpdir(), `mig016-fresh-${Date.now()}-${process.pid}.db`);
    createdPaths.push(dbPath);
    const db = new Database(dbPath);
    initializeDatabase(db);
    const sqlBefore = (db.prepare(`SELECT sql FROM sqlite_master WHERE name='absence_requests'`).get() as { sql: string }).sql;
    expect(sqlBefore).toContain("'special'");
    runMigration(db);
    expect((db.prepare(`SELECT sql FROM sqlite_master WHERE name='absence_requests'`).get() as { sql: string }).sql).toBe(sqlBefore);
    db.close();
  });

  it('abweichende Tabellendefinition: Abbruch, Tabelle und Daten unverändert', () => {
    const { db } = createLegacyDatabase('deviant');
    // Simuliert einen unbekannten Zustand: eine zusätzliche Art im CHECK.
    db.pragma('foreign_keys = OFF');
    db.exec('ALTER TABLE absence_requests RENAME TO ar_old');
    db.exec(OLD_TABLE_SQL.replace("'overtime_comp')", "'overtime_comp', 'other')"));
    db.exec('INSERT INTO absence_requests SELECT * FROM ar_old');
    db.exec('DROP TABLE ar_old');
    db.pragma('foreign_keys = ON');
    const before = snapshot(db);
    const sqlBefore = (db.prepare(`SELECT sql FROM sqlite_master WHERE name='absence_requests'`).get() as { sql: string }).sql;

    expect(() => runMigration(db)).toThrow(/erwarteter CHECK nicht genau einmal/);

    expect((db.prepare(`SELECT sql FROM sqlite_master WHERE name='absence_requests'`).get() as { sql: string }).sql).toBe(sqlBefore);
    expect(snapshot(db).rows).toEqual(before.rows);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name='absence_requests_new'`).get()).toBeUndefined();
    db.close();
  });

  it('ein Trigger auf der Tabelle führt zum Abbruch statt zu seinem stillen Verlust', () => {
    const { db } = createLegacyDatabase('trigger');
    db.exec(`CREATE TRIGGER trg_test AFTER INSERT ON absence_requests BEGIN SELECT 1; END`);
    expect(() => runMigration(db)).toThrow(/unerwartete Trigger/);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name='trg_test'`).get()).toBeDefined();
    db.close();
  });
});

describe('migrationRunner.isMigrationFile — Testdateien werden nie als Migration geladen', () => {
  it('lädt Migrationen, aber keine Tests und keine Typdeklarationen', () => {
    expect(isMigrationFile('016_add_special_absence_type.ts')).toBe(true);
    expect(isMigrationFile('016_add_special_absence_type.js')).toBe(true);
    expect(isMigrationFile('016_add_special_absence_type.test.ts')).toBe(false);
    expect(isMigrationFile('015_unique_reversal_of_index.test.js')).toBe(false);
    expect(isMigrationFile('016_add_special_absence_type.d.ts')).toBe(false);
    expect(isMigrationFile('README.md')).toBe(false);
  });

  it('der Migrationsordner enthält genau die erwarteten Migrationen ohne Testdateien', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const loaded = fs.readdirSync(dir).filter(isMigrationFile);
    expect(loaded).toContain('016_add_special_absence_type.ts');
    expect(loaded.some((f) => f.includes('.test.'))).toBe(false);
  });
});
