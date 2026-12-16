import { db } from '../database/connection.js';
import type { AbsenceRequest, UserPublic } from '../types/index.js';
import logger from '../utils/logger.js';
import { countWorkingDaysBetween, countAbsenceDaysForUser, getDailyTargetHours, getDayName, calculateAbsenceHoursWithWorkSchedule } from '../utils/workingDays.js';
import { validateDateString } from '../utils/validation.js';
import { getUserById, getUserByIdIncludingDeleted } from './userService.js';
// CR-01 (Phase 14.1): `getAvailableOvertimeBalance` = Saldo abzueglich der bereits fuer
// genehmigte Ausgleichstage verplanten Stunden. Nur die PRUEFUNG benutzt diese Groesse;
// `getOvertimeBalance` bleibt fuer alle Anzeigewerte unveraendert im Einsatz.
import { getAvailableOvertimeBalance } from './overtimeTransactionService.js';
import { broadcastEvent } from '../websocket/server.js';
import { formatDate, getCurrentYear } from '../utils/timezone.js';
import { recordVacationTransaction } from './vacationTransactionService.js';
import { calculateCarryoverIntoYear, calculateProRataVacationDays, upsertVacationBalance } from './vacationBalanceService.js';
import { createWorkPeriodContext } from './workPeriodContext.js';
// BL-02 (Phase 14.1, D-02) — STATISCHER ESM-IMPORT STATT CommonJS-Aufruf.
//
// Warum der frueher hier stehende CommonJS-Aufruf nie lief: Dieses Modul laeuft als ES-Modul
// (`server/package.json` -> `"type": "module"`, `server/tsconfig.json` -> `"module": "ESNext"`).
// Dort ist `require` schlicht nicht definiert; die beiden frueheren Aufrufe im Loeschpfad
// warfen sofort einen ReferenceError, den ein umgebendes catch nur weglogte. Nach aussen sah
// die Loeschung erfolgreich aus, waehrend die Neuberechnung nie lief. Es gibt in diesem
// Projekt keine CommonJS-Zwischenschicht — der alte Begruendungskommentar war sachlich falsch.
//
// Warum statisch und nicht `await import(...)`: `deleteAbsenceRequest`,
// `revertBalancesAfterDeletion` und `deleteSickLeaveTimeEntries` sind synchron. Ein
// dynamischer Import haette alle drei auf async umgestellt und saemtliche Aufrufer
// (`routes/absences.ts`, drei Testdateien) nachgezogen — ein Signaturwechsel ohne fachlichen
// Gewinn.
//
// Warum der Zyklus traegt: `absenceService` und `userService` bilden ueber
// `getUserById`/`getVacationBalance` bereits heute einen statischen ESM-Zyklus, der in der
// Produktion laeuft. Dieser Import schliesst in genau diesen bestehenden Zyklus hinein
// (absenceService -> overtimeService -> userService -> absenceService) und fuehrt keine neue
// Zyklusklasse ein. Keine der beiden Dateien verbraucht importierte Bindungen auf Top-Level;
// `updateMonthlyOvertime` und `updateAllOvertimeLevels` sind gehoistete
// `export function`-Deklarationen und werden ausschliesslich in Funktionskoerpern gerufen.
// Eine tsx-Ladeprobe belegt das zur Laufzeit (14.1-NACHWEIS-BL02.md, Abschnitt 4).
//
// VERBINDLICH FUER PLAN 14.1-03 (BL-05): Dieser Stil ist der einzige in dieser Datei fuer den
// Loesch- und Anlegepfad. Kein zweiter Importstil.
import { updateMonthlyOvertime, updateAllOvertimeLevels } from './overtimeService.js';

/**
 * Absence Service
 * Business Logic for Absence Management (Vacation, Sick Leave, etc.)
 */

interface AbsenceRequestCreateInput {
  userId: number;
  type: 'vacation' | 'sick' | 'unpaid' | 'overtime_comp' | 'special';
  startDate: string;
  endDate: string;
  reason?: string;
  /**
   * Nur für `type === 'special'` (Sonderurlaub) und dort Pflicht: der Administrator, der den
   * Sonderurlaub vergibt. Sonderurlaub wird nicht beantragt, sondern vergeben — er entsteht
   * sofort als genehmigt, mit diesem Admin als Genehmigendem (`approvedBy`/`approvedAt`).
   * Die Berechtigung (nur Admins) prüft die Route; dieser Service lehnt Sonderurlaub ohne
   * Genehmigenden zusätzlich ab, damit kein zweiter Aufrufer die Sperre umgehen kann.
   */
  approvedBy?: number;
}

/**
 * Abwesenheitsarten, deren Tage Feiertage NICHT mitzählen (Urlaubsregel). Krankheit und
 * unbezahlter Urlaub zählen Feiertage bewusst mit (siehe createAbsenceRequest).
 */
const HOLIDAY_EXCLUDING_TYPES: ReadonlySet<string> = new Set(['vacation', 'overtime_comp', 'special']);

/** Deutsche Bezeichnung je Abwesenheitsart — für Fehler- und Hinweistexte dieses Services. */
const ABSENCE_TYPE_LABELS: Record<string, string> = {
  vacation: 'Urlaub',
  sick: 'Krankmeldung',
  overtime_comp: 'Überstundenausgleich',
  unpaid: 'Unbezahlter Urlaub',
  special: 'Sonderurlaub',
};

/**
 * Tage eines Abwesenheitszeitraums nach dem an jedem Tag gültigen Arbeitszeitmodell
 * (`countAbsenceDaysForUser`, periodengetreu). Eine Stelle für Anlegen, Aufteilen und Ändern.
 */
function countDaysForAbsence(
  user: UserPublic,
  type: string,
  startDate: string,
  endDate: string
): number {
  return countAbsenceDaysForUser(user, startDate, endDate, createWorkPeriodContext(), {
    excludeHolidays: HOLIDAY_EXCLUDING_TYPES.has(type),
  });
}

interface AbsenceRequestUpdateInput {
  startDate?: string;
  endDate?: string;
  reason?: string;
  adminNote?: string;
}

interface VacationBalance {
  id: number;
  userId: number;
  year: number;
  entitlement: number;
  carryover: number;
  taken: number;
  pending: number;
  remaining: number;
}

/**
 * Calculate number of business days between two dates (excluding weekends)
 * DEPRECATED: Use countWorkingDaysBetween() from workingDays.ts instead
 * This function is kept for backwards compatibility but delegates to the canonical implementation
 */
export function calculateBusinessDays(startDate: string, endDate: string): number {
  logger.debug('🔥🔥🔥 CALCULATE BUSINESS DAYS DEBUG 🔥🔥🔥');
  logger.debug({ startDate, endDate }, '📥 Input dates');

  // IMPORTANT: Delegate to countWorkingDaysBetween (SSOT)
  // This ensures consistent holiday exclusion across the entire system
  const count = countWorkingDaysBetween(startDate, endDate);

  logger.debug({ count }, '📊 TOTAL BUSINESS DAYS');
  logger.debug('🔥🔥🔥 END CALCULATE BUSINESS DAYS 🔥🔥🔥');
  return count;
}

/**
 * Check if date is a holiday
 */
export function isHoliday(date: string): boolean {
  const query = 'SELECT id FROM holidays WHERE date = ?';
  const result = db.prepare(query).get(date);
  return !!result;
}

/**
 * Calculate vacation days (business days - holidays)
 * DEPRECATED: Use countWorkingDaysBetween() from workingDays.ts instead
 * This function is kept for backwards compatibility but delegates to the canonical implementation
 */
export function calculateVacationDays(startDate: string, endDate: string): number {
  // SECURITY: Validate date strings to prevent SQL injection and data corruption
  validateDateString(startDate, 'startDate');
  validateDateString(endDate, 'endDate');

  logger.debug('🔥🔥🔥 CALCULATE VACATION DAYS DEBUG 🔥🔥🔥');
  logger.debug({ startDate, endDate }, '📥 Input dates');

  // IMPORTANT: Delegate to countWorkingDaysBetween (SSOT)
  // This ensures consistent holiday exclusion across the entire system
  const count = countWorkingDaysBetween(startDate, endDate);

  logger.debug({ count }, '📊 TOTAL VACATION DAYS');
  logger.debug('🔥🔥🔥 END CALCULATE VACATION DAYS 🔥🔥🔥');
  return count;
}

/**
 * Validate absence request dates
 */
export function validateAbsenceDates(data: {
  startDate: string;
  endDate: string;
}): { valid: boolean; error?: string } {
  // Date format validation
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(data.startDate)) {
    return { valid: false, error: 'Invalid start date format (use YYYY-MM-DD)' };
  }
  if (!dateRegex.test(data.endDate)) {
    return { valid: false, error: 'Invalid end date format (use YYYY-MM-DD)' };
  }

  // Parse dates
  const startDate = new Date(data.startDate);
  const endDate = new Date(data.endDate);

  // Check start date is not before end date
  if (startDate > endDate) {
    return { valid: false, error: 'End date must be after start date' };
  }

  return { valid: true };
}

/**
 * Check if there are any overlapping absences for this user
 * Returns conflicting absence if found, null otherwise
 */
export function checkOverlappingAbsence(
  userId: number,
  startDate: string,
  endDate: string,
  excludeId?: number
): AbsenceRequest | null {
  // SIMPLIFIED OVERLAP LOGIC (Standard interval overlap formula)
  // Two intervals [A_start, A_end] and [B_start, B_end] overlap if:
  //   A_start <= B_end AND A_end >= B_start
  // This handles ALL cases: partial overlap, full overlap, and containment
  const query = `
    SELECT *
    FROM absence_requests
    WHERE userId = ?
      AND id != ?
      AND status IN ('approved', 'pending')
      AND date(startDate) <= date(?)
      AND date(endDate) >= date(?)
  `;

  const absence = db.prepare(query).get(
    userId,
    excludeId || 0,
    endDate,      // existing.startDate <= new.endDate
    startDate     // existing.endDate >= new.startDate
  ) as AbsenceRequest | undefined;

  return absence || null;
}

/**
 * Check if there are any time entries in the absence period
 * Returns { hasEntries: boolean, totalHours: number, dates: string[] }
 */
export function checkTimeEntriesInPeriod(
  userId: number,
  startDate: string,
  endDate: string
): { hasEntries: boolean; totalHours: number; dates: string[] } {
  const query = `
    SELECT date, SUM(hours) as hours
    FROM time_entries
    WHERE userId = ?
      AND date(date) BETWEEN date(?) AND date(?)
    GROUP BY date
  `;

  const entries = db.prepare(query).all(userId, startDate, endDate) as Array<{
    date: string;
    hours: number;
  }>;

  if (entries.length === 0) {
    return { hasEntries: false, totalHours: 0, dates: [] };
  }

  const totalHours = entries.reduce((sum, entry) => sum + entry.hours, 0);
  const dates = entries.map(e => e.date);

  return { hasEntries: true, totalHours, dates };
}

/**
 * Tage, gegen die ein NEUER Urlaubsantrag für `year` geprüft wird (seit 16.12.2026).
 *
 * Für ein künftiges Jahr zählt ein positiver Übertrag noch nicht. Er folgt laufend dem Rest
 * des Vorjahres (syncCarryoverIntoFollowingYear) — dieselben Tage standen damit zweimal zur
 * Verfügung: im Dezember 2026 als Rest 2026 und zugleich als Übertrag im Konto 2027. Wer 2027
 * bis auf den Übertrag verplante und danach die Resttage 2026 nahm, rutschte 2027 ins Minus,
 * ohne dass eine Prüfung anschlug. Ab dem 01.01. ist das Jahr das laufende, der Übertrag zählt
 * dann normal. Ein negativer Übertrag mindert weiterhin (vorsichtig gerechnet).
 *
 * Die App rechnet im Antragsformular dieselbe Regel nach (desktop/src/utils/vacationYearSplit.ts,
 * `availableForNewVacation`).
 */
export function availableForNewVacation(
  balance: { remaining: number; carryover: number },
  year: number,
  currentYear: number
): number {
  const remaining = Number(balance.remaining) || 0;
  if (year <= currentYear) {
    return remaining;
  }
  return remaining - Math.max(0, Number(balance.carryover) || 0);
}

/**
 * Tage in offenen Urlaubsanträgen eines Jahres (seit 16.12.2026).
 *
 * Offene Anträge buchen nichts aufs Konto (`remaining` enthält sie nicht). Bis dahin wurde jeder
 * neue Antrag nur gegen `remaining` geprüft und die Genehmigung prüfte gar nicht: Bei 15 von 18
 * Tagen offen beantragt ging ein weiterer Antrag über 18 Tage durch, und wer alles genehmigte,
 * landete im Minus. Urlaub über den Jahreswechsel liegt seit `createAbsenceRequestSplitByYear`
 * je Jahr in einem eigenen Antrag, das Startjahr ist also das Kontojahr.
 *
 * @param excludeRequestId ein Antrag, der nicht mitzählt
 */
export function getPendingVacationDays(userId: number, year: number, excludeRequestId?: number): number {
  const row = db.prepare(`
    SELECT COALESCE(SUM(days), 0) AS total
    FROM absence_requests
    WHERE userId = ? AND type = 'vacation' AND status = 'pending'
      AND startDate >= ? AND startDate <= ?
      AND id != ?
  `).get(userId, `${year}-01-01`, `${year}-12-31`, excludeRequestId ?? -1) as { total: number };
  return Number(row.total) || 0;
}

/**
 * Check if user has enough vacation days
 *
 * Seit 16.12.2026 abzüglich offener Anträge desselben Jahres (getPendingVacationDays).
 */
export function hasEnoughVacationDays(
  userId: number,
  year: number,
  requestedDays: number
): boolean {
  logger.debug('🔥🔥🔥 hasEnoughVacationDays DEBUG 🔥🔥🔥');
  logger.debug({ userId, year, requestedDays }, '📌 Input parameters');

  let balance = getVacationBalance(userId, year);
  logger.debug({ balance }, '📊 balance from DB');

  // Auto-initialize if not exists
  if (!balance) {
    logger.warn('⚠️ NO VACATION BALANCE FOUND - Auto-initializing...');
    try {
      balance = initializeVacationBalance(userId, year);
      logger.info({ balance }, '✅ Vacation balance initialized');
    } catch (error) {
      logger.error({ err: error }, '❌ Failed to initialize vacation balance');
      return false;
    }
  }

  const pending = getPendingVacationDays(userId, year);
  const available = availableForNewVacation(balance, year, getCurrentYear()) - pending;

  logger.debug({ remaining: balance.remaining, carryover: balance.carryover, pending, available, requestedDays, hasEnough: available >= requestedDays }, '📊 Comparison');
  logger.debug('🔥🔥🔥 END hasEnoughVacationDays DEBUG 🔥🔥🔥');

  return available >= requestedDays;
}

interface PaginatedResult<T> {
  rows: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}

/**
 * Get all absence requests (with optional filters)
 * Includes user information (firstName, lastName, initials) via JOIN
 * @deprecated Use getAbsenceRequestsPaginated for better performance
 */
export function getAllAbsenceRequests(filters?: {
  userId?: number;
  status?: string;
  type?: string;
}): AbsenceRequest[] {
  let query = `
    SELECT
      ar.*,
      u.firstName,
      u.lastName,
      u.email,
      SUBSTR(u.firstName, 1, 1) || SUBSTR(u.lastName, 1, 1) as userInitials
    FROM absence_requests ar
    LEFT JOIN users u ON ar.userId = u.id
    WHERE u.deletedAt IS NULL
  `;
  const params: unknown[] = [];

  if (filters?.userId) {
    query += ' AND ar.userId = ?';
    params.push(filters.userId);
  }

  if (filters?.status) {
    query += ' AND ar.status = ?';
    params.push(filters.status);
  }

  if (filters?.type) {
    query += ' AND ar.type = ?';
    params.push(filters.type);
  }

  query += ' ORDER BY ar.createdAt DESC';

  return db.prepare(query).all(...params) as AbsenceRequest[];
}

/**
 * Get absence requests, optionally paginated (offset-based).
 *
 * `limit` gesetzt → Seiten zu höchstens 100 Zeilen wie bisher.
 * `limit` nicht gesetzt → alle passenden Zeilen. Die Abwesenheitsseite und die offenen Anträge
 * im Admin-Dashboard fragen ohne `limit` an und rechnen ihre Kacheln aus der Antwort; mit dem
 * früheren Standard von 30 Zeilen fielen ältere Anträge still aus Liste und Zählung.
 */
export function getAbsenceRequestsPaginated(options: {
  userId?: number;
  status?: string;
  type?: string;
  year?: number;
  month?: number;  // Optional: filter by specific month (1-12)
  page?: number;
  limit?: number;
}): PaginatedResult<AbsenceRequest> {
  const paginate = options.limit !== undefined;
  const page = paginate ? (options.page || 1) : 1;
  const pageLimit = paginate ? Math.min(Math.max(options.limit ?? 1, 1), 100) : 0; // Max 100 per page
  const offset = (page - 1) * pageLimit;

  // Build query
  let query = `
    SELECT
      ar.*,
      u.firstName,
      u.lastName,
      u.email,
      SUBSTR(u.firstName, 1, 1) || SUBSTR(u.lastName, 1, 1) as userInitials
    FROM absence_requests ar
    LEFT JOIN users u ON ar.userId = u.id
    WHERE u.deletedAt IS NULL
  `;

  const params: unknown[] = [];

  // Filter by user
  if (options.userId) {
    query += ' AND ar.userId = ?';
    params.push(options.userId);
  }

  // Filter by status
  if (options.status) {
    query += ' AND ar.status = ?';
    params.push(options.status);
  }

  // Filter by type
  if (options.type) {
    query += ' AND ar.type = ?';
    params.push(options.type);
  }

  // Filter by year (default for admin: current year and later + every pending request; all for employees)
  if (options.year) {
    query += ' AND (strftime(\'%Y\', ar.startDate) = ? OR strftime(\'%Y\', ar.endDate) = ?)';
    params.push(options.year.toString(), options.year.toString());
  } else if (!options.userId) {
    // Admin view without year: alles, was im laufenden Jahr oder später endet, und jeder offene
    // Antrag unabhängig vom Jahr. Früher galt hier „nur das laufende Jahr" — ein Antrag ganz im
    // Folgejahr (z. B. Urlaub 2027, im Dezember 2026 gestellt) war für den Admin unsichtbar und
    // ließ sich weder genehmigen noch ablehnen, obwohl der Kalender ihn zeigte.
    const currentYearStart = `${new Date().getFullYear()}-01-01`;
    query += ' AND (ar.endDate >= ? OR ar.status = \'pending\')';
    params.push(currentYearStart);
  }

  // Filter by month (optional drill-down within year)
  if (options.month) {
    const monthKey = `${options.year || new Date().getFullYear()}-${String(options.month).padStart(2, '0')}`;
    query += ' AND (ar.startDate LIKE ? OR ar.endDate LIKE ?)';
    params.push(`${monthKey}%`, `${monthKey}%`);
  }

  // Get total count (before pagination)
  const countQuery = query.replace(
    /SELECT[\s\S]*?FROM/,
    'SELECT COUNT(*) as count FROM'
  );
  const { count } = db.prepare(countQuery).get(...params) as { count: number };

  // Add pagination (only when a limit was requested)
  query += ' ORDER BY ar.createdAt DESC';
  if (paginate) {
    query += ' LIMIT ? OFFSET ?';
    params.push(pageLimit, offset);
  }

  const rows = db.prepare(query).all(...params) as AbsenceRequest[];

  // ✅ Enrich each absence with calculated hours (Single Source of Truth!)
  // Ein Kontext für die gesamte Liste (D1/D2, T-11-26): eine Seite kann viele Anträge
  // desselben Nutzers enthalten, die Perioden werden je Nutzer nur beim ersten Treffer geladen.
  const periods = createWorkPeriodContext();
  const enrichedRows = rows.map(absence => {
    try {
      const user = getUserById(absence.userId);
      if (!user) return absence;

      // Calculate REAL hours based on the work period valid on each day of the absence (REQ-23)
      const calculatedHours = calculateAbsenceHoursWithWorkSchedule(
        user,
        absence.startDate,
        absence.endDate,
        periods
      );

      return {
        ...absence,
        calculatedHours,  // ✅ ECHTE Stunden!
      };
    } catch (error) {
      logger.error({ error }, `Failed to calculate hours for absence ${absence.id}:`);
      return absence;  // Return without calculatedHours on error
    }
  });

  if (!paginate) {
    return {
      rows: enrichedRows,
      total: count,
      page: 1,
      limit: count,
      totalPages: 1,
      hasMore: false,
    };
  }

  return {
    rows: enrichedRows,
    total: count,
    page,
    limit: pageLimit,
    totalPages: Math.ceil(count / pageLimit),
    hasMore: page * pageLimit < count,
  };
}

/**
 * Get absence request by ID
 */
export function getAbsenceRequestById(id: number): AbsenceRequest | null {
  const query = 'SELECT * FROM absence_requests WHERE id = ?';
  const request = db.prepare(query).get(id) as AbsenceRequest | undefined;
  return request || null;
}

/**
 * Create new absence request
 */
export function createAbsenceRequest(
  data: AbsenceRequestCreateInput
): AbsenceRequest {
  try {
    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 1: Function entry with input data
    // ============================================================================
    logger.info('🚀🚀🚀 createAbsenceRequest() CALLED 🚀🚀🚀');
    logger.info({ data }, '📥 Input data');

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 2: User lookup
    // ============================================================================
    logger.info({ userId: data.userId }, '🔍 Looking up user in database...');
    // Wie zuvor ohne deletedAt-Filter (die frühere Abfrage las users direkt per id).
    const user = getUserByIdIncludingDeleted(data.userId);

    if (!user) {
      logger.error({ userId: data.userId }, '❌ User not found in database');
      throw new Error('User not found');
    }
    logger.info({
      userId: data.userId,
      hireDate: user.hireDate,
      weeklyHours: user.weeklyHours,
      workSchedule: user.workSchedule,
    }, '✅ User found');

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 3: Hire date validation
    // ============================================================================
    logger.info({
      startDate: data.startDate,
      hireDate: user.hireDate,
      isBeforeHireDate: data.startDate < user.hireDate,
    }, '🔍 Checking hire date constraint...');
    if (data.startDate < user.hireDate) {
      logger.error({ startDate: data.startDate, hireDate: user.hireDate }, '❌ Start date before hire date');
      throw new Error(`Abwesenheit vor Eintrittsdatum (${user.hireDate}) nicht möglich. Keine Einträge vor Beschäftigungsbeginn erlaubt.`);
    }
    logger.info('✅ Hire date constraint passed');

    // Sonderurlaub wird ausschließlich von einem Administrator vergeben (Route prüft die Rolle).
    // Ohne Genehmigenden entstünde ein genehmigter Sonderurlaub ohne Verantwortlichen.
    if (data.type === 'special' && !data.approvedBy) {
      throw new Error('Sonderurlaub kann nur von einem Administrator vergeben werden');
    }

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 4: Date validation
    // ============================================================================
    logger.info({ startDate: data.startDate, endDate: data.endDate }, '🔍 Validating date format and range...');
    const validation = validateAbsenceDates(data);
    if (!validation.valid) {
      logger.error({ validation }, '❌ Date validation failed');
      throw new Error(validation.error);
    }
    logger.info('✅ Date validation passed');

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 5: Day calculation
    // ============================================================================
    // Vacation, overtime_comp & special: holidays excluded. Sick & unpaid: holidays included
    // (you can be sick/absent on a holiday). 0h days of the work schedule never count.
    // Periodengetreu: das an jedem Tag gültige Arbeitszeitmodell, nicht die Stammdaten.
    const days = countDaysForAbsence(user, data.type, data.startDate, data.endDate);
    logger.info({ days, type: data.type, excludeHolidays: HOLIDAY_EXCLUDING_TYPES.has(data.type) }, '📊 Period-aware absence days');

    logger.info({ days }, '📊 CALCULATED DAYS');

    if (days <= 0) {
      logger.error({ days, startDate: data.startDate, endDate: data.endDate }, '❌ DAYS <= 0! No business days in period');
      throw new Error('Absence request must span at least one business day');
    }
    logger.info('✅ Day calculation passed (days > 0)');

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 6: Overlap check
    // ============================================================================
    logger.info({ userId: data.userId, startDate: data.startDate, endDate: data.endDate }, '🔍 Checking for overlapping absences...');
    const overlappingAbsence = checkOverlappingAbsence(data.userId, data.startDate, data.endDate);
    logger.info({ hasOverlap: !!overlappingAbsence, overlappingAbsence }, '📊 Overlapping absence check result');
    if (overlappingAbsence) {
      const typeLabel = ABSENCE_TYPE_LABELS[overlappingAbsence.type] || overlappingAbsence.type;
      const statusLabel = overlappingAbsence.status === 'approved' ? 'genehmigter' : 'beantragter';
      const errorMsg = `Überschneidung mit ${statusLabel} ${typeLabel} (${overlappingAbsence.startDate} - ${overlappingAbsence.endDate}). Bitte anderen Zeitraum wählen.`;
      logger.error({ errorMsg, overlappingAbsence }, '❌ Overlap detected');
      throw new Error(errorMsg);
    }
    logger.info('✅ No overlapping absences');

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 7: Time entry conflict check
    // ============================================================================
    logger.info({ userId: data.userId, startDate: data.startDate, endDate: data.endDate }, '🔍 Checking for existing time entries in period...');
    const timeEntriesCheck = checkTimeEntriesInPeriod(data.userId, data.startDate, data.endDate);
    logger.info({
      hasEntries: timeEntriesCheck.hasEntries,
      totalHours: timeEntriesCheck.totalHours,
      dates: timeEntriesCheck.dates,
    }, '📊 Time entry check result');

    if (timeEntriesCheck.hasEntries) {
      // Format dates for display
      const formattedDates = timeEntriesCheck.dates
        .map(d => {
          const [year, month, day] = d.split('-');
          return `${day}.${month}.${year}`;
        })
        .join(', ');

      const errorMsg = `In diesem Zeitraum existieren bereits Zeiterfassungen (${timeEntriesCheck.totalHours}h an folgenden Tagen: ${formattedDates}). Bitte zuerst die Zeiterfassungen löschen.`;
      logger.error({ errorMsg, timeEntriesCheck }, '❌ Time entries conflict detected');
      throw new Error(errorMsg);
    }
    logger.info('✅ No time entry conflicts');

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 8: Balance validation (vacation)
    // ============================================================================
    if (data.type === 'vacation') {
      const year = parseInt(data.startDate.substring(0, 4));
      logger.info({ userId: data.userId, year, requestedDays: days }, '🔍 Checking vacation balance...');
      const hasEnough = hasEnoughVacationDays(data.userId, year, days);
      logger.info({ hasEnough }, '📊 Vacation balance check result');
      if (!hasEnough) {
        logger.error({ userId: data.userId, year, requestedDays: days }, '❌ Insufficient vacation days');
        throw new Error('Insufficient vacation days remaining');
      }
      logger.info('✅ Sufficient vacation days');
    }

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 9: Balance validation (overtime_comp)
    // ============================================================================
    if (data.type === 'overtime_comp') {
      logger.info('🔥🔥🔥 OVERTIME COMP VALIDATION 🔥🔥🔥');
      logger.info({ userId: data.userId, days, startDate: data.startDate, endDate: data.endDate }, '📌 Parameters');

      // PROFESSIONAL: Use transaction-based balance (like SAP SuccessFactors, Personio, DATEV)
      //
      // CR-01 (Code-Review Phase 14.1): `getAvailableOvertimeBalance()` statt
      // `getOvertimeBalance()`. Der Befund nennt beide Pruefungen ausdruecklich („jede
      // Pruefung sieht dieselben 8 h") — die Anlegepruefung hier fusste auf demselben
      // ungeminderten Saldo wie der Genehmigungsvorbehalt und liess deshalb einen zweiten
      // Antrag ueber dasselbe, laengst verplante Guthaben zu. Gemessen: Nutzer 2, Guthaben
      // 10,00 h, sechs Runden a 10,00 h — jede Anlegepruefung meldete „10.00 >= 10.00".
      //
      // Der ANGEZEIGTE Saldo bleibt unveraendert: `getOvertimeBalance()` ist nicht angefasst.
      // Gemindert wird ausschliesslich die Groesse, gegen die geprueft wird.
      const overtimeHours = getAvailableOvertimeBalance(data.userId);
      logger.info({ overtimeHours }, '📊 verfügbares Guthaben (Saldo abzüglich verplanter Ausgleichstage)');

      // USE INDIVIDUAL WORK SCHEDULE: Calculate actual hours for this period
      const requiredHours = calculateAbsenceCredits(data.userId, data.startDate, data.endDate);
      logger.info({ overtimeHours, requiredHours, hasEnough: overtimeHours >= requiredHours }, '📊 Comparison (using work schedule)');

      if (overtimeHours < requiredHours) {
        const errorMsg = `Insufficient overtime hours (need ${requiredHours}h, have ${overtimeHours}h)`;
        logger.error({ errorMsg, overtimeHours, requiredHours }, '❌ Insufficient overtime hours');
        throw new Error(errorMsg);
      }
      logger.info('✅ Sufficient overtime hours');
    }

    // Set initial status: sick leave is auto-approved, special leave is granted (approved) by
    // the admin who creates it, all others are pending.
    const status = data.type === 'sick' || data.type === 'special' ? 'approved' : 'pending';
    // Sonderurlaub trägt seinen Genehmigenden sofort; Krankmeldungen bleiben wie bisher ohne
    // (Festlegung vom 25.08.2026, siehe Auto-Genehmigungsblock unten).
    const approvedBy = data.type === 'special' ? data.approvedBy ?? null : null;
    logger.info({ type: data.type, status }, '📌 Determined initial status');

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 10: Database INSERT
    // ============================================================================
    const query = `
    INSERT INTO absence_requests (userId, type, startDate, endDate, days, status, reason, approvedBy, approvedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? IS NOT NULL THEN datetime('now') ELSE NULL END)
  `;

    const params = [data.userId, data.type, data.startDate, data.endDate, days, status, data.reason || null, approvedBy, approvedBy];
    logger.info('💾 Executing INSERT query...');
    logger.info({ query, params }, '📝 SQL details');

    const result = db.prepare(query).run(...params);

    logger.info({
      lastInsertRowid: result.lastInsertRowid,
      changes: result.changes,
    }, '✅ INSERT successful');

    // If auto-approved (sick) or granted (special), update balances immediately
    if (status === 'approved') {
      logger.info({ requestId: result.lastInsertRowid }, '⚙️ Updating balances after auto-approval (sick/special leave)...');
      // actorId: null bei der Krankmeldung (System-Automatismus), der vergebende Admin beim
      // Sonderurlaub. Das Urlaubskonto wird hier für keine der beiden Arten gebucht (siehe
      // updateBalancesAfterApproval: nur type='vacation' erzeugt eine Journalbuchung) —
      // Sonderurlaub mindert den Urlaubsanspruch ausdrücklich nicht.
      updateBalancesAfterApproval(result.lastInsertRowid as number, approvedBy);

      // BL-05 (Phase 14.1, D-05) — CRITICAL: Update overtime calculations for all affected months
      // Dieser Block erzeugt die `sick_credit`-Buchungen im Journal und zieht
      // `overtime_balance` nach. Er stand bisher AUSSCHLIESSLICH im regulaeren
      // Genehmigungsweg (`approveAbsenceRequest`, direkt hinter dem dortigen
      // `updateBalancesAfterApproval`). Der Auto-Genehmigungszweig hier hatte ihn nie —
      // eine heute eingetragene Krankmeldung wurde deshalb nicht gutgeschrieben.
      // Verdeckt hat das der naechtliche Lauf um 03:00 Uhr, der die Neuberechnung nachholte;
      // seit dem 23.08.2026 ist er angehalten (D-11), der Fehler wirkt seither unmittelbar.
      //
      // WARUM HIER UND NICHT IN `updateBalancesAfterApproval`: Diese Funktion hat ZWEI
      // Aufrufer — die Auto-Genehmigung hier und `approveAbsenceRequest`. Der regulaere Weg
      // fuehrt den Block unmittelbar nach seinem eigenen Aufruf ohnehin aus; wanderte er in
      // die Funktion hinein, liefe er dort ein zweites Mal.
      //
      // WAS HIER AUSDRUECKLICH NICHT GEAENDERT WIRD: Die Auto-Genehmigung selbst
      // (der ternaere Ausdruck weiter oben, der Krankmeldungen sofort auf `approved` setzt)
      // ist Absicht und bleibt — Krankmeldungen muessen nicht genehmigt werden (Festlegung vom
      // 25.08.2026). Genehmiger-Feld und Genehmigungszeitpunkt des Antrags bleiben leer —
      // der Anlegezeitpunkt steht in `createdAt` —, und es wird kein Protokolleintrag
      // geschrieben. BL-05 betrifft ausschliesslich die fehlende Neuberechnung.
      //
      // `updateMonthlyOvertime` kommt aus dem statischen Top-Level-Import, den Plan 14.1-02
      // (BL-02) fuer diese Datei verbindlich festgelegt hat (14.1-NACHWEIS-BL02.md,
      // Abschnitt 4). Kein `await import(...)`, kein zweiter Importstil, kein
      // Signaturwechsel — `createAbsenceRequest` bleibt synchron.
      const affectedMonths = new Set<string>();
      for (
        let d = new Date(data.startDate);
        d <= new Date(data.endDate);
        d.setDate(d.getDate() + 1)
      ) {
        // Monatsschluessel ueber `formatDate` aus ../utils/timezone.js — die
        // ISO-String-Konvertierung ist projektweit verboten, weil sie den Tag nach UTC
        // verschiebt (.claude/CLAUDE.md, "Timezone Bugs").
        affectedMonths.add(formatDate(d, 'yyyy-MM')); // "YYYY-MM"
      }

      for (const month of affectedMonths) {
        try {
          updateMonthlyOvertime(data.userId, month);
          logger.info(
            { userId: data.userId, month, absenceType: data.type },
            '✅ Overtime recalculated after absence auto-approval'
          );
        } catch (error) {
          logger.error(
            { err: error, userId: data.userId, month, absenceType: data.type },
            '❌ Failed to recalculate overtime after absence auto-approval'
          );
        }
      }

      logger.info('✅ Balances updated');
    }

    // If pending vacation request, increment pending balance
    if (data.type === 'vacation' && status === 'pending') {
      const year = parseInt(data.startDate.substring(0, 4));
      logger.info({ userId: data.userId, year, days }, '⚙️ Incrementing pending vacation balance...');
      incrementVacationPending(data.userId, year, days);
      logger.info('✅ Pending balance incremented');
    }

    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 11: Fetch created record
    // ============================================================================
    logger.info({ requestId: result.lastInsertRowid }, '🔍 Fetching created absence request from database...');
    const request = getAbsenceRequestById(result.lastInsertRowid as number);
    if (!request) {
      logger.error({ requestId: result.lastInsertRowid }, '❌ Failed to fetch created request from database');
      throw new Error('Failed to create absence request');
    }
    logger.info({
      requestId: request.id,
      userId: request.userId,
      type: request.type,
      status: request.status,
      startDate: request.startDate,
      endDate: request.endDate,
      days: request.days,
    }, '✅ Created request fetched successfully');

    // Broadcast WebSocket event
    logger.info({ requestId: request.id }, '📡 Broadcasting WebSocket event...');
    broadcastEvent({
      type: 'absence:created',
      userId: data.userId,
      data: request,
      timestamp: new Date().toISOString(),
    });
    logger.info('✅ WebSocket event broadcasted');

    logger.info('🎉 createAbsenceRequest() COMPLETED SUCCESSFULLY 🎉');
    return request;
  } catch (error) {
    // ============================================================================
    // 🔥 SERVICE DEBUG POINT 12: Catch block with full error context
    // ============================================================================
    logger.error('❌❌❌ createAbsenceRequest() ERROR ❌❌❌');
    logger.error({
      err: error,
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
      errorStack: error instanceof Error ? error.stack : undefined,
      errorName: error instanceof Error ? error.name : undefined,
      inputData: data,
    }, '❌ Full error context in service layer');
    throw error; // Re-throw to be caught by routes layer
  }
}

/**
 * Zerlegt einen Zeitraum an den Jahresgrenzen: 28.12.2026–08.01.2027 →
 * [28.12.2026–31.12.2026, 01.01.2027–08.01.2027]. Reine Datumsarithmetik auf
 * 'YYYY-MM-DD'-Zeichenketten — keine Zeitzonenumrechnung, kein Date-Objekt.
 */
export function splitPeriodByYear(
  startDate: string,
  endDate: string
): Array<{ startDate: string; endDate: string }> {
  const startYear = parseInt(startDate.substring(0, 4), 10);
  const endYear = parseInt(endDate.substring(0, 4), 10);
  const segments: Array<{ startDate: string; endDate: string }> = [];

  for (let year = startYear; year <= endYear; year++) {
    segments.push({
      startDate: year === startYear ? startDate : `${year}-01-01`,
      endDate: year === endYear ? endDate : `${year}-12-31`,
    });
  }

  return segments;
}

function formatGermanDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}`;
}

/**
 * Legt einen Abwesenheitsantrag an — URLAUB ÜBER DEN JAHRESWECHSEL wird dabei je Jahr in
 * eigene Anträge aufgeteilt (Dezember 2026).
 *
 * WARUM: Ein Urlaubsantrag wurde bisher vollständig dem Jahr des Startdatums gebucht und nur
 * gegen dessen Rest geprüft. 28.12.–08.01. zog damit auch die Januar-Tage vom alten Jahr ab;
 * reichte der alte Rest nicht, wurde der Antrag abgelehnt, obwohl der neue Jahresanspruch ihn
 * gedeckt hätte. Üblich (Oracle, SAP) ist die Aufteilung am 31.12.: jedes Jahr trägt seine
 * eigenen Tage, gezählt mit seinen eigenen Feiertagen, geprüft und gebucht gegen sein eigenes
 * Konto.
 *
 * UMSETZUNG: Jeder Teil ist ein ganz normaler Antrag und läuft durch createAbsenceRequest —
 * Genehmigung, Ablehnung, Storno, Krankmeldung und Überstunden-Gutschrift verhalten sich
 * damit exakt wie bei jedem anderen Antrag, ohne Sonderfall.
 *
 * - Nur Typ 'vacation'. Krankheit, Überstundenausgleich und unbezahlter Urlaub haben kein
 *   Jahreskonto und bleiben ein Antrag.
 * - Alle Teile entstehen in EINER Transaktion: scheitert ein Teil (z. B. zu wenig Resturlaub
 *   im neuen Jahr), entsteht keiner.
 * - Teile ohne Arbeitstag (nur Wochenende/Feiertage) entfallen.
 * - Die Begründung bekommt „Teil i/n, Gesamtzeitraum …", damit der Admin den Zusammenhang sieht.
 *
 * @returns die angelegten Anträge in zeitlicher Reihenfolge (meist genau einer)
 */
export function createAbsenceRequestSplitByYear(
  data: AbsenceRequestCreateInput
): AbsenceRequest[] {
  const crossesYear = data.startDate.substring(0, 4) !== data.endDate.substring(0, 4);

  if (data.type !== 'vacation' || !crossesYear) {
    return [createAbsenceRequest(data)];
  }

  const validation = validateAbsenceDates(data);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const user = getUserByIdIncludingDeleted(data.userId);

  if (!user) {
    throw new Error('User not found');
  }

  // Gleiche Zählung wie createAbsenceRequest für Urlaub (periodengetreu + Feiertage).
  const segments = splitPeriodByYear(data.startDate, data.endDate).filter(
    (segment) => countDaysForAbsence(user, data.type, segment.startDate, segment.endDate) > 0
  );

  if (segments.length === 0) {
    throw new Error('Absence request must span at least one business day');
  }

  if (segments.length === 1) {
    return [createAbsenceRequest({ ...data, ...segments[0] })];
  }

  const gesamt = `${formatGermanDate(data.startDate)}–${formatGermanDate(data.endDate)}`;

  const createAll = db.transaction(() =>
    segments.map((segment, index) => {
      const hinweis = `Teil ${index + 1}/${segments.length}, Urlaub über den Jahreswechsel (Gesamtzeitraum ${gesamt})`;
      return createAbsenceRequest({
        ...data,
        startDate: segment.startDate,
        endDate: segment.endDate,
        reason: data.reason ? `${data.reason} — ${hinweis}` : hinweis,
      });
    })
  );

  const created = createAll();

  logger.info(
    { userId: data.userId, startDate: data.startDate, endDate: data.endDate, parts: created.map((r) => r.id) },
    '✂️ Urlaub über den Jahreswechsel in Teilanträge je Jahr aufgeteilt'
  );

  return created;
}

/**
 * Update absence request
 */
export function updateAbsenceRequest(
  id: number,
  data: AbsenceRequestUpdateInput
): AbsenceRequest {
  const existing = getAbsenceRequestById(id);
  if (!existing) {
    throw new Error('Absence request not found');
  }

  // Der Status wechselt ausschließlich über Genehmigen/Ablehnen/Stornieren (eigene Routen mit
  // Rollenprüfung, Urlaubs- und Überstundenbuchung). Vorher schrieb dieser Weg einen
  // mitgeschickten `status` ungeprüft — auch für den Eigentümer: Ein Mitarbeiter konnte den
  // eigenen Antrag per PUT auf 'approved' setzen, ohne Genehmigung und ohne Urlaubsabzug.
  // Laufzeitprüfung statt nur Typ, weil der Aufrufer `req.body` (unknown) durchreicht.
  if ((data as Record<string, unknown>).status !== undefined) {
    throw new Error('Der Status kann nur über Genehmigen, Ablehnen oder Stornieren geändert werden');
  }

  // Cannot modify approved/rejected requests (except admin note)
  if (
    existing.status !== 'pending' &&
    (data.startDate || data.endDate || data.reason)
  ) {
    throw new Error('Cannot modify approved or rejected absence request');
  }

  // If dates changed, recalculate days
  let days = existing.days;
  if (data.startDate || data.endDate) {
    const startDate = data.startDate || existing.startDate;
    const endDate = data.endDate || existing.endDate;

    // Validate new dates
    const validation = validateAbsenceDates({ startDate, endDate });
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    // Ein Urlaub über den Jahreswechsel entsteht nur über createAbsenceRequestSplitByYear
    // (je Jahr ein eigener Antrag). Durch nachträgliches Verschieben eines Antrags darf er
    // nicht entstehen — sonst würde er wieder komplett dem Startjahr gebucht.
    if (existing.type === 'vacation' && startDate.substring(0, 4) !== endDate.substring(0, 4)) {
      throw new Error(
        'Ein Urlaub über den Jahreswechsel kann nicht durch Ändern eines Antrags entstehen. ' +
        'Bitte diesen Antrag löschen und neu stellen — er wird dann automatisch je Jahr aufgeteilt.'
      );
    }

    // Same period-aware counting as createAbsenceRequest (one helper for create/split/update).
    // Vorher fiel ein fehlender Nutzer hier still auf 40 h/Woche ohne Wochenplan zurück.
    const user = getUserByIdIncludingDeleted(existing.userId);
    if (!user) {
      throw new Error('User not found');
    }
    days = countDaysForAbsence(user, existing.type, startDate, endDate);
  }

  // Build update query
  const fields: string[] = [];
  const values: unknown[] = [];

  if (data.startDate !== undefined) {
    fields.push('startDate = ?');
    values.push(data.startDate);
  }
  if (data.endDate !== undefined) {
    fields.push('endDate = ?');
    values.push(data.endDate);
  }
  if (data.reason !== undefined) {
    fields.push('reason = ?');
    values.push(data.reason || null);
  }
  if (data.adminNote !== undefined) {
    fields.push('adminNote = ?');
    values.push(data.adminNote || null);
  }
  if (days !== existing.days) {
    fields.push('days = ?');
    values.push(days);
  }

  values.push(id);

  const query = `
    UPDATE absence_requests
    SET ${fields.join(', ')}
    WHERE id = ?
  `;

  db.prepare(query).run(...values);

  // Return updated request
  const request = getAbsenceRequestById(id);
  if (!request) {
    throw new Error('Failed to update absence request');
  }

  return request;
}

/**
 * Nutzer für die overtime_comp-Stundenberechnung auflösen (Genehmigungsvorbehalt UND
 * Abbuchung, T-11-01/CR-01: beide MÜSSEN denselben Nutzerobjekt-Ursprung benutzen).
 *
 * `getUserById()` schließt soft-gelöschte Nutzer aus (`deletedAt IS NULL`,
 * `userService.ts:110`). Ein bereits gestellter overtime_comp-Antrag kann aber einen
 * inzwischen soft-gelöschten Nutzer referenzieren — deshalb hier ein Fallback auf eine
 * gezielte Spaltenliste (T-11-24: kein `SELECT *`, kein Passwort-Hash im Speicher, anders als
 * die vorherige rohe Abfrage an dieser Stelle).
 */
function getUserForOvertimeCompCalculation(userId: number): UserPublic {
  const user = getUserById(userId);
  if (user) {
    return user;
  }

  const raw = db
    .prepare(
      `SELECT id, username, email, firstName, lastName, role, department, position,
              weeklyHours, workSchedule, vacationDaysPerYear, hireDate, endDate, status,
              privacyConsentAt, createdAt
       FROM users
       WHERE id = ?`
    )
    .get(userId) as (Omit<UserPublic, 'workSchedule'> & { workSchedule: string | null }) | undefined;

  if (!raw) {
    throw new Error('User not found');
  }

  return {
    ...raw,
    workSchedule: raw.workSchedule ? JSON.parse(raw.workSchedule) : null,
  };
}

/**
 * Approve absence request
 * AUTOMATICALLY deletes conflicting time entries during the absence period
 */
export async function approveAbsenceRequest(
  id: number,
  approvedBy: number,
  adminNote?: string
): Promise<AbsenceRequest> {
  const request = getAbsenceRequestById(id);
  if (!request) {
    throw new Error('Absence request not found');
  }

  // PHASE 2 FIX: Allow approving pending OR rejected requests
  // This enables circular workflows: pending → approved → rejected → approved (re-approval)
  if (request.status !== 'pending' && request.status !== 'rejected') {
    throw new Error('Only pending or rejected requests can be approved');
  }

  // WR-02: EIN Perioden-Kontext für die gesamte Genehmigung.
  //
  // Vorher bekamen der Genehmigungsvorbehalt (unten) und die Abbuchung (weiter unten)
  // je `directWorkPeriodLookup` übergeben — den Fallback, dessen eigener Vertrag in
  // `workPeriodContext.ts` ausdrücklich sagt: "Darf NUR für Einzelabfragen verwendet
  // werden, NICHT in Tagesschleifen." `calculateAbsenceHoursWithWorkSchedule()` iteriert
  // aber per Definition über jeden Tag des Zeitraums und ruft für jeden Tag `resolve()`
  // auf; jeder dieser Aufrufe lud über `resolveWorkPeriodAt()` die komplette
  // Periodenliste des Nutzers neu. Bei einem vierwöchigen Urlaub waren das 2 × 28
  // Volltabellenabfragen statt 1.
  //
  // Wichtiger als die Laufzeit: Zwischen Vorbehalt und Abbuchung liegen ein Commit und
  // mehrere `await`. Ein gemeinsamer, vorladender Kontext garantiert, dass beide
  // Rechnungen denselben Periodenstand sehen — sonst könnte die Abbuchung eine andere
  // Stundenzahl ergeben als die Prüfung, die sie freigegeben hat.
  const approvalPeriods = createWorkPeriodContext();

  // Urlaubskonto bei der Genehmigung erneut prüfen (seit 16.12.2026). Vorher prüfte nur der
  // Antrag selbst; mehrere offene Anträge, jeder für sich passend, ließen sich zusammen über
  // das Konto hinaus genehmigen.
  //
  // Gezählt wird hier nur, was schon genehmigt ist (`remaining`), nicht andere OFFENE Anträge:
  // Sonst ließe sich bei zwei zusammen zu großen Anträgen keiner genehmigen, auch nicht der
  // erste. So geht der erste durch, der zweite scheitert, bis der Admin kürzt oder ablehnt.
  // Übertrag ins künftige Jahr wie beim Beantragen erst ab dem 01.01. (availableForNewVacation).
  if (request.type === 'vacation') {
    const year = parseInt(request.startDate.substring(0, 4), 10);
    const balance = getVacationBalance(request.userId, year) ?? initializeVacationBalance(request.userId, year);
    const available = availableForNewVacation(balance, year, getCurrentYear());
    if (available < request.days) {
      throw new Error(
        `Nicht genug Urlaubstage ${year}: ${request.days} benötigt, ${available} verfügbar. ` +
        `Bitte den Antrag kürzen oder ablehnen.`
      );
    }
  }

  // VALIDATION: Check overtime balance for overtime_comp
  if (request.type === 'overtime_comp') {
    const {
      hasSufficientOvertimeBalance,
      getOvertimeBalance,
      getCommittedFutureCompensationHours
    } = await import('./overtimeTransactionService.js');

    const { getWorkTimeAccountWithUser } = await import('./workTimeAccountService.js');

    const account = getWorkTimeAccountWithUser(request.userId);

    // Get user to calculate hours correctly (T-11-01/CR-01: derselbe Ursprung wie die Abbuchung unten)
    const user = getUserForOvertimeCompCalculation(request.userId);

    // Import utility function
    const { calculateAbsenceHoursWithWorkSchedule } = await import('../utils/workingDays.js');
    const actualHoursRequired = calculateAbsenceHoursWithWorkSchedule(
      user,
      request.startDate,
      request.endDate,
      approvalPeriods
    );

    const currentBalance = getOvertimeBalance(request.userId);

    // CR-01 (Code-Review Phase 14.1): Bereits genehmigte Ausgleichstage mit Datum in der
    // Zukunft sind noch nicht in `overtime_balance` verrechnet — sie fallen erst hinein, wenn
    // der Tag ins Rechenfenster rueckt. Ohne diese Vormerkung sah jede Pruefung wieder das
    // volle Guthaben, und dasselbe Guthaben war beliebig oft vergebbar.
    //
    // Die Vormerkung wird hier NUR fuer die Fehlermeldung erneut ermittelt; die Entscheidung
    // selbst faellt in `hasSufficientOvertimeBalance()`, das intern dieselbe Groesse benutzt.
    // Ohne diese Angabe stuende in der Meldung „Aktuell: 10.00h, Benötigt: 10.00h,
    // Limit: -20h" — eine Ablehnung, die der Genehmigende nicht nachvollziehen koennte.
    const committedFutureHours = getCommittedFutureCompensationHours(request.userId);

    if (!hasSufficientOvertimeBalance(request.userId, actualHoursRequired, account?.maxMinusHours || -20)) {
      const availableBalance = currentBalance - committedFutureHours;
      const balanceAfter = availableBalance - actualHoursRequired;
      throw new Error(
        `Unzureichendes Überstunden-Guthaben. ` +
        `Aktuell: ${currentBalance.toFixed(2)}h, ` +
        `davon bereits für genehmigte Ausgleichstage verplant: ${committedFutureHours.toFixed(2)}h, ` +
        `verfügbar: ${availableBalance.toFixed(2)}h, ` +
        `Benötigt: ${actualHoursRequired.toFixed(2)}h, ` +
        `Nach Abbau: ${balanceAfter.toFixed(2)}h, ` +
        `Limit: ${account?.maxMinusHours || -20}h`
      );
    }
  }

  // Update request status
  const query = `
    UPDATE absence_requests
    SET status = 'approved', approvedBy = ?, approvedAt = datetime('now'), adminNote = ?
    WHERE id = ?
  `;

  // ATOMICITY: Statuswechsel und Journalbuchung müssen gemeinsam gelingen oder gemeinsam
  // scheitern — analog zur Klammer in rejectAbsenceRequest() (applyRejection). Ohne diese
  // Klammer könnte der Antrag als genehmigt stehen bleiben, während die Buchung fehlt.
  const applyApproval = db.transaction(() => {
    db.prepare(query).run(approvedBy, adminNote || null, id);

    // Decrement pending balance for vacation requests (before updating taken)
    if (request.type === 'vacation') {
      const year = parseInt(request.startDate.substring(0, 4));
      decrementVacationPending(request.userId, year, request.days);
    }

    // Update balances
    updateBalancesAfterApproval(id, approvedBy);
  });
  applyApproval();

  // CRITICAL: Update overtime calculations for all affected months
  // This creates transactions (vacation_credit, sick_credit, etc.) and updates overtime_balance
  const { updateMonthlyOvertime } = await import('./overtimeService.js');

  // Get all affected months (e.g., "2026-01" if absence spans 12.01-13.01.2026)
  const affectedMonths = new Set<string>();
  for (let d = new Date(request.startDate); d <= new Date(request.endDate); d.setDate(d.getDate() + 1)) {
    const month = formatDate(d, 'yyyy-MM'); // "YYYY-MM"
    affectedMonths.add(month);
  }

  // Update overtime for each affected month
  for (const month of affectedMonths) {
    try {
      updateMonthlyOvertime(request.userId, month);
      logger.info({ userId: request.userId, month, absenceType: request.type }, '✅ Overtime recalculated after absence approval');
    } catch (error) {
      logger.error({ err: error, userId: request.userId, month }, '❌ Failed to recalculate overtime after absence approval');
    }
  }

  // Journalzeile vom Typ 'compensation' fuer den genehmigten Ueberstundenausgleich.
  //
  // BL-04 (Phase 14.1, D-04) — DIESE ZEILE BLEIBT. ENTSCHEIDUNG DES ANWENDERS VOM 25.08.2026
  // (Plan 14.1-05, Task 2, Option A; festgehalten in 14.1-NACHWEIS-BL04.md, Abschnitt 5).
  //
  // Sie ist ein PRUEFNACHWEIS und BEWEGT KEINEN SALDO. Beides ist gemessen, nicht vermutet:
  //   - Sie ueberlebt eine Neuberechnung dauerhaft (1 Zeile davor, 1 danach). Die Liste
  //     REBUILDABLE_TYPES in `overtimeTransactionRebuildService.ts:153-166` nimmt den Typ
  //     seit dem Fix vom 18.08.2026 ausdruecklich vom Loeschbereich des Rebuilds aus, mit
  //     der dortigen Begruendung „SCOPE: This restores the audit trail". Vorher raeumte ihn
  //     der naechste Rebuild still weg — daher die 0 Journalzeilen gegen 3 genehmigte
  //     Ausgleiche, die der Befundbericht meldete.
  //   - Sie aendert den angezeigten Saldo nicht: `getOvertimeBalance()`
  //     (`overtimeTransactionService.ts:454-479`) summiert `overtime_balance`, nicht das
  //     Journal; der Live-Kontoauszug mischt ausschliesslich `type = 'model_change'` bei.
  //     Testweises Loeschen der Zeile aenderte den Saldo um 0,00 h.
  //
  // WARUM DER AUSGLEICHSTAG TROTZDEM „genau eine Spur" traegt: Das Erfolgskriterium der
  // Phase ist als genau eine SALDOWIRKSAME Spur zu lesen. Saldowirksam ist allein der
  // Rebuild (Weg C, REQ-19). Wer das Journal liest, findet am Ausgleichstag zwei Zeilen —
  // eine rechnende und diese belegende. Das ist Absicht.
  if (request.type === 'overtime_comp') {
    const { recordOvertimeCompensation } = await import('./overtimeTransactionService.js');
    const { calculateAbsenceHoursWithWorkSchedule } = await import('../utils/workingDays.js');

    // T-11-01/CR-01: wörtlich derselbe Aufruf wie der Genehmigungsvorbehalt oben —
    // gleiche Funktion, gleiche Argumentreihenfolge, gleicher Nutzerobjekt-Ursprung.
    const user = getUserForOvertimeCompCalculation(request.userId);
    const hoursToDeduct = calculateAbsenceHoursWithWorkSchedule(
      user,
      request.startDate,
      request.endDate,
      approvalPeriods
    );

    recordOvertimeCompensation(
      request.userId,
      request.startDate,
      hoursToDeduct,
      id,
      `Überstunden-Ausgleich ${request.startDate} - ${request.endDate}`
    );

    // Update work_time_accounts balance
    const { updateWorkTimeAccountBalance } = await import('./workTimeAccountService.js');
    const { getOvertimeBalance } = await import('./overtimeTransactionService.js');
    const newBalance = getOvertimeBalance(request.userId);
    updateWorkTimeAccountBalance(request.userId, newBalance);
  }

  // AUTO-DELETE conflicting time entries (STRICT MODE)
  // Import at runtime to avoid circular dependency
  const { deleteTimeEntriesDuringAbsence } = await import('./timeEntryService.js');
  const deleteResult = deleteTimeEntriesDuringAbsence(
    request.userId,
    request.startDate,
    request.endDate,
    approvedBy
  );

  // Send notification about deleted time entries (if any)
  if (deleteResult.deletedCount > 0) {
    const { notifyTimeEntriesDeletedDueToAbsence } = await import('./notificationService.js');
    notifyTimeEntriesDeletedDueToAbsence(
      request.userId,
      request.type,
      request.startDate,
      request.endDate,
      deleteResult.deletedCount,
      deleteResult.totalHours
    );
  }

  // Return updated request
  const updated = getAbsenceRequestById(id);
  if (!updated) {
    throw new Error('Failed to approve absence request');
  }

  // Broadcast WebSocket event
  broadcastEvent({
    type: 'absence:approved',
    userId: updated.userId,
    data: updated,
    timestamp: new Date().toISOString(),
  });

  return updated;
}

/**
 * Reject absence request
 */
export async function rejectAbsenceRequest(
  id: number,
  approvedBy: number,
  adminNote?: string
): Promise<AbsenceRequest> {
  // WR-08: Diese Funktion protokollierte ihren kompletten Ablauf über `console.log` — 26
  // Zeilen in einem aktiven API-Pfad. Die Ausgaben umgingen Loglevel, Redaktion und
  // strukturierte Felder und landeten ungefiltert in `pm2 logs`; `.claude/CLAUDE.md`
  // verbietet `console.log` in Production ausdrücklich. Der Ablauf ist jetzt über
  // `logger.debug` mit strukturierten Feldern nachvollziehbar — abschaltbar über das
  // Loglevel, statt immer zu schreiben.
  logger.debug({ requestId: id, approvedBy, adminNote }, '🔍 rejectAbsenceRequest aufgerufen');

  const request = getAbsenceRequestById(id);
  logger.debug(
    {
      requestId: id,
      found: request !== undefined && request !== null,
      userId: request?.userId,
      type: request?.type,
      status: request?.status,
      startDate: request?.startDate,
      endDate: request?.endDate,
      days: request?.days,
    },
    '📄 Abwesenheitsantrag geladen'
  );

  if (!request) {
    throw new Error('Absence request not found');
  }

  // PHASE 2 FIX: Allow rejecting from any status (pending, approved, or rejected)
  // This enables circular workflows: pending → approved → rejected → approved (re-approval)
  // Rejecting a rejected absence is a harmless no-op
  if (request.status !== 'pending' && request.status !== 'approved' && request.status !== 'rejected') {
    throw new Error('Invalid absence status for rejection');
  }

  // Check if this was an approved absence (cancellation scenario)
  const wasApproved = request.status === 'approved';
  logger.debug({ requestId: id, status: request.status, wasApproved }, '✅ Statusprüfung');

  // Count transactions BEFORE rejection
  const transactionsBefore = db.prepare(`
    SELECT COUNT(*) as count FROM overtime_transactions
    WHERE userId = ? AND referenceType = 'absence' AND referenceId = ?
  `).get(request.userId, request.id) as { count: number };
  logger.debug(
    { requestId: id, userId: request.userId, count: transactionsBefore.count },
    '📊 Überstunden-Buchungen VOR der Ablehnung'
  );

  // Update request status
  const query = `
    UPDATE absence_requests
    SET status = 'rejected', approvedBy = ?, approvedAt = datetime('now'), adminNote = ?
    WHERE id = ?
  `;

  // ATOMICITY (2026-08-18): The status change and the balance counter-booking must
  // succeed or fail together. Previously the UPDATE was committed on its own, so a
  // failure in the booking left the request rejected while the days stayed deducted —
  // exactly the inconsistency this function is meant to avoid.
  //
  // better-sqlite3 transactions are synchronous, so only synchronous work belongs here.
  // The overtime recalculation below uses `await import()` and stays outside on purpose:
  // it is a derived value that can be safely recomputed, unlike the balance itself.
  logger.debug({ requestId: id }, '💾 Statuswechsel wird transaktional geschrieben');
  const applyRejection = db.transaction(() => {
    const updateResult = db.prepare(query).run(approvedBy, adminNote || null, id);
    logger.debug({ requestId: id, changes: updateResult.changes }, '✅ Statuswechsel geschrieben');

    // Decrement pending balance for vacation requests
    if (request.type === 'vacation' && !wasApproved) {
      logger.debug({ requestId: id, userId: request.userId }, '📉 Vorgemerkte Urlaubstage werden verringert');
      const year = parseInt(request.startDate.substring(0, 4));
      decrementVacationPending(request.userId, year, request.days);
    }

    // CRITICAL FIX (2026-08-18): Rejecting an ALREADY APPROVED absence must revert the
    // balance booking that approval made. Without this the vacation days stay deducted
    // forever — there is no later code path that heals it, not even deleting the request.
    //
    // deleteAbsenceRequest() has always done this correctly (see its 'approved' branch);
    // rejection was the one path that booked without a counter-booking.
    //
    // This also fixes double-booking on re-approval: approving a rejected request calls
    // updateBalancesAfterApproval() again, which previously added days a second time
    // because the rejection never gave them back.
    //
    // Root cause analysis: .planning/debug/urlaubstage-bei-ablehnung-verloren.md
    if (wasApproved) {
      logger.debug({ requestId: id, userId: request.userId }, '♻️ Salden werden zurückgebucht (war genehmigt → abgelehnt)');
      revertBalancesAfterDeletion(id, approvedBy, 'rejected');
      logger.info(
        { requestId: id, userId: request.userId, type: request.type, days: request.days },
        '✅ Balances reverted after rejecting a previously approved absence'
      );
    }
  });
  applyRejection();

  // Verify status changed
  const verifyRequest = getAbsenceRequestById(id);
  logger.debug({ requestId: id, status: verifyRequest?.status }, '🔍 Status nach dem Update');

  // CRITICAL: If rejecting an approved absence (e.g., cancelling vacation),
  // we need to recalculate overtime to remove the credit transactions
  if (wasApproved) {
    logger.debug({ requestId: id }, '🚀 Überstunden-Neuberechnung wird gestartet');
    try {
      const { updateMonthlyOvertime } = await import('./overtimeService.js');

      const affectedMonths = new Set<string>();
      for (let d = new Date(request.startDate); d <= new Date(request.endDate); d.setDate(d.getDate() + 1)) {
        affectedMonths.add(formatDate(d, 'yyyy-MM'));
      }
      logger.debug({ requestId: id, months: Array.from(affectedMonths) }, '📅 Betroffene Monate');

      let recalcCount = 0;
      for (const month of affectedMonths) {
        recalcCount++;
        logger.debug(
          { userId: request.userId, month, step: recalcCount, total: affectedMonths.size },
          '🔄 Monat wird neu berechnet'
        );
        try {
          updateMonthlyOvertime(request.userId, month);
          logger.info({ userId: request.userId, month, absenceType: request.type }, '✅ Overtime recalculated after absence rejection (was approved)');
        } catch (error) {
          logger.error({ err: error, userId: request.userId, month }, '❌ Failed to recalculate overtime after absence rejection');
        }
      }

      // Count transactions AFTER recalculation
      const transactionsAfter = db.prepare(`
        SELECT COUNT(*) as count FROM overtime_transactions
        WHERE userId = ? AND referenceType = 'absence' AND referenceId = ?
      `).get(request.userId, request.id) as { count: number };
      logger.debug(
        {
          requestId: id,
          userId: request.userId,
          countAfter: transactionsAfter.count,
          deleted: transactionsBefore.count - transactionsAfter.count,
        },
        '📊 Überstunden-Buchungen NACH der Neuberechnung'
      );
    } catch (error) {
      logger.error({ err: error, requestId: id }, '❌ Failed to import overtimeService for recalculation');
    }
  } else {
    logger.debug({ requestId: id }, '⏭️ Nicht genehmigt gewesen — keine Überstunden-Neuberechnung');
  }

  // Return updated request
  const updated = getAbsenceRequestById(id);
  if (!updated) {
    throw new Error('Failed to reject absence request');
  }

  logger.debug({ requestId: updated.id, status: updated.status }, '✅ Aktualisierter Antrag gelesen');

  // Broadcast WebSocket event
  broadcastEvent({
    type: 'absence:rejected',
    userId: updated.userId,
    data: updated,
    timestamp: new Date().toISOString(),
  });
  logger.debug({ requestId: updated.id }, '🎉 rejectAbsenceRequest abgeschlossen');
  return updated;
}

/**
 * Delete absence request
 *
 * `deletedBy` — wer die Löschung ausgelöst hat, landet als `createdBy` in der
 * Gegenbuchung. Ohne diesen Parameter stünde im Kontoauszug bei jeder Löschung
 * „unbekannt" — genau die Lücke, die die Ursachensuche am 18.08. erschwert hat.
 */
export function deleteAbsenceRequest(id: number, deletedBy: number | null): void {
  const request = getAbsenceRequestById(id);
  if (!request) {
    throw new Error('Absence request not found');
  }

  // If pending vacation, decrement pending balance — unabhängig von der Lösch-Transaktion,
  // betrifft nur die Anzeige des noch offenen Antrags.
  if (request.status === 'pending' && request.type === 'vacation') {
    const year = parseInt(request.startDate.substring(0, 4));
    decrementVacationPending(request.userId, year, request.days);
  }

  // ATOMICITY: Gegenbuchung und Löschung des Antrags müssen gemeinsam gelingen oder gemeinsam
  // scheitern — analog zur Klammer in rejectAbsenceRequest() (applyRejection).
  //
  // Die Journalbuchung überlebt das Löschen des Antrags bewusst: referenceId zeigt danach
  // ins Leere, das ist gewollt — der Kontoauszug muss weiterhin erklären, warum sich der
  // Saldo geändert hat (siehe Phase 8 zum Verlinken).
  const applyDeletion = db.transaction(() => {
    if (request.status === 'approved') {
      revertBalancesAfterDeletion(id, deletedBy, 'deleted');
    }
    db.prepare('DELETE FROM absence_requests WHERE id = ?').run(id);
  });
  applyDeletion();

  // CRITICAL: Recalculate overtime after deleting approved absence
  // This removes the transactions and updates overtime_balance.
  // Bleibt außerhalb der Transaktion — abgeleiteter Wert. `updateMonthlyOvertime` kommt aus
  // dem statischen Import am Dateikopf (BL-02, Begründung dort). Der frühere äußere
  // try/catch um den Import ist ersatzlos entfallen: Es gibt keinen Import mehr, der zur
  // Laufzeit scheitern kann, und ein catch, das nichts mehr fängt, verschleiert künftige
  // Fehler.
  if (request.status === 'approved') {
    const affectedMonths = new Set<string>();
    for (let d = new Date(request.startDate); d <= new Date(request.endDate); d.setDate(d.getDate() + 1)) {
      affectedMonths.add(formatDate(d, 'yyyy-MM'));
    }

    // Innerer try/catch je Monat bleibt wörtlich erhalten — dieselbe Fehlerbehandlung wie in
    // approveAbsenceRequest: ein kaputter Monat darf die übrigen nicht mitreißen.
    for (const month of affectedMonths) {
      try {
        updateMonthlyOvertime(request.userId, month);
        logger.info({ userId: request.userId, month, absenceType: request.type }, '✅ Overtime recalculated after absence deletion');
      } catch (error) {
        logger.error({ err: error, userId: request.userId, month }, '❌ Failed to recalculate overtime after absence deletion');
      }
    }
  }
}

/**
 * Calculate absence credit hours using individual work schedule
 * Iterates through each working day and sums getDailyTargetHours()
 *
 * @param userId - User ID
 * @param startDate - Start date (YYYY-MM-DD)
 * @param endDate - End date (YYYY-MM-DD)
 * @returns Total credit hours for the absence period
 *
 * @example
 * // Hans: Mo=8h, Fr=2h, Urlaub Fr 07.02.2025
 * calculateAbsenceCredits(hans.id, "2025-02-07", "2025-02-07")
 * // → 2h (not 8h average!)
 */
function calculateAbsenceCredits(userId: number, startDate: string, endDate: string): number {
  logger.debug('🔥🔥🔥 CALCULATE ABSENCE CREDITS 🔥🔥🔥');
  logger.debug({ userId, startDate, endDate }, '📥 Input');

  const user = getUserById(userId);
  if (!user) {
    throw new Error('User not found');
  }

  // Ein Kontext für die gesamte Tagesschleife (D1/D2), statt je Tag neu nachzuschlagen.
  const periods = createWorkPeriodContext();
  let totalHours = 0;

  // Iterate through each day in the period
  for (let d = new Date(startDate); d <= new Date(endDate); d.setDate(d.getDate() + 1)) {
    const dayOfWeek = d.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    // Skip weekends
    if (isWeekend) {
      continue;
    }

    // Check if day is a holiday
    const dateStr = formatDate(d, 'yyyy-MM-dd');
    const isHoliday = db.prepare('SELECT id FROM holidays WHERE date = ?').get(dateStr);
    if (isHoliday) {
      continue;
    }

    // Add daily target hours (REQ-23: Periode des jeweiligen Tages, nicht der heutige Stammsatz)
    const dailyHours = getDailyTargetHours(user, d, periods);
    logger.debug({ date: dateStr, dayName: getDayName(d), dailyHours }, '📊 Daily hours');
    totalHours += dailyHours;
  }

  logger.debug({ totalHours }, '📊 TOTAL ABSENCE CREDITS');
  logger.debug('🔥🔥🔥 END CALCULATE ABSENCE CREDITS 🔥🔥🔥');

  return Math.round(totalHours * 100) / 100;
}

/**
 * Update balances after approval (vacation balance, overtime, sick leave time entries)
 *
 * `actorId` — wer die Genehmigung ausgelöst hat. Wird bei `type === 'vacation'` in die
 * Journalbuchung geschrieben (`createdBy`). `null` nur bei System-Automatismen (z. B.
 * Auto-Genehmigung von Krankmeldungen), die das Urlaubskonto ohnehin nicht berühren.
 */
function updateBalancesAfterApproval(requestId: number, actorId: number | null): void {
  const request = getAbsenceRequestById(requestId);
  if (!request) {
    throw new Error('Absence request not found');
  }

  const year = parseInt(request.startDate.substring(0, 4));

  if (request.type === 'vacation') {
    // Nur noch buchen — `taken` zieht automatisch nach (Phase 7).
    //
    // Bis Phase 6 stand hier zusätzlich `updateVacationTaken(userId, year, +days)`, das den
    // Zähler inkrementell fortschrieb. Genau diese Fortschreibung war die Fehlerquelle:
    // Fehlt ein einziger Gegenaufruf, driftet der Wert dauerhaft und unbemerkt.
    // `recordVacationTransaction()` synchronisiert `taken` jetzt absolut aus dem Journal.
    ensureVacationBalanceExists(request.userId, year);

    recordVacationTransaction({
      userId: request.userId,
      year,
      date: request.startDate,
      type: 'vacation_taken',
      days: -request.days, // negativ: Verbrauch
      description: `Urlaub ${request.startDate} bis ${request.endDate} genehmigt`,
      referenceType: 'absence',
      referenceId: request.id,
      createdBy: actorId,
    });
  }
  // BL-04 (Phase 14.1, D-04) — HIER STAND DER HANDGESCHRIEBENE ABZUG FUER `overtime_comp`.
  //
  // Er ist ersatzlos entfallen. Der Abzug der Stunden fuer einen genehmigten
  // Ueberstundenausgleich kommt jetzt AUSSCHLIESSLICH aus dem Rebuild — Weg C,
  // `overtimeTransactionRebuildService.ts:412-448` (`handleAbsenceDay`), REQ-19: Der
  // Ausgleichstag wird als Minus in Tagessollhoehe gebucht und damit aus dem
  // Ueberstundenkonto bezahlt. Angestossen wird der Rebuild unmittelbar nach dieser
  // Funktion, in `approveAbsenceRequest` (Block „CRITICAL: Update overtime calculations").
  //
  // WARUM DER FRUEHERE ABZUG FALSCH WAR: Er schrieb von Hand in `overtime_balance` — eine
  // ABGELEITETE Tabelle, die aus Zeiterfassung, Abwesenheiten und Korrekturen neu berechnet
  // wird. Die naechste Neuberechnung loeschte den Eingriff stillschweigend wieder
  // (`overtimeService.ts:144-156`). Bis dahin stand in einem laengst abgeschlossenen Monat
  // eine Ist-Stundenzahl, die nicht mehr zu den Zeiteintraegen dieses Monats passte, und der
  // Tag war doppelt abgezogen: einmal ueber Weg C, einmal von Hand.
  //
  // In Zahlen gemessen (14.1-NACHWEIS-BL04.md, Abschnitt 1, Testnutzer 25.08.2026):
  // Der Abzug landete nicht im Monat des Ausgleichstags, sondern per FIFO im aeltesten Monat
  // mit positivem Saldo — dort fiel `actualHours` von 252,00 h auf 244,00 h, obwohl die
  // Zeiteintraege dieses Monats 252,00 h belegen. Der angezeigte Saldo sprang: 68,00 h
  // unmittelbar nach der Genehmigung, 76,00 h beim naechsten Aufruf. Nach dem Entfernen
  // betraegt dieselbe Differenz 0,00 h.
  //
  // Note: Sick days don't need any balance updates here.
  //
  // BL-05 (Phase 14.1, D-05) — der zweite Satz an dieser Stelle verwies frueher auf die
  // Berichtsseite des Frontends, die die Gutschriften angeblich automatisch erzeuge. Das war
  // die falsche Begruendung, die den Befund verursacht hat: Eine Berichtsabfrage rechnet `overtime_balance`
  // neu, ruehrt aber weder das Journal (`overtime_transactions`) noch den Kontostand-Cache an —
  // und seit dem 23.08.2026 ist auch der naechtliche Lauf angehalten, der es bisher nachholte.
  //
  // Richtig ist: Fuer `sick` ist HIER tatsaechlich nichts zu tun. Die Neuberechnung steht bei
  // BEIDEN Aufrufern dieser Funktion ausserhalb von ihr —
  //   - `createAbsenceRequest`   (Auto-Genehmigung), unmittelbar nach dem Aufruf,
  //   - `approveAbsenceRequest`  (regulaerer Genehmigungsweg), ebenfalls unmittelbar danach.
  // Genau deshalb gehoert der Block nicht hier hinein: Er liefe im regulaeren Weg sonst zweimal.
}

// REMOVED: createSickLeaveTimeEntries function
// Old implementation created automatic time_entries for sick days
// This is WRONG per Best Practice (Personio, DATEV, SAP)
// Sick days should ONLY exist in absence_requests table
// BL-05 (Phase 14.1, D-05): Hier stand frueher derselbe Verweis auf die Berichtsseite des
// Frontends wie in updateBalancesAfterApproval — dieselbe falsche Begruendung.
// Die Gutschriften entstehen NICHT in einer Berichtsabfrage,
// sondern beim Rebuild des Monats (`updateMonthlyOvertime` ->
// `rebuildOvertimeTransactionsForMonth`), den beide Genehmigungswege selbst ausloesen.

/**
 * Revert balance changes after deletion (or after rejecting a previously approved request).
 *
 * `actorId` — wer den Storno ausgelöst hat (Ablehnender bzw. Löschender), landet als
 * `createdBy` in der Journalbuchung.
 * `reason` — Anlass des Storno, damit die Beschreibung im Kontoauszug den Vorgang benennt.
 * Diese Funktion wird aus zwei Kontexten aufgerufen: Ablehnung eines genehmigten Antrags
 * (`rejectAbsenceRequest`) und Löschung eines genehmigten Antrags (`deleteAbsenceRequest`).
 */
function revertBalancesAfterDeletion(
  requestId: number,
  actorId: number | null,
  reason: 'rejected' | 'deleted'
): void {
  const request = getAbsenceRequestById(requestId);
  if (!request) return;

  const year = parseInt(request.startDate.substring(0, 4));

  if (request.type === 'vacation') {
    // Nur noch gegenbuchen — `taken` zieht automatisch nach (Phase 7, siehe
    // updateBalancesAfterApproval).
    ensureVacationBalanceExists(request.userId, year);

    const reasonLabel = reason === 'rejected' ? 'Ablehnung' : 'Löschung';
    recordVacationTransaction({
      userId: request.userId,
      year,
      date: request.startDate,
      type: 'vacation_reverted',
      days: request.days, // positiv: Gutschrift
      description: `Urlaub ${request.startDate} bis ${request.endDate} storniert (${reasonLabel})`,
      referenceType: 'absence',
      referenceId: request.id,
      createdBy: actorId,
    });
  }
  // BL-04 (Phase 14.1, D-04) — HIER STAND DIE VERMEINTLICHE RUECKGABE FUER `overtime_comp`.
  //
  // Sie ist ersatzlos entfallen. Die Rueckgabe der Stunden bei Ablehnung und bei Loeschung
  // eines genehmigten Ausgleichs traegt jetzt allein Weg C, der Rebuild
  // (`overtimeTransactionRebuildService.ts:412-448`, REQ-19). Beide Aufrufer dieser Funktion
  // stossen ihn unmittelbar danach an: `rejectAbsenceRequest` (Block „CRITICAL: If rejecting
  // an approved absence") und `deleteAbsenceRequest` (Block „CRITICAL: Recalculate overtime
  // after deleting approved absence"; dort ist er erst seit BL-02 ueberhaupt erreichbar).
  //
  // WARUM DER FRUEHERE ZWEIG NICHTS ZURUECKGAB: Er rief den handgeschriebenen Abzug mit
  // NEGATIVEM Argument auf, und dessen Schleife brach bei `remainingHours <= 0` in der ersten
  // Runde ab, bevor irgendetwas geschrieben wurde. Der Zweig sah aus wie eine Rueckbuchung,
  // war aber keine. Gemessen (14.1-NACHWEIS-BL04.md, Abschnitt 1): Nach Ablehnung wie nach
  // Loeschung fehlten dem Saldo weiterhin 8,00 h aus dem Abzug der Genehmigung; ohne den
  // Zweig ist die Rueckgabe mit 0,00 h Differenz vollstaendig.
  //
  // ACHTUNG BEIM WEITEREN UMBAU DIESER KETTE: Der `sick`-Zweig darunter gehoert NICHT zu
  // BL-04. Er ist der Pfad, den BL-02 repariert hat, und muss erreichbar bleiben.
  else if (request.type === 'sick') {
    // Delete automatic time entries for sick days
    deleteSickLeaveTimeEntries(request);
  }
}

/**
 * Delete automatic time entries for sick leave days
 */
function deleteSickLeaveTimeEntries(request: AbsenceRequest): void {
  logger.debug('🗑️ Deleting time entries for sick leave');
  logger.debug({ requestId: request.id, userId: request.userId, startDate: request.startDate, endDate: request.endDate }, 'Sick leave details');

  // Delete all time entries that were auto-created for this sick leave
  const deleteQuery = `
    DELETE FROM time_entries
    WHERE userId = ?
      AND date >= date(?)
      AND date <= date(?)
      AND activity = 'Krankheit'
      AND notes LIKE ?
  `;

  const result = db.prepare(deleteQuery).run(
    request.userId,
    request.startDate,
    request.endDate,
    `%Krankmeldung #${request.id}%`
  );

  logger.info({ deletedEntries: result.changes }, '✅ Sick leave time entries deleted');

  // Update overtime calculations for all affected dates
  const [startYear, startMonth, startDay] = request.startDate.split('-').map(Number);
  const [endYear, endMonth, endDay] = request.endDate.split('-').map(Number);

  const startDate = new Date(startYear, startMonth - 1, startDay);
  const endDate = new Date(endYear, endMonth - 1, endDay);

  const current = new Date(startDate);

  while (current <= endDate) {
    const dayOfWeek = current.getDay();
    const isWeekday = dayOfWeek !== 0 && dayOfWeek !== 6;

    if (isWeekday) {
      const year = current.getFullYear();
      const month = String(current.getMonth() + 1).padStart(2, '0');
      const day = String(current.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;

      try {
        // BL-02: `updateAllOvertimeLevels` kommt aus dem statischen Import am Dateikopf.
        // Dieses try/catch bleibt bestehen — es fängt Fehler der Neuberechnung SELBST ab,
        // nicht das Fehlschlagen eines Imports.
        updateAllOvertimeLevels(request.userId, dateStr);
      } catch (error) {
        logger.error({ error, date: dateStr }, 'Failed to update overtime after sick leave deletion');
      }
    }

    current.setDate(current.getDate() + 1);
  }
}

/**
 * Get vacation balance for a user and year
 */
export function getVacationBalance(
  userId: number,
  year: number
): VacationBalance | null {
  const query = `
    SELECT * FROM vacation_balance
    WHERE userId = ? AND year = ?
  `;

  const balance = db.prepare(query).get(userId, year) as
    | VacationBalance
    | undefined;

  return balance || null;
}

/**
 * Initialize vacation balance for a user and year
 */
export function initializeVacationBalance(
  userId: number,
  year: number
): VacationBalance {
  // Get user's vacation entitlement and hire date (for pro-rata calculation)
  const user = db
    .prepare('SELECT vacationDaysPerYear, hireDate FROM users WHERE id = ?')
    .get(userId) as { vacationDaysPerYear: number; hireDate: string } | undefined;

  if (!user) {
    throw new Error('User not found');
  }

  const entitlement = calculateProRataVacationDays(user.hireDate, user.vacationDaysPerYear, year);

  // Check if previous year balance exists for carryover
  const previousYear = year - 1;
  const previousBalance = getVacationBalance(userId, previousYear);
  // Ab Zieljahr 2027 1:1 inklusive Minus, bis 2026 unverändert (calculateCarryoverIntoYear).
  const carryover = calculateCarryoverIntoYear(previousBalance, year);

  // Delegate to the booking path — books entitlement/carryover atomically in the same
  // db.transaction() that creates/updates the row (CR-02 / Gap 1 + Zusatzbefund, 06-04).
  // actorId: null — this path is exclusively triggered automatically (auto-init on vacation
  // request, viewing the balance), never by an admin action.
  upsertVacationBalance({ userId, year, entitlement, carryover, actorId: null });

  const balance = getVacationBalance(userId, year);
  if (!balance) {
    throw new Error('Failed to initialize vacation balance');
  }

  return balance;
}

/**
 * Update vacation taken days
 */
/**
 * Stellt sicher, dass ein Urlaubskonto für das Nutzerjahr existiert.
 *
 * ERSETZT `updateVacationTaken()` (bis Phase 6). Jene Funktion schrieb `taken`
 * inkrementell fort (`SET taken = taken + ?`) — und genau darin lag die Fehlerklasse,
 * die diesen Milestone ausgelöst hat: Fehlt ein einziger Gegenaufruf, driftet der Wert
 * dauerhaft, ohne dass es irgendwo auffällt. Im Mai 2026 blieb das drei Monate unbemerkt
 * und kostete 16 Urlaubstage.
 *
 * `taken` wird seit Phase 7 von `recordVacationTransaction()` absolut aus dem Journal
 * berechnet. Hier bleibt nur noch, das Konto anzulegen, falls es noch nicht existiert —
 * sonst hätte die Synchronisierung nichts zu aktualisieren.
 */
function ensureVacationBalanceExists(userId: number, year: number): void {
  let balance = getVacationBalance(userId, year);
  if (!balance) {
    balance = initializeVacationBalance(userId, year);
  }

  // Der Anspruch MUSS im Journal stehen, sonst stimmt die abgeleitete Rechnung nicht.
  //
  // `syncTakenFromJournal()` berechnet `taken = entitlement + carryover − Journal-Saldo`.
  // Fehlt die Anspruchsbuchung, fällt der Journal-Saldo um genau diesen Betrag zu niedrig
  // aus und `taken` entsprechend zu hoch — ein Konto mit 30 Tagen Anspruch und 2 Tagen
  // Urlaub käme auf taken = 32 statt 2.
  //
  // Konten entstehen an mehreren Stellen, nicht alle buchen (initializeVacationBalance
  // legt nur die Zeile an). Diese Prüfung trägt fehlende Grundbuchungen nach und macht
  // die Ableitung damit unabhängig davon, auf welchem Weg ein Konto entstanden ist.
  const grundbuchungen = db.prepare(`
    SELECT COUNT(*) AS cnt FROM vacation_transactions
    WHERE userId = ? AND year = ? AND type IN ('entitlement', 'carryover')
  `).get(userId, year) as { cnt: number };

  if (grundbuchungen.cnt === 0) {
    if (balance.entitlement !== 0) {
      recordVacationTransaction({
        userId,
        year,
        date: `${year}-01-01`,
        type: 'entitlement',
        days: balance.entitlement,
        description: `Jahresanspruch ${year}`,
        referenceType: 'system',
        createdBy: null,
      });
    }
    if (balance.carryover !== 0) {
      recordVacationTransaction({
        userId,
        year,
        date: `${year}-01-01`,
        type: 'carryover',
        days: balance.carryover,
        description: `Übertrag aus ${year - 1}`,
        referenceType: 'system',
        createdBy: null,
      });
    }
  }
}

/**
 * FIXED: This function previously tried to update a non-existent 'pending' column.
 *
 * REASON: Pending vacation requests are NOT tracked in vacation_balance.
 * Only APPROVED requests update the 'taken' column (via updateVacationTaken).
 *
 * When a pending request is created, there's NOTHING to update since it hasn't been
 * approved yet. Only after approval does the 'taken' column get updated.
 *
 * Schema: vacation_balance only has: entitlement, carryover, taken, remaining(virtual)
 */
function incrementVacationPending(userId: number, year: number, days: number): void {
  // No-op: Pending requests don't affect vacation_balance table
  // Only approved requests update the 'taken' column
  logger.debug({ userId, year, days }, '✅ Pending vacation request created (no balance update needed)');
}

/**
 * Decrement pending vacation days (when request is approved/rejected/deleted)
 */
/**
 * FIXED: This function previously tried to update a non-existent 'pending' column.
 *
 * REASON: Pending vacation requests are NOT tracked in vacation_balance.
 * Only APPROVED requests update the 'taken' column (via revertVacationBalance).
 *
 * When a pending request is deleted, there's NOTHING to revert since it was never
 * counted in the first place.
 *
 * Schema: vacation_balance only has: entitlement, carryover, taken, remaining(virtual)
 */
function decrementVacationPending(userId: number, year: number, days: number): void {
  // No-op: Pending requests don't affect vacation_balance table
  // Only approved requests update the 'taken' column
  logger.debug({ userId, year, days }, '✅ Pending vacation request deleted (no balance update needed)');
}

// REMOVED: getTotalOvertimeHours() - replaced by overtimeTransactionService.getOvertimeBalance()
// This function used the OLD monthly aggregation system (overtime_balance table).
// All validation now uses the NEW transaction-based system for consistency.

// ENTFERNT (BL-04, Phase 14.1, D-04): der handgeschriebene FIFO-Abzug in `overtime_balance`.
//
// Die lokale, nicht exportierte Hilfsfunktion suchte per
// `SELECT * FROM overtime_balance WHERE userId = ? AND overtime > 0 ORDER BY month ASC` den
// aeltesten Monat mit positivem Saldo und zog die Ausgleichsstunden dort von `actualHours` ab
// (`UPDATE overtime_balance SET actualHours = actualHours - ?`). Ihre beiden Aufrufer standen
// in `updateBalancesAfterApproval` und `revertBalancesAfterDeletion`; an beiden Stellen steht
// jetzt ein Kommentar, der die Begruendung traegt.
//
// Sie ist ersatzlos entfallen, weil sie in eine ABGELEITETE Tabelle schrieb: Jede
// Neuberechnung (`overtimeService.ts:144-156`,
// `overtimeTransactionRebuildService.ts:609-621`) loeschte den Eingriff stillschweigend
// wieder. Bis dahin war der Ausgleichstag doppelt abgezogen — einmal ueber den Rebuild
// (Weg C, REQ-19), einmal von Hand — und der angezeigte Saldo sprang.
//
// Ihr Rueckgabezweig war ausserdem wirkungslos: Bei negativem Argument brach die Schleife an
// `remainingHours <= 0` in der ersten Runde ab, bevor irgendetwas geschrieben wurde.
//
// Der vollstaendige fruehere Quelltext samt Messwerten steht in
// `.planning/phases/14.1-rechenwerk-blocker-aus-dem-produktionslauf-schliessen/14.1-PATTERNS.md`
// (Abschnitt „BL-04") und in `14.1-NACHWEIS-BL04.md`; in der Versionsgeschichte ist er unter
// seinem alten Namen auffindbar.
