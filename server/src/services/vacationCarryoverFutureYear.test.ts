import { describe, it, expect, afterEach } from 'vitest';
import { db } from '../database/connection.js';
import { availableForNewVacation, createAbsenceRequestSplitByYear } from './absenceService.js';
import { countWorkingDaysForUser } from '../utils/workingDays.js';
import { getCurrentYear } from '../utils/timezone.js';
import { insertTestWorkPeriod } from '../test-support/workPeriodFixtures.js';

/**
 * Übertrag im künftigen Jahr zählt für neue Anträge erst ab dem 01.01. (16.12.2026).
 *
 * Anlass: Im Dezember 2026 standen 3 Resttage zweimal zur Verfügung — als Rest 2026 und als
 * Übertrag im Konto 2027 (18 Anspruch + 3 = 21). Wer 2027 mit 21 Tagen verplante und danach
 * die 3 Tage 2026 nahm, landete 2027 bei −3, ohne dass eine Prüfung anschlug.
 */

describe('availableForNewVacation', () => {
  it('laufendes Jahr: Rest inklusive Übertrag', () => {
    expect(availableForNewVacation({ remaining: 21, carryover: 3 }, 2026, 2026)).toBe(21);
  });

  it('künftiges Jahr: positiver Übertrag zählt noch nicht', () => {
    expect(availableForNewVacation({ remaining: 21, carryover: 3 }, 2027, 2026)).toBe(18);
    expect(availableForNewVacation({ remaining: 21, carryover: 3 }, 2028, 2026)).toBe(18);
  });

  it('ab dem 01.01. ist das Jahr das laufende: Übertrag zählt', () => {
    expect(availableForNewVacation({ remaining: 21, carryover: 3 }, 2027, 2027)).toBe(21);
  });

  it('negativer Übertrag mindert auch im künftigen Jahr', () => {
    expect(availableForNewVacation({ remaining: 16, carryover: -2 }, 2027, 2026)).toBe(16);
  });

  it('vergangenes Jahr: unverändert der Rest', () => {
    expect(availableForNewVacation({ remaining: 5, carryover: 3 }, 2025, 2026)).toBe(5);
  });
});

describe('Antrag für das nächste Jahr wird ohne Übertrag geprüft', () => {
  const testUserIds: number[] = [];
  let counter = 0;
  const nextYear = getCurrentYear() + 1;
  const start = `${nextYear}-03-01`;
  const end = `${nextYear}-03-31`;

  function createTestUser(entitlement: number, carryover: number): number {
    counter += 1;
    const username = `carryfuture_${Date.now()}_${counter}`;
    const result = db.prepare(`
      INSERT INTO users
        (username, email, firstName, lastName, password, role, weeklyHours, vacationDaysPerYear, hireDate)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(username, `${username}@test.local`, 'Test', 'Übertrag', 'hash', 'employee', 40, entitlement, '2020-01-01');
    const id = result.lastInsertRowid as number;
    testUserIds.push(id);
    insertTestWorkPeriod(id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    db.prepare(`
      INSERT INTO vacation_balance (userId, year, entitlement, carryover, taken) VALUES (?, ?, ?, ?, 0)
    `).run(id, nextYear, entitlement, carryover);
    return id;
  }

  afterEach(() => {
    if (testUserIds.length === 0) return;
    const up = testUserIds.map(() => '?').join(', ');
    db.prepare(`DELETE FROM vacation_transactions WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM absence_requests WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM vacation_balance WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM notifications WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM audit_log WHERE userId IN (${up})`).run(...testUserIds);
    db.prepare(`DELETE FROM users WHERE id IN (${up})`).run(...testUserIds);
    testUserIds.length = 0;
  });

  it('reicht nur mit dem Übertrag → abgelehnt', () => {
    const days = countWorkingDaysForUser(start, end, null, 40, db);
    // Anspruch einen Tag zu knapp, Übertrag 3: Rest days + 2 — bisher angenommen.
    const userId = createTestUser(days - 1, 3);

    expect(() =>
      createAbsenceRequestSplitByYear({ userId, type: 'vacation', startDate: start, endDate: end })
    ).toThrow(/Insufficient/);
  });

  it('reicht mit dem Anspruch allein → angenommen', () => {
    const days = countWorkingDaysForUser(start, end, null, 40, db);
    const userId = createTestUser(days, 3);

    const created = createAbsenceRequestSplitByYear({ userId, type: 'vacation', startDate: start, endDate: end });
    expect(created).toHaveLength(1);
    expect(created[0].days).toBe(days);
  });
});
