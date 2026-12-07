/**
 * Year-End Rollover Service
 *
 * ABLAUF (Stand 07.12.2026):
 * - Automatisch: täglich 00:05 Uhr (Europe/Berlin) und bei jedem Serverstart prüft
 *   ensureYearEndRolloverForCurrentYear(), ob der Jahreswechsel des laufenden Jahres schon
 *   erfolgreich protokolliert ist — im Januar wird er sonst ausgeführt bzw. nachgeholt.
 * - Manuell: nur im Januar für das laufende Jahr (isManualYearEndRolloverAllowed).
 * - Eine Transaktion für Urlaub und Überstunden (alles oder nichts), Protokoll auch bei Fehlern.
 * - Idempotent: ein zweiter Lauf bucht nichts doppelt.
 *
 * URLAUB: Resturlaub geht unbegrenzt ins Folgejahr, kein Verfall (Anwenderentscheidung).
 * Ab dem Zieljahr 2027 wird der Übertrag laufend nachgeführt, wenn sich das Vorjahr noch
 * ändert (syncCarryoverIntoFollowingYear) — er ist kein einmaliger Schnappschuss mehr.
 *
 * ÜBERSTUNDEN: Der Saldo ist ohnehin kumulativ über alle Jahre (getOvertimeBalance). Der
 * Lauf schreibt den Stand am 31.12. nur noch als Protokollwert in
 * overtime_balance.carryoverFromPreviousYear; keine Anzeige summiert diese Spalte mehr.
 */

import logger from '../utils/logger.js';
import { bulkInitializeVacationBalances, calculateCarryoverIntoYear, getVacationBalance } from './vacationBalanceService.js';
import { bulkInitializeOvertimeBalancesForNewYear, getYearEndOvertimeBalance } from './overtimeService.js';
import { logAudit } from './auditService.js';
import { db } from '../database/connection.js';
import { getUserById } from './userService.js';
import { getCurrentDate } from '../utils/timezone.js';

interface YearEndRolloverResult {
  success: boolean;
  year: number;
  vacationUsersProcessed: number;
  overtimeUsersProcessed: number;
  errors: string[];
  executedAt: string;
}

/**
 * Perform year-end rollover for ALL active employees
 *
 * PROFESSIONAL WORKFLOW (Personio, DATEV, SAP):
 * 1. Transfer vacation days from year N to year N+1
 * 2. Transfer overtime hours from year N to year N+1
 * 3. Create audit log entries for compliance
 * 4. Send notifications to admins
 *
 * CRITICAL: Uses SQLite transactions!
 * If ANY step fails, ALL changes are rolled back (data integrity!)
 *
 * @param year New year (e.g., 2026)
 * @param executedBy Admin user ID (optional, for audit trail)
 * @returns Rollover result with processed counts and errors
 */
export function performYearEndRollover(
  year: number,
  executedBy?: number
): YearEndRolloverResult {
  logger.info(
    { year, executedBy },
    '🎊🎊🎊 YEAR-END ROLLOVER STARTED 🎊🎊🎊'
  );

  const result: YearEndRolloverResult = {
    success: false,
    year,
    vacationUsersProcessed: 0,
    overtimeUsersProcessed: 0,
    errors: [],
    executedAt: new Date().toISOString(),
  };

  try {
    // Validation: Year must be in valid range
    if (year < 2000 || year > 2100) {
      throw new Error(`Invalid year: ${year} (must be 2000-2100)`);
    }

    // Schritt 1 + 2 in EINER Transaktion: entweder Urlaub UND Überstunden werden
    // übertragen, oder gar nichts. Bis 07.12.2026 behauptete der Kopfkommentar das bereits,
    // die beiden Schritte liefen aber in getrennten Transaktionen — scheiterte Schritt 2,
    // blieb Schritt 1 gebucht. better-sqlite3 schachtelt die inneren db.transaction()-Aufrufe
    // der beiden Bulk-Funktionen als Savepoints; ein Wurf rollt alles zurück.
    const runBothSteps = db.transaction(() => {
      logger.info({ year }, '📋 STEP 1: Transferring vacation days...');
      try {
        // executedBy fehlt beim automatischen Cron-Jahreswechsel — dann ist der Auslöser
        // bewusst null (System-Automatismus), keine Admin-Buchung.
        result.vacationUsersProcessed = bulkInitializeVacationBalances(year, executedBy ?? null);
      } catch (error: unknown) {
        result.errors.push(`Vacation rollover failed: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }

      logger.info({ year }, '⏰ STEP 2: Transferring overtime hours...');
      try {
        result.overtimeUsersProcessed = bulkInitializeOvertimeBalancesForNewYear(year);
      } catch (error: unknown) {
        result.errors.push(`Overtime rollover failed: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
    });

    runBothSteps();

    logger.info(
      { vacationUsers: result.vacationUsersProcessed, overtimeUsers: result.overtimeUsersProcessed },
      '✅ Urlaub und Überstunden übertragen (gemeinsame Transaktion)'
    );

    // Success!
    result.success = true;
    logger.info(
      {
        year,
        vacationUsers: result.vacationUsersProcessed,
        overtimeUsers: result.overtimeUsersProcessed,
      },
      '🎉🎉🎉 YEAR-END ROLLOVER COMPLETED SUCCESSFULLY 🎉🎉🎉'
    );
  } catch (error: unknown) {
    result.success = false;
    const errorMsg = `Year-end rollover failed: ${error instanceof Error ? error.message : String(error)}`;
    result.errors.push(errorMsg);
    logger.error({ error, year }, '❌ YEAR-END ROLLOVER FAILED');
  }

  // Protokoll für JEDEN Lauf — auch den gescheiterten. Bis 07.12.2026 wurde nur der
  // Erfolgsfall protokolliert, und der Verlauf leitete „erfolgreich" aus einem Feld ab, das
  // nie geschrieben wurde: ein Fehlschlag war in der App unsichtbar. `success` steht jetzt
  // ausdrücklich im Eintrag; hasSuccessfulYearEndRollover() und der Verlauf lesen es.
  try {
    logAudit(
      executedBy || null,
      'create',
      'year_end_rollover',
      year,
      {
        year,
        success: result.success,
        errors: result.errors,
        vacationUsersProcessed: result.vacationUsersProcessed,
        overtimeUsersProcessed: result.overtimeUsersProcessed,
        executedAt: result.executedAt,
        executedBy: executedBy || 'cron',
      }
    );
  } catch (error: unknown) {
    logger.warn({ error }, 'Audit-Eintrag für den Jahreswechsel fehlgeschlagen');
  }

  return result;
}

/** Ein protokollierter Lauf gilt als erfolgreich, wenn `success === true` gespeichert ist.
 *  Einträge von vor dem 07.12.2026 kennen das Feld nicht — sie entstanden nur im
 *  Erfolgsfall und zählen deshalb als erfolgreich. */
function isSuccessfulAuditEntry(changes: string | null): boolean {
  try {
    const meta = JSON.parse(changes || '{}') as { success?: unknown; errors?: unknown };
    if (typeof meta.success === 'boolean') {
      return meta.success;
    }
    return !Array.isArray(meta.errors) || meta.errors.length === 0;
  } catch {
    return false;
  }
}

/**
 * Wurde der Jahreswechsel für `year` bereits erfolgreich ausgeführt?
 */
export function hasSuccessfulYearEndRollover(year: number): boolean {
  const rows = db.prepare(`
    SELECT changes FROM audit_log
    WHERE entity = 'year_end_rollover' AND entityId = ?
  `).all(year) as Array<{ changes: string | null }>;

  return rows.some((row) => isSuccessfulAuditEntry(row.changes));
}

/**
 * Darf der Jahreswechsel für `year` JETZT manuell ausgelöst werden?
 *
 * Nur für das laufende Jahr und nur im Januar (Berliner Zeit). Der Lauf ist eine Nachhol-
 * und Notfallfunktion für den Jahresanfang — im Dezember ausgelöst würde er einen Übertrag
 * aus einem noch nicht abgeschlossenen Jahr festschreiben (für 2027) bzw. den Jahreswechsel
 * 2025→2026 auf Bestandsdaten nachspielen (für 2026). Beides ist ausgeschlossen.
 */
export function isManualYearEndRolloverAllowed(year: number): { allowed: boolean; reason?: string } {
  const now = getCurrentDate();
  const currentYear = now.getFullYear();

  if (year !== currentYear) {
    return {
      allowed: false,
      reason: `Der Jahreswechsel kann nur für das laufende Jahr (${currentYear}) ausgeführt werden.`,
    };
  }

  if (now.getMonth() !== 0) {
    return {
      allowed: false,
      reason:
        `Der Jahreswechsel ${year} kann nur im Januar ${year} ausgeführt werden. ` +
        `Er läuft automatisch am 1. Januar um 00:05 Uhr und wird bei einem Serverneustart nachgeholt.`,
    };
  }

  return { allowed: true };
}

/**
 * Stellt sicher, dass der Jahreswechsel des laufenden Jahres gelaufen ist — nachholend.
 *
 * Aufgerufen um 00:05 Uhr täglich (cronService) und bei jedem Serverstart (server.ts).
 * Damit ist der Jahreswechsel garantiert, auch wenn der Server in der Silvesternacht
 * nicht lief, neu gestartet wurde oder der erste Versuch scheiterte: Der nächste Start bzw.
 * die nächste Nacht holt ihn nach.
 *
 * Wirkt nur im Januar (Berliner Zeit) und nur, solange für das laufende Jahr noch kein
 * erfolgreicher Lauf protokolliert ist. Außerhalb des Januars passiert nichts — insbesondere
 * spielt ein Deployment im Dezember 2026 nicht nachträglich den Jahreswechsel 2025→2026 nach.
 */
export function ensureYearEndRolloverForCurrentYear(
  anlass: 'zeitplan' | 'serverstart'
): 'not-due' | 'already-done' | 'executed' | 'failed' {
  const now = getCurrentDate();

  if (now.getMonth() !== 0) {
    return 'not-due';
  }

  const year = now.getFullYear();

  if (hasSuccessfulYearEndRollover(year)) {
    logger.debug({ year, anlass }, 'Jahreswechsel bereits erfolgreich protokolliert');
    return 'already-done';
  }

  logger.info({ year, anlass }, '🎊 Jahreswechsel fällig — wird ausgeführt');
  const result = performYearEndRollover(year);

  if (result.success) {
    logger.info(
      { year, anlass, vacationUsers: result.vacationUsersProcessed, overtimeUsers: result.overtimeUsersProcessed },
      '✅ YEAR-END ROLLOVER COMPLETED SUCCESSFULLY'
    );
    return 'executed';
  }

  logger.error({ year, anlass, errors: result.errors }, '❌ Jahreswechsel fehlgeschlagen — nächster Versuch beim nächsten Lauf/Start');
  return 'failed';
}

/**
 * Preview year-end rollover without making changes
 *
 * PROFESSIONAL STANDARD (Personio, DATEV, SAP):
 * - Show admin what WOULD happen before executing
 * - Calculate vacation carryover for each user
 * - Calculate overtime carryover for each user
 * - Identify potential issues (e.g., no hire date)
 *
 * @param year New year to preview (e.g., 2026)
 * @returns Preview data with user-by-user breakdown
 */
export function previewYearEndRollover(year: number): {
  year: number;
  previousYear: number;
  users: Array<{
    userId: number;
    firstName: string;
    lastName: string;
    vacationCarryover: number;
    overtimeCarryover: number;
    warnings: string[];
  }>;
} {
  const previousYear = year - 1;

  logger.info({ year, previousYear }, '🔍 Previewing year-end rollover...');

  // Get all active users
  const users = db
    .prepare('SELECT id, firstName, lastName, hireDate FROM users WHERE deletedAt IS NULL AND status = \'active\'')
    .all() as Array<{ id: number; firstName: string; lastName: string; hireDate: string }>;

  const preview = users.map((user) => {
    const warnings: string[] = [];

    // Get overtime carryover from previous year
    let overtimeCarryover = 0;
    try {
      overtimeCarryover = getYearEndOvertimeBalance(user.id, previousYear);
    } catch (error) {
      warnings.push(`Could not calculate overtime balance: ${error instanceof Error ? error.message : String(error)}`);
    }

    // Get vacation carryover from previous year
    let vacationCarryover = 0;
    try {
      const vacationBalance = getVacationBalance(user.id, previousYear);
      vacationCarryover = calculateCarryoverIntoYear(vacationBalance, year);
    } catch (error) {
      warnings.push(`Could not calculate vacation balance: ${error instanceof Error ? error.message : String(error)}`);
    }

    // Check for potential issues
    if (!user.hireDate) {
      warnings.push('Missing hire date');
    }

    const hireYear = new Date(user.hireDate).getFullYear();
    if (hireYear === year) {
      warnings.push(`Hired in ${year} - no carryover expected`);
    }

    return {
      userId: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      vacationCarryover,
      overtimeCarryover,
      warnings,
    };
  });

  logger.info({ count: preview.length }, `✅ Preview completed for ${preview.length} users`);

  return {
    year,
    previousYear,
    users: preview,
  };
}

/**
 * Get year-end rollover history from audit log
 *
 * PROFESSIONAL STANDARD (Personio, DATEV, SAP):
 * - Show when rollovers were executed
 * - Show who executed them (admin or cron)
 * - Show success/failure status
 *
 * @returns Array of rollover history entries
 */
export function getYearEndRolloverHistory(): Array<{
  year: number;
  executedAt: string;
  executedBy: string;
  vacationUsersProcessed: number;
  overtimeUsersProcessed: number;
  success: boolean;
}> {
  const history = db
    .prepare(`
      SELECT
        entityId as year,
        createdAt as executedAt,
        userId as executedById,
        changes
      FROM audit_log
      WHERE entity = 'year_end_rollover'
      ORDER BY createdAt DESC
      LIMIT 50
    `)
    .all() as Array<{
      year: number;
      executedAt: string;
      executedById: number | null;
      changes: string;
    }>;

  return history.map((entry) => {
    let metadata: { vacationUsersProcessed?: number; overtimeUsersProcessed?: number } = {};
    try {
      metadata = JSON.parse(entry.changes || '{}');
    } catch {
      metadata = {};
    }

    // Get executor name
    let executedBy = 'cron';
    if (entry.executedById) {
      const user = getUserById(entry.executedById);
      executedBy = user ? `${user.firstName} ${user.lastName}` : `User #${entry.executedById}`;
    }

    return {
      year: entry.year,
      executedAt: entry.executedAt,
      executedBy,
      vacationUsersProcessed: metadata.vacationUsersProcessed || 0,
      overtimeUsersProcessed: metadata.overtimeUsersProcessed || 0,
      success: isSuccessfulAuditEntry(entry.changes),
    };
  });
}
