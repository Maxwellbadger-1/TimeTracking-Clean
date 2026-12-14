import Database from 'better-sqlite3';
import logger from '../utils/logger.js';

/**
 * Database Schema Definition
 * All 14 tables for TimeTracking System
 */

export function initializeDatabase(db: Database.Database): void {
  // Enable Foreign Keys
  db.pragma('foreign_keys = ON');

  // CRITICAL: Verify foreign keys are actually enabled!
  const fkStatus = db.pragma('foreign_keys', { simple: true }) as number;
  if (fkStatus !== 1) {
    throw new Error('❌ CRITICAL: Failed to enable foreign key constraints! Data integrity at risk!');
  }
  logger.info('✅ Foreign keys ENABLED and VERIFIED');

  // Enable WAL mode for multi-user support
  db.pragma('journal_mode = WAL');

  // CRITICAL: Verify WAL mode is actually enabled!
  const walMode = db.pragma('journal_mode', { simple: true }) as string;
  if (walMode.toLowerCase() !== 'wal') {
    throw new Error('❌ CRITICAL: Failed to enable WAL mode! Multi-user support unavailable!');
  }
  logger.info('✅ WAL mode ENABLED and VERIFIED');

  logger.info('📊 Initializing database schema...');

  // 1. users table
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      firstName TEXT NOT NULL,
      lastName TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'employee')),
      department TEXT,
      weeklyHours REAL NOT NULL DEFAULT 40,
      vacationDaysPerYear INTEGER DEFAULT 30,
      hireDate TEXT NOT NULL DEFAULT (date('now')),
      endDate TEXT,
      status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
      privacyConsentAt TEXT,
      createdAt TEXT DEFAULT (datetime('now')),
      deletedAt TEXT
    );
  `);

  // Migration: Add privacyConsentAt column if it doesn't exist
  try {
    db.exec(`
      ALTER TABLE users ADD COLUMN privacyConsentAt TEXT;
    `);
    logger.info('✅ Added privacyConsentAt column to users table');
  } catch (error) {
    // Column already exists - ignore error
  }

  // Migration: Add forcePasswordChange column if it doesn't exist
  try {
    db.exec(`
      ALTER TABLE users ADD COLUMN forcePasswordChange INTEGER DEFAULT 0;
    `);
    logger.info('✅ Added forcePasswordChange column to users table');
  } catch (error) {
    // Column already exists - ignore error
  }

  // Migration: Add workSchedule column if it doesn't exist (Flexible Arbeitszeitmodelle)
  // Format: JSON string {"monday":8,"tuesday":8,"wednesday":8,"thursday":8,"friday":2,"saturday":0,"sunday":0}
  // NULL = Fallback to weeklyHours/5 (for backward compatibility)
  try {
    db.exec(`
      ALTER TABLE users ADD COLUMN workSchedule TEXT DEFAULT NULL;
    `);
    logger.info('✅ Added workSchedule column to users table (Flexible Arbeitszeitmodelle)');
  } catch (error) {
    // Column already exists - ignore error
  }

  // Migration: Add position column if it doesn't exist (job title/position field)
  // Note: A SQL file also exists at database/migrations/20260208_add_position_column.sql
  // but the TypeScript migration runner does not load .sql files, so we apply it here.
  try {
    db.exec(`
      ALTER TABLE users ADD COLUMN position TEXT;
    `);
    logger.info('✅ Added position column to users table');
  } catch (error) {
    // Column already exists - ignore error
  }

  // Migration: Make email column nullable (email is optional)
  // SQLite doesn't support ALTER COLUMN, so we need to recreate the table
  try {
    // Check if migration is needed
    const tableInfo = db.pragma('table_info(users)') as Array<{ name: string; notnull: number }>;
    const emailColumn = tableInfo.find(col => col.name === 'email');

    if (emailColumn && emailColumn.notnull === 1) {
      logger.info('🔄 Migrating users table to make email optional...');

      // Temporarily disable foreign keys for migration
      db.pragma('foreign_keys = OFF');

      db.exec(`
        BEGIN TRANSACTION;

        -- Create new table with email as optional
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          email TEXT UNIQUE,
          password TEXT NOT NULL,
          firstName TEXT NOT NULL,
          lastName TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'employee')),
          department TEXT,
          weeklyHours REAL NOT NULL DEFAULT 40,
          vacationDaysPerYear INTEGER DEFAULT 30,
          hireDate TEXT NOT NULL DEFAULT (date('now')),
          endDate TEXT,
          status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
          privacyConsentAt TEXT,
          forcePasswordChange INTEGER DEFAULT 0,
          workSchedule TEXT DEFAULT NULL,
          createdAt TEXT DEFAULT (datetime('now')),
          deletedAt TEXT
        );

        -- Copy all data
        INSERT INTO users_new
        SELECT id, username, email, password, firstName, lastName, role,
               department, weeklyHours, vacationDaysPerYear, hireDate, endDate,
               status, privacyConsentAt, forcePasswordChange, workSchedule,
               createdAt, deletedAt
        FROM users;

        -- Drop old table
        DROP TABLE users;

        -- Rename new table
        ALTER TABLE users_new RENAME TO users;

        COMMIT;
      `);

      // Re-enable foreign keys
      db.pragma('foreign_keys = ON');

      logger.info('✅ Email column is now optional (nullable)');
    }
  } catch (error: any) {
    // Ensure foreign keys are re-enabled even if migration fails
    db.pragma('foreign_keys = ON');
    logger.warn({ err: error }, '⚠️ Email migration failed or already applied');
  }

  // 2. time_entries table
  db.exec(`
    CREATE TABLE IF NOT EXISTS time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      date TEXT NOT NULL,
      startTime TEXT NOT NULL,
      endTime TEXT NOT NULL,
      breakMinutes INTEGER DEFAULT 0,
      hours REAL NOT NULL,
      activity TEXT,
      project TEXT,
      location TEXT NOT NULL CHECK(location IN ('office', 'homeoffice', 'field')),
      notes TEXT,
      createdAt TEXT DEFAULT (datetime('now')),
      updatedAt TEXT,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // 3. absence_requests table
  db.exec(`
    CREATE TABLE IF NOT EXISTS absence_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('vacation', 'sick', 'unpaid', 'overtime_comp', 'special')),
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
    );
  `);

  // 4. vacation_balance table
  db.exec(`
    CREATE TABLE IF NOT EXISTS vacation_balance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      year INTEGER NOT NULL,
      entitlement REAL NOT NULL,
      carryover REAL DEFAULT 0,
      taken REAL DEFAULT 0,
      remaining REAL GENERATED ALWAYS AS (entitlement + carryover - taken) VIRTUAL,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(userId, year)
    );
  `);

  // 4b. vacation_transactions table (Urlaubs-Journal)
  //
  // Jede Bewegung auf dem Urlaubskonto wird als eigene Buchungszeile festgehalten; der
  // Saldo ist deren Summe. Vorbild ist overtime_transactions. Grund: vacation_balance.taken
  // ist ein handgepflegter Zähler — eine vergessene Gegenbuchung erzeugt dort eine stille
  // Differenz, die niemand sehen kann (2026-08: 16 verlorene Urlaubstage, drei Monate
  // unentdeckt). Siehe .planning/debug/urlaubstage-bei-ablehnung-verloren.md
  //
  // Vorzeichen: positiv = Gutschrift auf den verfügbaren Urlaub, negativ = Verbrauch.
  //
  // MUSS identisch bleiben mit migrations/007_create_vacation_transactions.ts —
  // Abweichungen zwischen schema.ts und Migration sind eine bekannte Fehlerquelle.
  db.exec(`
    CREATE TABLE IF NOT EXISTS vacation_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      year INTEGER NOT NULL,
      date TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN (
        'entitlement',
        'carryover',
        'vacation_taken',
        'vacation_reverted',
        'correction',
        'expiry'
      )),
      days REAL NOT NULL,
      description TEXT,
      referenceType TEXT CHECK(referenceType IN ('absence', 'manual', 'system', NULL)),
      referenceId INTEGER,
      balanceBefore REAL,
      balanceAfter REAL,
      createdAt TEXT DEFAULT (datetime('now')),
      createdBy INTEGER,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (createdBy) REFERENCES users(id)
    );
  `);

  // 4b2. work_period_chain_guard table (aussetzbarer Kettenriegel, DD-2 aus 13-01-PLAN.md)
  //
  // Einzeilige Steuertabelle: Waehrend der Vorperiode-waechst/Periode-verschiebt-sich-Sequenz
  // eines validFrom-Wechsels ist die Kette zwischenzeitlich zwangslaeufig inkonsistent, die
  // Trigger unten pruefen aber nach jeder Anweisung. `suspended = 1` setzt die INSERT-/
  // UPDATE-Riegel innerhalb einer db.transaction()-Klammer aus, der DELETE-Riegel bleibt
  // davon unberuehrt (absolut, nicht aussetzbar).
  //
  // MUSS identisch bleiben mit migrations/013_soft_delete_user_work_periods.ts.
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_period_chain_guard (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      suspended INTEGER NOT NULL DEFAULT 0 CHECK (suspended IN (0, 1))
    );
  `);
  db.exec(`
    INSERT OR IGNORE INTO work_period_chain_guard (id, suspended) VALUES (1, 0);
  `);

  // 4c. user_work_periods table (Arbeitszeit-Perioden)
  //
  // Historisiert weeklyHours/workSchedule statt sie flach in users zu halten (D2, REQ-20).
  // Halboffenes Intervall [validFrom, validTo) — validFrom inklusiv, validTo exklusiv,
  // laufende Periode validTo = NULL (D1). Die drei Trigger direkt darunter sind die
  // Datenbankseite von REQ-22/D3 (Überlappungs-/Lückenschutz); der partielle UNIQUE-Index
  // idx_user_work_periods_one_open erzwingt höchstens eine offene Periode je Nutzer.
  //
  // deletedAt/deletedBy (D2/D3, 13-CONTEXT.md): Soft-Delete-Fundament — eine Periode wird
  // per UPDATE ... SET deletedAt = ... weggenommen, nie per echtem DELETE. Kein
  // Tabellen-Constraint UNIQUE(userId, validFrom) mehr — der Ersatz ist der partielle Index
  // idx_user_work_periods_user_from_unique (WHERE deletedAt IS NULL), sonst wuerde eine
  // weggenommene Periode fuer immer das erneute Anlegen mit demselben validFrom blockieren.
  //
  // users.weeklyHours und users.workSchedule bleiben unangetastet (D4, REQ-21) — diese
  // Tabelle läuft nur daneben her, sie ersetzt nichts.
  //
  // MUSS identisch bleiben mit migrations/008_create_user_work_periods.ts und
  // migrations/013_soft_delete_user_work_periods.ts —
  // Abweichungen zwischen schema.ts und Migration sind eine bekannte Fehlerquelle.
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_work_periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      validFrom TEXT NOT NULL,
      validTo TEXT,
      weeklyHours REAL NOT NULL,
      workSchedule TEXT,
      note TEXT,
      createdAt TEXT DEFAULT (datetime('now')),
      createdBy INTEGER,
      deletedAt TEXT,
      deletedBy INTEGER,
      CHECK (validFrom GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      CHECK (validTo IS NULL OR validTo GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      CHECK (validTo IS NULL OR validTo > validFrom),
      CHECK (weeklyHours >= 0 AND weeklyHours <= 168),
      CHECK (deletedAt IS NULL OR deletedAt GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (createdBy) REFERENCES users(id),
      FOREIGN KEY (deletedBy) REFERENCES users(id)
    );
  `);

  db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_user_work_periods_insert_guard
    BEFORE INSERT ON user_work_periods
    BEGIN
      SELECT RAISE(ABORT, 'user_work_periods: Überlappung mit einer bestehenden Periode desselben Nutzers')
      WHERE (SELECT suspended FROM work_period_chain_guard WHERE id = 1) = 0
        AND EXISTS (
          SELECT 1 FROM user_work_periods p
          WHERE p.userId = NEW.userId
            AND p.deletedAt IS NULL
            AND (NEW.validTo IS NULL OR p.validFrom < NEW.validTo)
            AND (p.validTo   IS NULL OR NEW.validFrom < p.validTo)
        );
      SELECT RAISE(ABORT, 'user_work_periods: Lücke zur bestehenden Periodenkette desselben Nutzers')
      WHERE (SELECT suspended FROM work_period_chain_guard WHERE id = 1) = 0
        AND EXISTS (SELECT 1 FROM user_work_periods p WHERE p.userId = NEW.userId AND p.deletedAt IS NULL)
        AND NOT EXISTS (
          SELECT 1 FROM user_work_periods p
          WHERE p.userId = NEW.userId
            AND p.deletedAt IS NULL
            AND (p.validTo = NEW.validFrom
                 OR (NEW.validTo IS NOT NULL AND p.validFrom = NEW.validTo))
        );
    END;
  `);

  db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_user_work_periods_update_guard
    BEFORE UPDATE ON user_work_periods
    BEGIN
      SELECT RAISE(ABORT, 'user_work_periods: Überlappung mit einer bestehenden Periode desselben Nutzers')
      WHERE (SELECT suspended FROM work_period_chain_guard WHERE id = 1) = 0
        AND NEW.deletedAt IS NULL
        AND EXISTS (
          SELECT 1 FROM user_work_periods p
          WHERE p.userId = NEW.userId AND p.id <> NEW.id
            AND p.deletedAt IS NULL
            AND (NEW.validTo IS NULL OR p.validFrom < NEW.validTo)
            AND (p.validTo   IS NULL OR NEW.validFrom < p.validTo)
        );
      SELECT RAISE(ABORT, 'user_work_periods: Lücke zur bestehenden Periodenkette desselben Nutzers')
      WHERE (SELECT suspended FROM work_period_chain_guard WHERE id = 1) = 0
        AND NEW.deletedAt IS NULL
        AND EXISTS (SELECT 1 FROM user_work_periods p WHERE p.userId = NEW.userId AND p.id <> NEW.id AND p.deletedAt IS NULL)
        AND NOT EXISTS (
          SELECT 1 FROM user_work_periods p
          WHERE p.userId = NEW.userId AND p.id <> NEW.id
            AND p.deletedAt IS NULL
            AND (p.validTo = NEW.validFrom
                 OR (NEW.validTo IS NOT NULL AND p.validFrom = NEW.validTo))
        );
    END;
  `);

  db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_user_work_periods_delete_guard
    BEFORE DELETE ON user_work_periods
    BEGIN
      SELECT RAISE(ABORT, 'user_work_periods: Löschen würde den Nutzer ohne jede Periode zurücklassen')
      WHERE EXISTS (SELECT 1 FROM users u WHERE u.id = OLD.userId)
        AND NOT EXISTS (
          SELECT 1 FROM user_work_periods p
          WHERE p.userId = OLD.userId AND p.id <> OLD.id AND p.deletedAt IS NULL
        );
      SELECT RAISE(ABORT, 'user_work_periods: Löschen würde eine Lücke in der Periodenkette hinterlassen')
      WHERE OLD.validTo IS NOT NULL
        AND EXISTS (SELECT 1 FROM users u WHERE u.id = OLD.userId)
        AND EXISTS (SELECT 1 FROM user_work_periods p
                    WHERE p.userId = OLD.userId AND p.id <> OLD.id AND p.deletedAt IS NULL AND p.validTo = OLD.validFrom)
        AND EXISTS (SELECT 1 FROM user_work_periods p
                    WHERE p.userId = OLD.userId AND p.id <> OLD.id AND p.deletedAt IS NULL AND p.validFrom = OLD.validTo);
    END;
  `);

  // 5. overtime_balance table (MONTHLY overtime)
  db.exec(`
    CREATE TABLE IF NOT EXISTS overtime_balance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      month TEXT NOT NULL,
      targetHours REAL NOT NULL,
      actualHours REAL DEFAULT 0,
      overtime REAL GENERATED ALWAYS AS (actualHours - targetHours) VIRTUAL,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(userId, month)
    );
  `);

  // Migration: Add carryoverFromPreviousYear column if it doesn't exist (for year-end rollover)
  try {
    db.exec(`
      ALTER TABLE overtime_balance ADD COLUMN carryoverFromPreviousYear REAL DEFAULT 0;
    `);
    logger.info('✅ Added carryoverFromPreviousYear column to overtime_balance table (Year-End Rollover)');
  } catch (error) {
    // Column already exists - ignore error
  }

  // 5a. overtime_daily table (DAILY overtime tracking)
  db.exec(`
    CREATE TABLE IF NOT EXISTS overtime_daily (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      date TEXT NOT NULL,
      targetHours REAL NOT NULL,
      actualHours REAL DEFAULT 0,
      overtime REAL GENERATED ALWAYS AS (actualHours - targetHours) VIRTUAL,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(userId, date)
    );
  `);

  // 5b. overtime_weekly table (WEEKLY overtime tracking)
  db.exec(`
    CREATE TABLE IF NOT EXISTS overtime_weekly (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      week TEXT NOT NULL,
      targetHours REAL NOT NULL,
      actualHours REAL DEFAULT 0,
      overtime REAL GENERATED ALWAYS AS (actualHours - targetHours) VIRTUAL,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(userId, week)
    );
  `);

  // 6. departments table
  db.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      createdAt TEXT DEFAULT (datetime('now'))
    );
  `);

  // 7. projects table
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      active INTEGER DEFAULT 1,
      createdAt TEXT DEFAULT (datetime('now'))
    );
  `);

  // 8. activities table
  db.exec(`
    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      active INTEGER DEFAULT 1,
      createdAt TEXT DEFAULT (datetime('now'))
    );
  `);

  // 9. holidays table
  db.exec(`
    CREATE TABLE IF NOT EXISTS holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      federal INTEGER DEFAULT 1
    );
  `);

  // 10. notifications table
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT,
      read INTEGER DEFAULT 0,
      createdAt TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // 11. audit_log table
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER,
      action TEXT NOT NULL CHECK(action IN ('create', 'update', 'delete')),
      entity TEXT NOT NULL,
      entityId INTEGER,
      changes TEXT,
      createdAt TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (userId) REFERENCES users(id)
    );
  `);

  // 12. overtime_corrections table
  db.exec(`
    CREATE TABLE IF NOT EXISTS overtime_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      hours REAL NOT NULL,
      date TEXT NOT NULL,
      reason TEXT NOT NULL,
      correctionType TEXT NOT NULL CHECK(correctionType IN ('system_error', 'absence_credit', 'migration', 'manual')),
      createdBy INTEGER NOT NULL,
      approvedBy INTEGER,
      approvedAt TEXT,
      createdAt TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (createdBy) REFERENCES users(id),
      FOREIGN KEY (approvedBy) REFERENCES users(id)
    );
  `);

  // 13. work_time_accounts table
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_time_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL UNIQUE,
      currentBalance REAL DEFAULT 0,
      maxPlusHours REAL DEFAULT 50,
      maxMinusHours REAL DEFAULT -20,
      lastUpdated TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // 14. overtime_transactions table (Transaction-based overtime tracking)
  // PROFESSIONAL STANDARD (SAP SuccessFactors, Personio, DATEV):
  // - Immutable audit trail for all overtime changes
  // - Separate transactions for earned, compensation, corrections
  // - Enables "Arbeitszeitkonto" (German working time account) compliance
  db.exec(`
    CREATE TABLE IF NOT EXISTS overtime_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      date TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN (
        'worked', 'time_entry', 'vacation_credit', 'sick_credit',
        'overtime_comp_credit', 'special_credit', 'unpaid_deduction',
        'holiday_credit', 'weekend_credit', 'carry_over', 'payout',
        'correction', 'initial_balance', 'year_end_balance',
        'earned', 'compensation', 'carryover', 'unpaid_adjustment',
        'model_change'
      )),
      hours REAL NOT NULL,
      description TEXT,
      referenceType TEXT CHECK(referenceType IN ('time_entry', 'absence', 'manual', 'system', 'work_period')),
      referenceId INTEGER,
      -- reversalOf (Migration 014, DD-4 aus 13-01-PLAN.md): referenceId zeigt auf die
      -- AUSLÖSENDE Fremdentität (z. B. user_work_periods.id) und ist deshalb KEIN
      -- eindeutiger Paarbezug — beide Zeilen eines Storno-Paars tragen dieselbe
      -- referenceId. reversalOf wird ausschließlich auf der Gegenbuchung gesetzt und
      -- zeigt auf die stornierte Original-Buchungszeile (Selbstreferenz).
      -- reversedBy/reversedAt/reversedByName bekommen bewusst KEINE eigenen Spalten —
      -- sie werden im Lesepfad über einen Selbst-Join auf reversalOf abgeleitet.
      reversalOf INTEGER,
      -- WR-07 (Code-Review Phase 12): balanceBefore/balanceAfter gehören in DIESE
      -- CREATE TABLE, nicht erst in Migration 005/006/011. overtimeTransactionManager
      -- .createTransaction() schreibt beide Spalten in jedem INSERT; ohne sie wäre eine
      -- frische Installation bis zum ersten Migrationslauf nicht schreibfähig. Migration 006
      -- prüft die Spalten vor dem Kopieren (pragma table_info) und nimmt danach den
      -- hasBalanceColumns-Zweig — der Migrationspfad bleibt dadurch unverändert lauffähig.
      balanceBefore REAL,
      balanceAfter REAL,
      createdAt TEXT DEFAULT (datetime('now')),
      createdBy INTEGER,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (createdBy) REFERENCES users(id),
      FOREIGN KEY (reversalOf) REFERENCES overtime_transactions(id)
    );
  `);

  // 15. password_change_log table (Audit Trail for password changes)
  db.exec(`
    CREATE TABLE IF NOT EXISTS password_change_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      changedBy INTEGER NOT NULL,
      changeType TEXT NOT NULL CHECK(changeType IN ('self-service', 'admin-reset')),
      ipAddress TEXT,
      createdAt TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (changedBy) REFERENCES users(id)
    );
  `);

  // Create indexes for performance
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_time_entries_userId ON time_entries(userId);
    CREATE INDEX IF NOT EXISTS idx_time_entries_date ON time_entries(date);
    CREATE INDEX IF NOT EXISTS idx_absence_requests_userId ON absence_requests(userId);
    CREATE INDEX IF NOT EXISTS idx_absence_requests_status ON absence_requests(status);
    CREATE INDEX IF NOT EXISTS idx_notifications_userId ON notifications(userId);
    CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(read);
    CREATE INDEX IF NOT EXISTS idx_audit_log_userId ON audit_log(userId);
    CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity, entityId);
    CREATE INDEX IF NOT EXISTS idx_vacation_tx_user_year ON vacation_transactions(userId, year);
    CREATE INDEX IF NOT EXISTS idx_vacation_tx_reference ON vacation_transactions(referenceType, referenceId);
    CREATE INDEX IF NOT EXISTS idx_user_work_periods_user_from ON user_work_periods(userId, validFrom);
    CREATE INDEX IF NOT EXISTS idx_overtime_corrections_userId ON overtime_corrections(userId);
    CREATE INDEX IF NOT EXISTS idx_overtime_corrections_date ON overtime_corrections(date);
    CREATE INDEX IF NOT EXISTS idx_work_time_accounts_userId ON work_time_accounts(userId);
    CREATE INDEX IF NOT EXISTS idx_overtime_transactions_userId ON overtime_transactions(userId);
    CREATE INDEX IF NOT EXISTS idx_overtime_transactions_date ON overtime_transactions(date);
    CREATE INDEX IF NOT EXISTS idx_overtime_transactions_type ON overtime_transactions(type);
    CREATE INDEX IF NOT EXISTS idx_password_change_log_userId ON password_change_log(userId);
    CREATE INDEX IF NOT EXISTS idx_password_change_log_changedBy ON password_change_log(changedBy);
  `);

  // Die drei deletedAt-abhaengigen Indizes auf user_work_periods (Migration 013, D2/D3)
  // stehen ABSICHTLICH ausserhalb des obigen kombinierten db.exec()-Blocks und einzeln in
  // try/catch: Auf einer Bestandsdatenbank, die schon bis Migration 012 lief, existiert die
  // Spalte deletedAt an dieser Stelle noch nicht — initializeDatabase() laeuft immer VOR
  // runMigrations() (server.ts:212-215), CREATE TABLE IF NOT EXISTS ist auf der bestehenden
  // Tabelle ein No-Op. Ein ungeschuetzter Fehlschlag hier wuerde in einem kombinierten
  // db.exec() den kompletten restlichen Indexblock abbrechen (ALLE nachfolgenden Indizes,
  // nicht nur diese drei). Auf einer frischen Installation hat die Tabelle deletedAt von
  // Anfang an (CREATE TABLE oben) und alle drei Statements greifen sofort; auf einer
  // Bestandsdatenbank holt Migration 013 (Tabellen-Neubau, legt dieselben Indizes erneut an)
  // das fehlende Schema nach dem Start automatisch nach.
  try {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_user_work_periods_one_open ON user_work_periods(userId) WHERE validTo IS NULL AND deletedAt IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_user_work_periods_user_from_unique ON user_work_periods(userId, validFrom) WHERE deletedAt IS NULL;
      CREATE INDEX IF NOT EXISTS idx_user_work_periods_deleted ON user_work_periods(userId, deletedAt);
    `);
  } catch (error) {
    logger.warn(
      { error },
      '⏳ deletedAt-Indizes auf user_work_periods noch nicht anlegbar (Spalte fehlt bis Migration 013 gelaufen ist) — runMigrations() holt das nach'
    );
  }

  // idx_overtime_transactions_reversal_of (Migration 014, DD-4; EINDEUTIG seit Migration 015,
  // WR-11): Der Kontoauszug verbindet Original und Gegenbuchung über einen Selbst-Join
  // (LEFT JOIN overtime_transactions r ON r.reversalOf = ot.id). Der Join ist 1:n — ohne
  // Eindeutigkeit zeigte eine zweite Gegenbuchung auf dieselbe Originalzeile diese doppelt an,
  // jeweils mit anderem reversedBy. Die Invariante gehört in die Datenbank, nicht in die
  // Aufrufreihenfolge. MUSS mit Migration 014/015 identisch bleiben.
  //
  // Ansonsten dieselbe Begründung wie
  // oben bei den deletedAt-Indizes: auf einer Bestandsdatenbank ohne die Spalte reversalOf
  // wuerde ein ungeschuetzter Fehlschlag hier den kombinierten Indexblock oben nicht
  // beruehren (er steht bewusst danach), aber trotzdem den Serverstart abbrechen, bevor
  // runMigrations() die Spalte per ALTER TABLE nachruesten kann.
  try {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_overtime_transactions_reversal_of ON overtime_transactions(reversalOf) WHERE reversalOf IS NOT NULL;
    `);
  } catch (error) {
    logger.warn(
      { error },
      '⏳ idx_overtime_transactions_reversal_of noch nicht anlegbar (Spalte reversalOf fehlt bis Migration 014 gelaufen ist) — runMigrations() holt das nach'
    );
  }

  logger.info('✅ Database schema initialized successfully');
  logger.info('✅ WAL mode enabled for multi-user support');
  logger.info('✅ Foreign keys enabled');
  logger.info('✅ All 19 tables created');
  logger.info('✅ Indexes created for performance');
}
