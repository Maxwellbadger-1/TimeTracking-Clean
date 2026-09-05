import db from './connection.js';
import { hashPassword } from '../services/authService.js';
import logger from '../utils/logger.js';
import { requiresRealSecrets, describeEnvironment } from '../utils/environment.js';

/**
 * Seed database with initial data
 */

/**
 * Liefert das Passwort für den anzulegenden Admin (Vuln 9, Sicherheitsprüfung 05.09.2026).
 *
 * DER BEFUND: Hier stand `hashPassword('admin123')`, und `seedDatabase()` läuft bei JEDEM
 * Serverstart (`server.ts` innerhalb `startServer()`) — nicht nur bei einer Erstinstallation.
 * Auf jeder Datenbank ohne Nutzer `admin` entstand damit still ein Administrator mit einem
 * öffentlich dokumentierten Passwort. Genau so kam er auf den Green-Server: der lief ohne
 * `DATABASE_PATH` auf einer frisch angelegten `development.db`, und der Seed bestückte sie
 * beim Start (`09.1-NACHWEIS-STAGING.md`, Abschnitt 10, HTTP 200).
 *
 * WARUM ABBRUCH UND NICHT ÜBERSPRINGEN: Die Alternative — Admin auslassen und
 * weiterlaufen — hinterlässt ein System ohne jeden Zugang, das dabei gesund aussieht:
 * Der Health-Check antwortet 200, das Deployment-Log ist grün, und erst der erste
 * Anmeldeversuch schlägt fehl. Ein Abbruch beim Start ist die lautere und darum bessere
 * Fehlerart, gleiches Vorgehen wie beim SESSION_SECRET-Riegel in `server.ts`.
 *
 * KEIN RISIKO FÜR BESTEHENDE INSTALLATIONEN: `seedDatabase()` kehrt früh zurück, sobald ein
 * Nutzer `admin` oder die Adresse `admin@timetracking.local` existiert. Auf `production.db`
 * und auf `database-staging.db` ist das der Fall; diese Funktion wird dort nie erreicht.
 */
async function resolveSeedAdminPassword(): Promise<string> {
  const configured = process.env.SEED_ADMIN_PASSWORD;
  if (configured) {
    return hashPassword(configured);
  }

  if (requiresRealSecrets()) {
    throw new Error(
      `Kein Administrator vorhanden und SEED_ADMIN_PASSWORD nicht gesetzt ` +
      `(NODE_ENV=${describeEnvironment()}). Der Seed legt in dieser Umgebung keinen ` +
      'Administrator mit Standardpasswort an. Setze SEED_ADMIN_PASSWORD und starte erneut.'
    );
  }

  return hashPassword('admin123');
}

export async function seedDatabase(): Promise<void> {
  logger.info('🌱 Seeding database...');

  // Check if admin already exists (by username OR email)
  const adminByUsername = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get('admin');

  const adminByEmail = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get('admin@timetracking.local');

  if (adminByUsername || adminByEmail) {
    logger.info('✅ Admin user already exists, skipping seed');
    return;
  }

  // Create admin user
  const hashedPassword = await resolveSeedAdminPassword();

  const stmt = db.prepare(`
    INSERT INTO users (
      username,
      email,
      password,
      firstName,
      lastName,
      role,
      department,
      weeklyHours,
      vacationDaysPerYear,
      status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const result = stmt.run(
    'admin',
    'admin@timetracking.local',
    hashedPassword,
    'System',
    'Administrator',
    'admin',
    'IT',
    40,
    30,
    'active'
  );

  logger.info({ userId: result.lastInsertRowid }, '✅ Admin user created');
  logger.info('   Username: admin');
  // Hier stand bis zur Sicherheitspruefung vom 05.09.2026 die Zeile
  // logger.info('   Password: admin123') - das Passwort im Klartext im Serverlog, auf
  // jedem Deployment neu, lesbar fuer jeden mit "pm2 logs". Ersatzlos entfallen: woher das
  // Passwort kommt, weiss ohnehin nur, wer SEED_ADMIN_PASSWORD gesetzt hat.
  logger.info(
    process.env.SEED_ADMIN_PASSWORD
      ? '   Passwort: aus SEED_ADMIN_PASSWORD'
      : '   Passwort: Entwicklungsvorgabe (nur ausserhalb von Produktion und Staging)'
  );
  logger.warn('   ⚠️  IMPORTANT: Change password after first login!');

  // Seed some default departments
  const departments = ['IT', 'HR', 'Sales', 'Administration', 'Operations'];

  const deptStmt = db.prepare('INSERT OR IGNORE INTO departments (name) VALUES (?)');

  for (const dept of departments) {
    deptStmt.run(dept);
  }

  logger.info({ departments }, '✅ Default departments created');

  // Seed some default projects
  const projects = ['Internal', 'Customer Support', 'Development', 'Administration'];

  const projStmt = db.prepare('INSERT OR IGNORE INTO projects (name, active) VALUES (?, ?)');

  for (const project of projects) {
    projStmt.run(project, 1);
  }

  logger.info({ projects }, '✅ Default projects created');

  // Seed some default activities
  const activities = ['Meeting', 'Development', 'Documentation', 'Support', 'Planning'];

  const actStmt = db.prepare('INSERT OR IGNORE INTO activities (name, active) VALUES (?, ?)');

  for (const activity of activities) {
    actStmt.run(activity, 1);
  }

  logger.info({ activities }, '✅ Default activities created');

  logger.info('✅ Database seeding completed');
}
