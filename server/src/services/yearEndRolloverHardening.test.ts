import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db } from '../database/connection.js';
import { getVacationBalance, bulkInitializeVacationBalances } from './vacationBalanceService.js';
import { initializeVacationBalance } from './absenceService.js';
import {
  recordVacationTransaction,
  syncCarryoverIntoFollowingYear,
  getVacationTransactions,
  getVacationBalanceFromTransactions,
} from './vacationTransactionService.js';
import { getOvertimeBalanceBeforeMonth } from './overtimeTransactionService.js';
import { getYearEndOvertimeBalance } from './overtimeService.js';
import { getOvertimeHistory } from './reportService.js';
import {
  performYearEndRollover,
  ensureYearEndRolloverForCurrentYear,
  hasSuccessfulYearEndRollover,
  isManualYearEndRolloverAllowed,
  getYearEndRolloverHistory,
} from './yearEndRolloverService.js';

/**
 * Jahreswechsel-Härtung (07.12.2026) — Regressionstests für die Befunde der Prüfung vor dem
 * ersten echten Jahreswechsel 2026/2027:
 *
 *  1. Doppelzählung im Monatsverlauf (Vorjahressaldo ab Januar doppelt im „Aktuellen Saldo")
 *  2. Urlaubsübertrag wurde einmal festgeschrieben und nie nachgeführt
 *  4. Manuelles Auslösen im Dezember möglich
 *  5. Gescheiterte Läufe waren im Verlauf unsichtbar
 *  6. Kein Nachholen, wenn der Server um 00:05 Uhr am 1. Januar nicht lief
 *
 * Jahre 2060–2063 sind exklusiv für diese Datei. Läufe von performYearEndRollover verarbeiten
 * ALLE Nutzer der Datenbank — deshalb wird global nach diesen Jahren aufgeräumt (Muster aus
 * vacationEntitlementBooking.test.ts Test 5).
 */

const YEARS = [2060, 2061, 2062, 2063];

describe('Jahreswechsel-Härtung', () => {
  const testUserIds: number[] = [];
  let counter = 0;

  function createTestUser(): number {
    counter += 1;
    const username = `yearend_hardening_${Date.now()}_${counter}`;
    const result = db.prepare(`
      INSERT INTO users
        (username, email, firstName, lastName, password, role, weeklyHours, vacationDaysPerYear, hireDate)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(username, `${username}@test.local`, 'Test', 'Jahreswechsel', 'hash', 'employee', 40, 25, '2020-01-01');
    const id = result.lastInsertRowid as number;
    testUserIds.push(id);
    return id;
  }

  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();

    const yp = YEARS.map(() => '?').join(', ');
    db.prepare(`DELETE FROM vacation_transactions WHERE year IN (${yp})`).run(...YEARS);
    db.prepare(`DELETE FROM vacation_balance WHERE year IN (${yp})`).run(...YEARS);
    for (const y of YEARS) {
      db.prepare(`DELETE FROM overtime_balance WHERE month LIKE ?`).run(`${y}-%`);
    }
    db.prepare(`DELETE FROM audit_log WHERE entity = 'year_end_rollover' AND entityId IN (${yp}, 1999)`).run(...YEARS);

    if (testUserIds.length > 0) {
      const up = testUserIds.map(() => '?').join(', ');
      db.prepare(`DELETE FROM vacation_transactions WHERE userId IN (${up})`).run(...testUserIds);
      db.prepare(`DELETE FROM overtime_transactions WHERE userId IN (${up})`).run(...testUserIds);
      db.prepare(`DELETE FROM overtime_balance WHERE userId IN (${up})`).run(...testUserIds);
      db.prepare(`DELETE FROM work_time_accounts WHERE userId IN (${up})`).run(...testUserIds);
      db.prepare(`DELETE FROM absence_requests WHERE userId IN (${up})`).run(...testUserIds);
      db.prepare(`DELETE FROM vacation_balance WHERE userId IN (${up})`).run(...testUserIds);
      db.prepare(`DELETE FROM audit_log WHERE userId IN (${up})`).run(...testUserIds);
      db.prepare(`DELETE FROM users WHERE id IN (${up})`).run(...testUserIds);
      testUserIds.length = 0;
    }
  });

  describe('Befund 2: Urlaubsübertrag wird nachgeführt', () => {
    it('Konto fürs Folgejahr im Dezember angelegt, danach Urlaub im alten Jahr: Übertrag zieht nach', () => {
      const userId = createTestUser();

      // Altes Jahr: 25 Tage Anspruch (echter Buchungspfad).
      initializeVacationBalance(userId, 2060);
      expect(getVacationBalance(userId, 2060)?.remaining).toBe(25);

      // „Dezember": Antrag fürs neue Jahr legt das Folgejahreskonto samt Übertrag an.
      const next = initializeVacationBalance(userId, 2061);
      expect(next.carryover).toBe(25);

      // Danach wird im alten Jahr noch Urlaub genehmigt (5 Tage) …
      recordVacationTransaction({
        userId, year: 2060, date: '2060-12-20', type: 'vacation_taken', days: -5,
        description: 'Urlaub genehmigt (Test)', referenceType: 'manual',
      });
      let b2061 = getVacationBalance(userId, 2061);
      expect(b2061?.carryover).toBe(20);
      expect(b2061?.taken).toBe(0);

      // … und 2 Tage davon storniert.
      recordVacationTransaction({
        userId, year: 2060, date: '2060-12-21', type: 'vacation_reverted', days: 2,
        description: 'Storno (Test)', referenceType: 'manual',
      });
      b2061 = getVacationBalance(userId, 2061);
      expect(b2061?.carryover).toBe(22);

      // Journal und Konto stimmen überein: Saldo = Anspruch + Übertrag − genommen.
      expect(getVacationBalanceFromTransactions(userId, 2061))
        .toBe(b2061!.entitlement + b2061!.carryover - b2061!.taken);

      // Jede Anpassung ist eine eigene, begründete Buchung.
      const carryTx = getVacationTransactions(userId, { year: 2061 }).filter((t) => t.type === 'carryover');
      expect(carryTx.map((t) => t.days)).toEqual([25, -5, 2]);
      expect(carryTx[1].description).toContain('angepasst');

      // Nichts mehr zu tun → keine weitere Buchung.
      expect(syncCarryoverIntoFollowingYear(userId, 2060)).toBe(false);
    });

    it('Kette: Änderung im Jahr Y wirkt über Y+1 bis Y+2, wenn beide Konten existieren', () => {
      const userId = createTestUser();
      initializeVacationBalance(userId, 2060);
      initializeVacationBalance(userId, 2061); // Übertrag 25
      initializeVacationBalance(userId, 2062); // Übertrag 25 + 25 = 50

      expect(getVacationBalance(userId, 2062)?.carryover).toBe(50);

      recordVacationTransaction({
        userId, year: 2060, date: '2060-06-01', type: 'vacation_taken', days: -3,
        description: 'Urlaub (Test)', referenceType: 'manual',
      });

      expect(getVacationBalance(userId, 2061)?.carryover).toBe(22);
      expect(getVacationBalance(userId, 2062)?.carryover).toBe(47);
    });

    it('ohne Vorjahreskonto wird nichts auf 0 gesetzt', () => {
      const userId = createTestUser();
      db.prepare(`INSERT INTO vacation_balance (userId, year, entitlement, carryover, taken) VALUES (?, ?, ?, ?, ?)`)
        .run(userId, 2063, 25, 4, 0);
      expect(syncCarryoverIntoFollowingYear(userId, 2062)).toBe(false);
      expect(getVacationBalance(userId, 2063)?.carryover).toBe(4);
    });
  });

  describe('Befund 1: kein doppelter Vorjahressaldo im Monatsverlauf', () => {
    it('Januar mit gespeichertem Übertrag: Saldo = Vorjahr + Januar, nicht Vorjahr doppelt', () => {
      const userId = createTestUser();
      const insert = db.prepare(`
        INSERT INTO overtime_balance (userId, month, targetHours, actualHours, carryoverFromPreviousYear)
        VALUES (?, ?, ?, ?, ?)
      `);
      insert.run(userId, '2060-11', 0, 10, 0);
      insert.run(userId, '2060-12', 0, 5, 0);
      // So schreibt der Jahreswechsel den Januar: gespeicherter Übertrag 15.
      insert.run(userId, '2061-01', 0, 2, 15);

      const history = getOvertimeHistory(userId, 12, 2061);
      expect(history).toHaveLength(1);
      const jan = history[0];
      expect(jan.month).toBe('2061-01');
      expect(jan.earned).toBe(2);
      expect(jan.carryover).toBe(15);       // Info: Stand zum Jahreswechsel
      expect(jan.balanceChange).toBe(2);    // nur der Januar selbst
      expect(jan.balance).toBe(17);         // vorher 32 (15 doppelt)

      // Gleiche Zahl wie Gesamtsaldo-Logik: alle Monate kumuliert.
      expect(getOvertimeBalanceBeforeMonth(userId, '2061-01')).toBe(15);
      expect(getYearEndOvertimeBalance(userId, 2060)).toBe(15);
      expect(getYearEndOvertimeBalance(userId, 2061)).toBe(17);
    });

    it('veralteter gespeicherter Übertrag wird ignoriert — Jahresendsaldo kommt live aus den Monaten', () => {
      const userId = createTestUser();
      const insert = db.prepare(`
        INSERT INTO overtime_balance (userId, month, targetHours, actualHours, carryoverFromPreviousYear)
        VALUES (?, ?, ?, ?, ?)
      `);
      insert.run(userId, '2060-12', 0, 8, 0);
      insert.run(userId, '2061-01', 0, 1, 99); // falscher, eingefrorener Wert

      expect(getYearEndOvertimeBalance(userId, 2061)).toBe(9);
      expect(getOvertimeHistory(userId, 12, 2061)[0].balance).toBe(9);
    });
  });

  describe('Befund 4: manuelles Auslösen nur im Januar des laufenden Jahres', () => {
    it('im Dezember abgelehnt — für das laufende und das kommende Jahr', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2060-12-15T12:00:00+01:00'));

      expect(isManualYearEndRolloverAllowed(2060).allowed).toBe(false);
      expect(isManualYearEndRolloverAllowed(2061).allowed).toBe(false);
      expect(isManualYearEndRolloverAllowed(2060).reason).toContain('Januar');
    });

    it('im Januar nur für das laufende Jahr erlaubt', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2061-01-02T09:00:00+01:00'));

      expect(isManualYearEndRolloverAllowed(2061).allowed).toBe(true);
      expect(isManualYearEndRolloverAllowed(2060).allowed).toBe(false);
      expect(isManualYearEndRolloverAllowed(2062).allowed).toBe(false);
    });

    it('Berliner Zeit entscheidet: 31.12. 23:30 UTC ist schon der 1. Januar', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2060-12-31T23:30:00Z')); // = 01.01.2061 00:30 Berlin

      expect(isManualYearEndRolloverAllowed(2061).allowed).toBe(true);
    });
  });

  describe('Befund 5 + 6: Protokoll und Nachholen', () => {
    it('außerhalb des Januars passiert nichts (kein Nachspielen alter Jahreswechsel bei einem Deployment)', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2060-12-31T23:00:00+01:00'));

      expect(ensureYearEndRolloverForCurrentYear('serverstart')).toBe('not-due');
      expect(hasSuccessfulYearEndRollover(2060)).toBe(false);
    });

    it('im Januar ohne erfolgreichen Lauf: wird nachgeholt, danach idempotent', () => {
      const userId = createTestUser();
      initializeVacationBalance(userId, 2060);
      recordVacationTransaction({
        userId, year: 2060, date: '2060-07-01', type: 'vacation_taken', days: -5,
        description: 'Urlaub (Test)', referenceType: 'manual',
      });

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2061-01-03T08:00:00+01:00')); // Server war über Neujahr aus

      expect(hasSuccessfulYearEndRollover(2061)).toBe(false);
      expect(ensureYearEndRolloverForCurrentYear('serverstart')).toBe('executed');
      expect(hasSuccessfulYearEndRollover(2061)).toBe(true);

      const b2061 = getVacationBalance(userId, 2061);
      expect(b2061?.entitlement).toBe(25);
      expect(b2061?.carryover).toBe(20);

      const txCount = getVacationTransactions(userId, { year: 2061 }).length;

      // Zweiter Aufruf (Zeitplan in der Nacht danach): nichts mehr zu tun.
      expect(ensureYearEndRolloverForCurrentYear('zeitplan')).toBe('already-done');
      expect(getVacationTransactions(userId, { year: 2061 })).toHaveLength(txCount);

      // Auch ein erneuter direkter Lauf bucht nichts doppelt.
      expect(performYearEndRollover(2061).success).toBe(true);
      expect(getVacationTransactions(userId, { year: 2061 })).toHaveLength(txCount);
      expect(bulkInitializeVacationBalances(2061)).toBeGreaterThanOrEqual(0);
      expect(getVacationTransactions(userId, { year: 2061 })).toHaveLength(txCount);
    });

    it('ein gescheiterter Lauf wird protokolliert und im Verlauf als Fehler angezeigt', () => {
      const result = performYearEndRollover(1999); // ungültiges Jahr → Fehler
      expect(result.success).toBe(false);
      expect(hasSuccessfulYearEndRollover(1999)).toBe(false);

      const entry = getYearEndRolloverHistory().find((h) => h.year === 1999);
      expect(entry).toBeDefined();
      expect(entry?.success).toBe(false);
    });
  });
});
