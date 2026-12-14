import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { db } from '../database/connection.js';
import { countAbsenceDaysForUser, countWorkingDaysForUser } from './workingDays.js';
import { createWorkPeriodContext } from '../services/workPeriodContext.js';
import { createAbsenceRequest } from '../services/absenceService.js';
import { getUserByIdIncludingDeleted } from '../services/userService.js';
import { insertTestWorkPeriod } from '../test-support/workPeriodFixtures.js';

/**
 * Periodengetreue Tageszählung für Abwesenheiten (14.12.2026).
 *
 * Vorher zählte der Server `days` aus den STAMMDATEN (`users.weeklyHours`/`workSchedule` =
 * heute gültiges Modell), während Stunden und App-Vorschau längst je Tag die gültige Periode
 * nehmen. Szenario: Stammdaten 40 h/Woche ohne Plan; ab Do 12.11.2026 gilt eine Periode, in
 * der nur Mo–Mi gearbeitet wird. Ein Antrag Mo 09.11.–Fr 13.11.2026:
 *   alt (Stammdaten):  5 Tage
 *   neu (Periode):     Mo, Di, Mi (40 h-Periode) = 3, Do/Fr in der neuen Periode 0 h → 3 Tage
 */

let userId: number;

beforeEach(() => {
  db.pragma('foreign_keys = ON');
  db.prepare(`DELETE FROM absence_requests WHERE userId IN (SELECT id FROM users WHERE username LIKE 'tcount-%')`).run();
  db.prepare(`DELETE FROM users WHERE username LIKE 'tcount-%'`).run();
  const username = `tcount-${Math.random().toString(36).slice(2, 8)}`;
  userId = Number(
    db
      .prepare(
        `INSERT INTO users (username, email, firstName, lastName, password, role, weeklyHours, hireDate)
         VALUES (?, ?, 'TCount', 'User', 'hash', 'employee', 40, '2020-01-01')`
      )
      .run(username, `${username}@test.local`).lastInsertRowid
  );
  insertTestWorkPeriod(userId, { validFrom: '2020-01-01', validTo: '2026-11-12', weeklyHours: 40, workSchedule: null });
  insertTestWorkPeriod(userId, {
    validFrom: '2026-11-12',
    validTo: null,
    weeklyHours: 24,
    workSchedule: { monday: 8, tuesday: 8, wednesday: 8, thursday: 0, friday: 0, saturday: 0, sunday: 0 },
  });
});

afterEach(() => {
  db.prepare(`DELETE FROM overtime_transactions WHERE userId = ?`).run(userId);
  db.prepare(`DELETE FROM overtime_balance WHERE userId = ?`).run(userId);
  db.prepare(`DELETE FROM work_time_accounts WHERE userId = ?`).run(userId);
  db.prepare(`DELETE FROM absence_requests WHERE userId = ?`).run(userId);
  db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
});

describe('countAbsenceDaysForUser — je Tag die gültige Periode', () => {
  it('Antrag über die Umstellung: 3 Tage nach Periode, nicht 5 nach Stammdaten', () => {
    const user = getUserByIdIncludingDeleted(userId)!;
    expect(countWorkingDaysForUser('2026-11-09', '2026-11-13', user.workSchedule, user.weeklyHours, db)).toBe(5);
    expect(
      countAbsenceDaysForUser(user, '2026-11-09', '2026-11-13', createWorkPeriodContext(), { excludeHolidays: true })
    ).toBe(3);
  });

  it('Feiertage: excludeHolidays=true zählt den 01.05.2026 nicht, false zählt ihn mit (Krankheit/unbezahlt)', () => {
    const user = getUserByIdIncludingDeleted(userId)!;
    const periods = createWorkPeriodContext();
    expect(countAbsenceDaysForUser(user, '2026-04-27', '2026-05-01', periods, { excludeHolidays: true })).toBe(4);
    expect(countAbsenceDaysForUser(user, '2026-04-27', '2026-05-01', periods, { excludeHolidays: false })).toBe(5);
  });

  it('Wochenende zählt ohne Wochenplan nie; vor dem Eintrittsdatum zählt nichts', () => {
    const user = getUserByIdIncludingDeleted(userId)!;
    const periods = createWorkPeriodContext();
    expect(countAbsenceDaysForUser(user, '2026-11-07', '2026-11-08', periods, { excludeHolidays: true })).toBe(0);
    expect(countAbsenceDaysForUser(user, '2019-12-30', '2020-01-03', periods, { excludeHolidays: false })).toBe(3);
  });

  it('createAbsenceRequest speichert die periodengetreue Zahl (Krankmeldung über die Umstellung)', () => {
    const request = createAbsenceRequest({ userId, type: 'sick', startDate: '2026-11-09', endDate: '2026-11-13' });
    expect(request.days).toBe(3);
  });
});
