import { describe, it, expect, afterEach } from 'vitest';
import express, { Request, Response as ExpressResponse, NextFunction } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { db } from '../database/connection.js';
import type { SessionUser } from '../types/index.js';
import usersRouter from '../routes/users.js';
import { updateUser, VacationDaysValidFromError } from './userService.js';
import { upsertVacationBalance, getAllowedVacationDaysValidFromYears } from './vacationBalanceService.js';
import { initializeVacationBalance } from './absenceService.js';
import {
  recordVacationTransaction,
  getVacationBalanceFromTransactions,
  getVacationTransactions,
} from './vacationTransactionService.js';
import { getCurrentYear } from '../utils/timezone.js';

/**
 * Urlaubstage/Jahr ändern — gültig ab Stichtagsjahr, gebucht als Korrektur (Dezember 2026).
 *
 * Auslöser: Bei zwei Mitarbeiterinnen wurde beim Start in das Programm ein anderer
 * Jahresanspruch eingetragen als der tatsächliche (Behelf, um den Startstand abzubilden).
 * Zum neuen Jahr muss der richtige Anspruch gelten, ohne dass Resturlaub verloren geht.
 *
 * Der frühere Weg (`updateVacationEntitlementForUser`) schrieb den neuen Wert per rohem
 * UPDATE in das LAUFENDE und alle folgenden Konten, ohne Journalbuchung. Folgen, die diese
 * Tests ausschließen:
 *   - das laufende Jahr und damit der Übertrag ins Folgejahr verschoben sich sofort;
 *   - bei der nächsten Urlaubsbuchung leitete `syncTakenFromJournal()` `taken` aus dem
 *     Journal ab und drehte die Änderung faktisch zurück („Genommen" wurde negativ).
 *
 * Alle Jahre sind relativ zum laufenden Jahr (CY) gewählt, damit die Tests nicht altern.
 */

const CY = getCurrentYear();
const PREFIX = 'test-urlaubstage-ab-';

let server: Server | undefined;
const createdIds: number[] = [];

function createEmployee(opts: { vacationDays: number; hireDate: string; role?: 'admin' | 'employee' }): number {
  const username = `${PREFIX}${Math.random().toString(36).slice(2, 10)}`;
  const result = db.prepare(`
    INSERT INTO users
      (username, email, firstName, lastName, password, role, weeklyHours, vacationDaysPerYear, hireDate)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    username, `${username}@test.local`, 'Test', 'Urlaubstage', 'hash',
    opts.role ?? 'employee', 40, opts.vacationDays, opts.hireDate
  );
  const id = result.lastInsertRowid as number;
  createdIds.push(id);
  return id;
}

function cleanup(userId: number): void {
  db.prepare('DELETE FROM notifications WHERE userId = ?').run(userId);
  db.prepare('DELETE FROM audit_log WHERE userId = ?').run(userId);
  db.prepare('DELETE FROM vacation_transactions WHERE userId = ?').run(userId);
  db.prepare('DELETE FROM vacation_balance WHERE userId = ?').run(userId);
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  db.prepare('DELETE FROM user_work_periods WHERE userId = ?').run(userId);
  db.prepare('DELETE FROM overtime_transactions WHERE userId = ?').run(userId);
  db.prepare('DELETE FROM overtime_balance WHERE userId = ?').run(userId);
}

interface AccountRow {
  entitlement: number;
  carryover: number;
  taken: number;
  remaining: number;
}

function account(userId: number, year: number): AccountRow | undefined {
  return db.prepare(`
    SELECT entitlement, carryover, taken, remaining FROM vacation_balance WHERE userId = ? AND year = ?
  `).get(userId, year) as AccountRow | undefined;
}

function journalCount(userId: number): number {
  return (db.prepare('SELECT COUNT(*) AS c FROM vacation_transactions WHERE userId = ?')
    .get(userId) as { c: number }).c;
}

function vacationDaysOf(userId: number): number {
  return (db.prepare('SELECT vacationDaysPerYear AS v FROM users WHERE id = ?')
    .get(userId) as { v: number }).v;
}

/**
 * Ausgangslage wie bei den beiden Mitarbeiterinnen: laufendes Jahr mit „verbogenem"
 * Anspruch (35 statt 30), davon 20 genommen → Rest 15. Folgejahreskonto existiert schon
 * (z. B. weil ein Urlaub fürs neue Jahr beantragt wurde) mit Anspruch 35 und Übertrag 15.
 */
function seedStartbestand(): { userId: number; adminId: number } {
  const adminId = createEmployee({ vacationDays: 30, hireDate: '2020-01-01', role: 'admin' });
  const userId = createEmployee({ vacationDays: 35, hireDate: '2020-01-01' });

  upsertVacationBalance({ userId, year: CY, entitlement: 35, carryover: 0, actorId: adminId });
  recordVacationTransaction({
    userId, year: CY, date: `${CY}-06-01`, type: 'vacation_taken', days: -20,
    description: 'Testurlaub', referenceType: 'manual', createdBy: adminId,
  });
  upsertVacationBalance({ userId, year: CY + 1, entitlement: 35, carryover: 15, actorId: adminId });

  return { userId, adminId };
}

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
  while (createdIds.length > 0) {
    cleanup(createdIds.pop()!);
  }
});

describe('Urlaubstage/Jahr ändern — gültig ab Stichtagsjahr', () => {
  it('Standard ist das nächste Jahr; erlaubt sind laufendes und nächstes Jahr', () => {
    expect(getAllowedVacationDaysValidFromYears()).toEqual({ min: CY, max: CY + 1, defaultYear: CY + 1 });
  });

  it('ohne Angabe: laufendes Jahr bleibt unberührt, Folgejahr wird per Korrektur angepasst, Resturlaub bleibt', async () => {
    const { userId, adminId } = seedStartbestand();
    const vorher = account(userId, CY)!;
    const journalVorherCY = getVacationTransactions(userId, { year: CY });

    await updateUser(userId, { vacationDaysPerYear: 30 }, { actorId: adminId });

    // Laufendes Jahr: nichts verändert — weder Spalten noch Journal.
    expect(account(userId, CY)).toEqual(vorher);
    expect(account(userId, CY)!.remaining).toBe(15);
    expect(getVacationTransactions(userId, { year: CY })).toEqual(journalVorherCY);

    // Folgejahr: neuer Anspruch, Übertrag (= Resturlaub) unverändert 15.
    const next = account(userId, CY + 1)!;
    expect(next.entitlement).toBe(30);
    expect(next.carryover).toBe(15);
    expect(next.taken).toBe(0);
    expect(next.remaining).toBe(45);
    expect(getVacationBalanceFromTransactions(userId, CY + 1)).toBe(45);

    // Nachvollziehbar gebucht: genau eine Korrektur −5 mit Begründung und Auslöser.
    const korrekturen = getVacationTransactions(userId, { year: CY + 1 }).filter((t) => t.type === 'correction');
    expect(korrekturen).toHaveLength(1);
    expect(korrekturen[0].days).toBe(-5);
    expect(korrekturen[0].description).toContain('35 → 30');
    expect(korrekturen[0].description).toContain(`gültig ab ${CY + 1}`);
    expect(korrekturen[0].createdBy).toBe(adminId);

    expect(vacationDaysOf(userId)).toBe(30);
  });

  it('REGRESSION: eine spätere Urlaubsbuchung dreht die Änderung nicht zurück', async () => {
    const { userId, adminId } = seedStartbestand();
    await updateUser(userId, { vacationDaysPerYear: 30 }, { actorId: adminId });

    recordVacationTransaction({
      userId, year: CY + 1, date: `${CY + 1}-03-02`, type: 'vacation_taken', days: -2,
      description: 'Urlaub im neuen Jahr', referenceType: 'manual', createdBy: adminId,
    });

    const next = account(userId, CY + 1)!;
    expect(next.entitlement).toBe(30);
    expect(next.taken).toBe(2);       // alter Fehler: hier stand −3
    expect(next.remaining).toBe(43);  // alter Fehler: hier stand 48
    expect(getVacationBalanceFromTransactions(userId, CY + 1)).toBe(43);
  });

  it('Folgejahreskonto existiert noch nicht: entsteht später direkt mit neuem Anspruch und vollem Übertrag', async () => {
    const adminId = createEmployee({ vacationDays: 30, hireDate: '2020-01-01', role: 'admin' });
    const userId = createEmployee({ vacationDays: 35, hireDate: '2020-01-01' });
    upsertVacationBalance({ userId, year: CY, entitlement: 35, carryover: 0, actorId: adminId });
    recordVacationTransaction({
      userId, year: CY, date: `${CY}-06-01`, type: 'vacation_taken', days: -20,
      description: 'Testurlaub', referenceType: 'manual', createdBy: adminId,
    });
    const vorher = account(userId, CY)!;
    const buchungenVorher = journalCount(userId);

    await updateUser(userId, { vacationDaysPerYear: 30 }, { actorId: adminId });

    expect(account(userId, CY)).toEqual(vorher);
    expect(journalCount(userId)).toBe(buchungenVorher); // keine Buchung nötig
    expect(account(userId, CY + 1)).toBeUndefined();

    // Kontoanlage wie beim Jahreswechsel / Urlaubsantrag fürs neue Jahr.
    initializeVacationBalance(userId, CY + 1);
    const next = account(userId, CY + 1)!;
    expect(next.entitlement).toBe(30);
    expect(next.carryover).toBe(15);
    expect(next.remaining).toBe(45);
  });

  it('gültig ab laufendem Jahr: laufendes Konto per Korrektur, Genommen bleibt, Vorjahr unberührt', async () => {
    const adminId = createEmployee({ vacationDays: 30, hireDate: '2020-01-01', role: 'admin' });
    const userId = createEmployee({ vacationDays: 30, hireDate: '2020-01-01' });
    db.prepare(`
      INSERT INTO vacation_balance (userId, year, entitlement, carryover, taken) VALUES (?, ?, 30, 0, 28)
    `).run(userId, CY - 1);
    upsertVacationBalance({ userId, year: CY, entitlement: 30, carryover: 0, actorId: adminId });
    recordVacationTransaction({
      userId, year: CY, date: `${CY}-04-01`, type: 'vacation_taken', days: -10,
      description: 'Testurlaub', referenceType: 'manual', createdBy: adminId,
    });
    const vorjahr = account(userId, CY - 1)!;

    await updateUser(userId, { vacationDaysPerYear: 28 }, { vacationDaysValidFromYear: CY, actorId: adminId });

    const cur = account(userId, CY)!;
    expect(cur.entitlement).toBe(28);
    expect(cur.taken).toBe(10);
    expect(cur.remaining).toBe(18);
    expect(getVacationBalanceFromTransactions(userId, CY)).toBe(18);
    expect(account(userId, CY - 1)).toEqual(vorjahr);
  });

  it('unzulässiges Jahr (Vergangenheit, übernächstes Jahr): Abbruch, nichts geschrieben', async () => {
    const { userId, adminId } = seedStartbestand();
    const cy = account(userId, CY);
    const next = account(userId, CY + 1);
    const buchungen = journalCount(userId);

    for (const year of [CY - 1, CY + 2]) {
      await expect(
        updateUser(userId, { vacationDaysPerYear: 30, firstName: 'Geändert' }, { vacationDaysValidFromYear: year, actorId: adminId })
      ).rejects.toThrow(VacationDaysValidFromError);
    }

    expect(vacationDaysOf(userId)).toBe(35);
    expect((db.prepare('SELECT firstName FROM users WHERE id = ?').get(userId) as { firstName: string }).firstName).toBe('Test');
    expect(account(userId, CY)).toEqual(cy);
    expect(account(userId, CY + 1)).toEqual(next);
    expect(journalCount(userId)).toBe(buchungen);
  });

  it('unveränderter Wert (z. B. Speichern anderer Felder): keine Buchung', async () => {
    const { userId, adminId } = seedStartbestand();
    const buchungen = journalCount(userId);

    await updateUser(userId, { vacationDaysPerYear: 35, firstName: 'Neu' }, { actorId: adminId });

    expect(journalCount(userId)).toBe(buchungen);
    expect(account(userId, CY + 1)!.entitlement).toBe(35);
  });

  it('Eintritt im Folgejahr: Anspruch wird anteilig neu berechnet', async () => {
    const adminId = createEmployee({ vacationDays: 30, hireDate: '2020-01-01', role: 'admin' });
    const hireDate = `${CY + 1}-07-01`;
    const userId = createEmployee({ vacationDays: 30, hireDate });
    initializeVacationBalance(userId, CY + 1);
    const anteiligAlt = account(userId, CY + 1)!.entitlement;
    expect(anteiligAlt).toBeGreaterThan(0);
    expect(anteiligAlt).toBeLessThan(30);

    await updateUser(userId, { vacationDaysPerYear: 20 }, { actorId: adminId });

    const neu = account(userId, CY + 1)!.entitlement;
    expect(neu).toBeLessThan(anteiligAlt);
    expect(neu).toBeLessThan(20);
    expect(getVacationBalanceFromTransactions(userId, CY + 1)).toBe(neu);
  });
});

describe('PUT /api/users/:id — vacationDaysValidFromYear', () => {
  function sessionFor(id: number): SessionUser {
    return {
      id, username: 'admin-test', email: 'a@test.local', firstName: 'A', lastName: 'B',
      role: 'admin', weeklyHours: 40, vacationDaysPerYear: 30, hireDate: '2020-01-01',
    };
  }

  async function start(sessionUser: SessionUser): Promise<string> {
    const app = express();
    app.use(express.json());
    app.use((req: Request, _res: ExpressResponse, next: NextFunction) => {
      req.session = { user: sessionUser } as unknown as Request['session'];
      next();
    });
    app.use('/api/users', usersRouter);
    return new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server!.address() as AddressInfo;
        resolve(`http://127.0.0.1:${port}`);
      });
    });
  }

  async function put(baseUrl: string, id: number, body: unknown): Promise<Response> {
    return fetch(`${baseUrl}/api/users/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('ohne Feld (ältere App): gilt ab nächstem Jahr, laufendes Konto unberührt, Mitarbeiter benachrichtigt', async () => {
    const { userId, adminId } = seedStartbestand();
    const vorher = account(userId, CY);
    const baseUrl = await start(sessionFor(adminId));

    const res = await put(baseUrl, userId, { vacationDaysPerYear: 30 });
    expect(res.status).toBe(200);

    expect(account(userId, CY)).toEqual(vorher);
    expect(account(userId, CY + 1)!.entitlement).toBe(30);
    const note = db.prepare(`
      SELECT message FROM notifications WHERE userId = ? AND type = 'vacation_days_adjusted'
    `).get(userId) as { message: string } | undefined;
    expect(note?.message).toContain(`ab ${CY + 1}`);
  });

  it('Jahr außerhalb des Bereichs → 400, nichts geändert', async () => {
    const { userId, adminId } = seedStartbestand();
    const buchungen = journalCount(userId);
    const baseUrl = await start(sessionFor(adminId));

    const res = await put(baseUrl, userId, { vacationDaysPerYear: 30, vacationDaysValidFromYear: CY - 1 });
    expect(res.status).toBe(400);
    expect(vacationDaysOf(userId)).toBe(35);
    expect(journalCount(userId)).toBe(buchungen);
  });

  it('keine Jahreszahl → 400', async () => {
    const { userId, adminId } = seedStartbestand();
    const baseUrl = await start(sessionFor(adminId));

    const res = await put(baseUrl, userId, { vacationDaysPerYear: 30, vacationDaysValidFromYear: '2027' });
    expect(res.status).toBe(400);
    expect(vacationDaysOf(userId)).toBe(35);
  });
});
