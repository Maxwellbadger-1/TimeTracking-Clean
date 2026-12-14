import { describe, it, expect, afterEach } from 'vitest';
import { db } from '../database/connection.js';
import {
  createAbsenceRequestSplitByYear,
  splitPeriodByYear,
  approveAbsenceRequest,
  updateAbsenceRequest,
} from './absenceService.js';
import { getVacationTransactions } from './vacationTransactionService.js';
import { countWorkingDaysForUser } from '../utils/workingDays.js';
import { insertTestWorkPeriod } from '../test-support/workPeriodFixtures.js';

/**
 * Urlaub über den Jahreswechsel (Dezember 2026): Aufteilung in Teilanträge je Jahr.
 *
 * Wochentage der verwendeten Jahreswechsel (geprüft):
 *   31.12.2061 = Samstag, 31.12.2063 = Montag, 31.12.2064 = Mittwoch.
 * Erwartete Tageszahlen werden mit derselben Zählfunktion berechnet, die auch der Antrag
 * verwendet — die Feiertagstabelle der Entwicklungsdatenbank muss für diese Jahre nicht
 * gefüllt sein. Aufgeräumt wird ausschließlich nach userId.
 */

describe('Urlaub über den Jahreswechsel', () => {
  const testUserIds: number[] = [];
  let counter = 0;

  function createTestUser(): number {
    counter += 1;
    const username = `yearsplit_${Date.now()}_${counter}`;
    const result = db.prepare(`
      INSERT INTO users
        (username, email, firstName, lastName, password, role, weeklyHours, vacationDaysPerYear, hireDate)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(username, `${username}@test.local`, 'Test', 'Jahresteilung', 'hash', 'employee', 40, 25, '2020-01-01');
    const id = result.lastInsertRowid as number;
    testUserIds.push(id);
    // Jeder echte Nutzer hat ab hireDate eine lückenlose Periodenkette (Migration 009,
    // Anlage über userService). Seit 14.12.2026 zählt der Server Abwesenheitstage periodengetreu
    // und verlangt sie deshalb auch hier — 40 h/Woche ohne Plan, wie die Stammdaten oben.
    insertTestWorkPeriod(id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    return id;
  }

  function requestsOf(userId: number) {
    return db.prepare(
      'SELECT id, type, startDate, endDate, days, status, reason FROM absence_requests WHERE userId = ? ORDER BY startDate'
    ).all(userId) as Array<{ id: number; type: string; startDate: string; endDate: string; days: number; status: string; reason: string | null }>;
  }

  const count = (start: string, end: string) => countWorkingDaysForUser(start, end, null, 40, db);

  afterEach(() => {
    if (testUserIds.length === 0) return;
    const up = testUserIds.map(() => '?').join(', ');
    db.prepare(`DELETE FROM vacation_transactions WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM overtime_transactions WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM overtime_balance WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM work_time_accounts WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM time_entries WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM absence_requests WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM vacation_balance WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM notifications WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM audit_log WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM users WHERE id IN (${up})`).run(...testUserIds);
    testUserIds.length = 0;
  });

  it('splitPeriodByYear zerlegt an den Jahresgrenzen', () => {
    expect(splitPeriodByYear('2063-12-28', '2064-01-08')).toEqual([
      { startDate: '2063-12-28', endDate: '2063-12-31' },
      { startDate: '2064-01-01', endDate: '2064-01-08' },
    ]);
    expect(splitPeriodByYear('2063-05-01', '2063-05-03')).toEqual([
      { startDate: '2063-05-01', endDate: '2063-05-03' },
    ]);
  });

  it('Urlaub 22.12.2063–08.01.2064 → zwei Anträge, je Jahr gezählt, Summe unverändert', () => {
    const userId = createTestUser();
    const created = createAbsenceRequestSplitByYear({
      userId, type: 'vacation', startDate: '2063-12-22', endDate: '2064-01-08', reason: 'Winterurlaub',
    });

    expect(created).toHaveLength(2);
    const rows = requestsOf(userId);
    expect(rows.map((r) => [r.startDate, r.endDate])).toEqual([
      ['2063-12-22', '2063-12-31'],
      ['2064-01-01', '2064-01-08'],
    ]);
    expect(rows[0].days).toBe(count('2063-12-22', '2063-12-31'));
    expect(rows[1].days).toBe(count('2064-01-01', '2064-01-08'));
    expect(rows[0].days + rows[1].days).toBe(count('2063-12-22', '2064-01-08'));
    expect(rows.every((r) => r.status === 'pending')).toBe(true);
    expect(rows[0].reason).toContain('Winterurlaub');
    expect(rows[0].reason).toContain('Teil 1/2');
    expect(rows[1].reason).toContain('Teil 2/2');
  });

  it('Genehmigung bucht jeden Teil gegen sein eigenes Jahreskonto', async () => {
    const adminId = createTestUser();
    db.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(adminId);
    const userId = createTestUser();
    const [teil1, teil2] = createAbsenceRequestSplitByYear({
      userId, type: 'vacation', startDate: '2063-12-29', endDate: '2064-01-03',
    });
    await approveAbsenceRequest(teil1.id, adminId);
    await approveAbsenceRequest(teil2.id, adminId);

    const taken2063 = getVacationTransactions(userId, { year: 2063 }).filter((t) => t.type === 'vacation_taken');
    const taken2064 = getVacationTransactions(userId, { year: 2064 }).filter((t) => t.type === 'vacation_taken');
    expect(taken2063).toHaveLength(1);
    expect(taken2063[0].days).toBe(-teil1.days);
    expect(taken2064).toHaveLength(1);
    expect(taken2064[0].days).toBe(-teil2.days);
  });

  it('Teil ohne Arbeitstag entfällt: 31.12.2061 ist Samstag → nur der Januar-Antrag', () => {
    const userId = createTestUser();
    const created = createAbsenceRequestSplitByYear({
      userId, type: 'vacation', startDate: '2061-12-31', endDate: '2062-01-06',
    });
    expect(created).toHaveLength(1);
    expect(created[0].startDate).toBe('2062-01-01');
    expect(created[0].endDate).toBe('2062-01-06');
    expect(created[0].reason ?? '').not.toContain('Teil');
  });

  it('atomar: reicht das neue Jahr nicht, entsteht gar kein Antrag (auch nicht der Dezember-Teil)', () => {
    const userId = createTestUser();
    // 2064 hat genug (10 Tage), 2065 nichts. Direkt eingefügt (ohne Buchung), damit keine
    // Übertrags-Nachführung 2064 → 2065 ausgelöst wird.
    const insert = db.prepare(`INSERT INTO vacation_balance (userId, year, entitlement, carryover, taken) VALUES (?, ?, ?, ?, ?)`);
    insert.run(userId, 2064, 10, 0, 0);
    insert.run(userId, 2065, 0, 0, 0);
    const vorher = db.prepare('SELECT * FROM vacation_balance WHERE userId = ? ORDER BY year').all(userId);

    expect(() =>
      createAbsenceRequestSplitByYear({
        userId, type: 'vacation', startDate: '2064-12-29', endDate: '2065-01-07',
      })
    ).toThrow(/Insufficient/);

    // Kein Teil angelegt — auch der Dezember-Teil, der für sich genommen gepasst hätte, nicht.
    expect(requestsOf(userId)).toHaveLength(0);
    expect(db.prepare('SELECT * FROM vacation_balance WHERE userId = ? ORDER BY year').all(userId)).toEqual(vorher);
    expect(db.prepare('SELECT COUNT(*) n FROM vacation_transactions WHERE userId = ?').get(userId)).toEqual({ n: 0 });
  });

  it('andere Typen bleiben ein Antrag (Krankheit über den Jahreswechsel)', () => {
    const userId = createTestUser();
    const created = createAbsenceRequestSplitByYear({
      userId, type: 'unpaid', startDate: '2063-12-29', endDate: '2064-01-03',
    });
    expect(created).toHaveLength(1);
    expect(created[0].startDate).toBe('2063-12-29');
    expect(created[0].endDate).toBe('2064-01-03');
  });

  it('innerhalb eines Jahres unverändert genau ein Antrag', () => {
    const userId = createTestUser();
    const created = createAbsenceRequestSplitByYear({
      userId, type: 'vacation', startDate: '2063-06-02', endDate: '2063-06-06', reason: 'Sommer',
    });
    expect(created).toHaveLength(1);
    expect(created[0].reason).toBe('Sommer');
  });

  it('Ändern eines Urlaubsantrags über den Jahreswechsel wird abgelehnt', () => {
    const userId = createTestUser();
    const [antrag] = createAbsenceRequestSplitByYear({
      userId, type: 'vacation', startDate: '2063-12-24', endDate: '2063-12-26',
    });
    expect(() => updateAbsenceRequest(antrag.id, { endDate: '2064-01-05' })).toThrow(/Jahreswechsel/);
    expect(requestsOf(userId)[0].endDate).toBe('2063-12-26');
  });
});
