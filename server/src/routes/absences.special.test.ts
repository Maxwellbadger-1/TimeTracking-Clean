import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express, { Request, Response as ExpressResponse, NextFunction } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { db } from '../database/connection.js';
import type { SessionUser } from '../types/index.js';
import absencesRouter from './absences.js';
import { insertTestWorkPeriod } from '../test-support/workPeriodFixtures.js';

/**
 * SONDERURLAUB (14.12.2026) — Ende-zu-Ende über echtes HTTP (Muster workPeriods.authorization).
 *
 * Anforderung: Nur Administratoren vergeben Sonderurlaub; Bemerkung optional; gutgeschrieben
 * wird das Tagessoll des jeweiligen Tages nach der an diesem Tag gültigen Periode (Wochenplan
 * oder Wochenstunden/5, Feiertag 0 h); bezahlt, kein Abzug vom Urlaubskonto; Mitarbeiter wird
 * benachrichtigt; Kollegen sehen im Teamkalender nur „Abwesend" ohne Bemerkung.
 *
 * Dazu die beiden mitbehobenen Funde: Status lässt sich nicht mehr per PUT setzen (vorher
 * Selbstgenehmigung möglich), und die Admin-Notiz schreibt nur ein Admin.
 *
 * Alle Daten liegen in der Vergangenheit (November/April–Mai 2026), denn für Tage in der
 * Zukunft wird nichts gutgeschrieben (Referenzdatum heute). Läuft gegen die geteilte
 * development.db; jeder Nutzer trägt das Präfix tspecial- und wird nach jedem Test entfernt.
 */

let server: Server | undefined;

function startTestServer(sessionUser: SessionUser): Promise<string> {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: ExpressResponse, next: NextFunction) => {
    req.session = { user: sessionUser } as unknown as Request['session'];
    next();
  });
  app.use('/api/absences', absencesRouter);
  return new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server!.address() as AddressInfo;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

async function stopTestServer(): Promise<void> {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
}

function createUser(suffix: string, role: 'admin' | 'employee'): SessionUser {
  const username = `tspecial-${suffix}-${Math.random().toString(36).slice(2, 8)}`;
  const id = Number(
    db
      .prepare(
        `INSERT INTO users (username, email, firstName, lastName, password, role, weeklyHours, hireDate)
         VALUES (?, ?, ?, ?, 'hash', ?, 40, '2020-01-01')`
      )
      .run(username, `${username}@test.local`, 'TSpecial', suffix, role).lastInsertRowid
  );
  return {
    id,
    username,
    email: `${username}@test.local`,
    firstName: 'TSpecial',
    lastName: suffix,
    role,
    weeklyHours: 40,
    vacationDaysPerYear: 30,
    hireDate: '2020-01-01',
  };
}

function cleanupTestUsers(): void {
  const ids = (db.prepare(`SELECT id FROM users WHERE username LIKE 'tspecial-%'`).all() as Array<{ id: number }>).map(
    (r) => r.id
  );
  if (ids.length === 0) return;
  const ph = ids.map(() => '?').join(',');
  db.prepare(`DELETE FROM audit_log WHERE userId IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM notifications WHERE userId IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM overtime_transactions WHERE userId IN (${ph}) OR createdBy IN (${ph})`).run(...ids, ...ids);
  db.prepare(`DELETE FROM overtime_balance WHERE userId IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM work_time_accounts WHERE userId IN (${ph})`).run(...ids);
  db.prepare(`DELETE FROM vacation_transactions WHERE userId IN (${ph}) OR createdBy IN (${ph})`).run(...ids, ...ids);
  db.prepare(`DELETE FROM absence_requests WHERE userId IN (${ph}) OR approvedBy IN (${ph})`).run(...ids, ...ids);
  db.prepare(`DELETE FROM users WHERE id IN (${ph})`).run(...ids);
}

async function post(url: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function put(url: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function specialCredits(userId: number): Array<{ date: string; hours: number }> {
  return db
    .prepare(
      `SELECT date, SUM(hours) AS hours FROM overtime_transactions
       WHERE userId = ? AND type = 'special_credit' GROUP BY date ORDER BY date`
    )
    .all(userId) as Array<{ date: string; hours: number }>;
}

let admin: SessionUser;
let employee: SessionUser;
let colleague: SessionUser;

beforeEach(() => {
  db.pragma('foreign_keys = ON');
  cleanupTestUsers();
  admin = createUser('admin', 'admin');
  employee = createUser('emp', 'employee');
  colleague = createUser('colleague', 'employee');
  for (const user of [admin, colleague]) {
    insertTestWorkPeriod(user.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
  }
});

afterEach(async () => {
  await stopTestServer();
  cleanupTestUsers();
});

describe('Sonderurlaub — nur Administratoren', () => {
  it('Mitarbeiter: POST type=special → 403, nichts angelegt', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const base = await startTestServer(employee);
    const res = await post(`${base}/api/absences`, { type: 'special', startDate: '2026-11-09', endDate: '2026-11-09' });
    expect(res.status).toBe(403);
    expect(db.prepare(`SELECT COUNT(*) c FROM absence_requests WHERE userId = ?`).get(employee.id)).toEqual({ c: 0 });
  });

  it('Mitarbeiter kann für sich auch über userId-Umweg keinen Sonderurlaub anlegen', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const base = await startTestServer(employee);
    const res = await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-11-09', endDate: '2026-11-09' });
    expect(res.status).toBe(403);
  });
});

describe('Sonderurlaub — Vergabe durch den Admin', () => {
  it('40 h/Woche: sofort genehmigt, Genehmigender gesetzt, 5 Tage × 8 h gutgeschrieben, Urlaubskonto unberührt', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const vacationBefore = db.prepare(`SELECT * FROM vacation_balance WHERE userId = ? ORDER BY year`).all(employee.id);

    const base = await startTestServer(admin);
    const res = await post(`${base}/api/absences`, {
      type: 'special', userId: employee.id, startDate: '2026-11-09', endDate: '2026-11-13', reason: 'Hochzeit',
    });
    expect(res.status).toBe(201);

    const row = db.prepare(`SELECT * FROM absence_requests WHERE userId = ?`).get(employee.id) as Record<string, unknown>;
    expect(row.type).toBe('special');
    expect(row.status).toBe('approved');
    expect(row.approvedBy).toBe(admin.id);
    expect(row.approvedAt).not.toBeNull();
    expect(row.days).toBe(5);
    expect(row.reason).toBe('Hochzeit');

    expect(specialCredits(employee.id)).toEqual([
      { date: '2026-11-09', hours: 8 },
      { date: '2026-11-10', hours: 8 },
      { date: '2026-11-11', hours: 8 },
      { date: '2026-11-12', hours: 8 },
      { date: '2026-11-13', hours: 8 },
    ]);

    // Bezahlt und ohne Abzug: keine Urlaubsbuchung, kein Urlaubskonto angelegt oder verändert.
    expect(db.prepare(`SELECT COUNT(*) c FROM vacation_transactions WHERE userId = ?`).get(employee.id)).toEqual({ c: 0 });
    expect(db.prepare(`SELECT * FROM vacation_balance WHERE userId = ? ORDER BY year`).all(employee.id)).toEqual(vacationBefore);

    // Saldo der Woche: Soll 40 h, Ist 40 h (Gutschrift) → 0 h, nicht −40 h wie bei unbezahltem Urlaub.
    const balance = db
      .prepare(`SELECT targetHours, actualHours FROM overtime_balance WHERE userId = ? AND month = '2026-11'`)
      .get(employee.id) as { targetHours: number; actualHours: number } | undefined;
    expect(balance).toBeDefined();
    expect(balance!.actualHours).toBeGreaterThanOrEqual(40);
  });

  it('Bemerkung ist optional', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const base = await startTestServer(admin);
    const res = await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-11-16', endDate: '2026-11-16' });
    expect(res.status).toBe(201);
    expect((db.prepare(`SELECT reason FROM absence_requests WHERE userId = ?`).get(employee.id) as { reason: string | null }).reason).toBeNull();
  });

  it('individueller Wochenplan (Mo 8, Di 0, Mi 6, Do 8, Fr 2): 4 Tage, gutgeschrieben 8/6/8/2 h', async () => {
    insertTestWorkPeriod(employee.id, {
      validFrom: '2020-01-01', validTo: null, weeklyHours: 24,
      workSchedule: { monday: 8, tuesday: 0, wednesday: 6, thursday: 8, friday: 2, saturday: 0, sunday: 0 },
    });
    const base = await startTestServer(admin);
    const res = await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-11-09', endDate: '2026-11-13' });
    expect(res.status).toBe(201);
    expect((db.prepare(`SELECT days FROM absence_requests WHERE userId = ?`).get(employee.id) as { days: number }).days).toBe(4);
    // Der Rebuild schreibt wie bei Urlaub/Krankheit je Abwesenheitstag eine Gutschriftzeile —
    // an Tagen ohne Soll über 0 h (overtimeTransactionRebuildService.handleAbsenceDay).
    expect(specialCredits(employee.id)).toEqual([
      { date: '2026-11-09', hours: 8 },
      { date: '2026-11-10', hours: 0 },
      { date: '2026-11-11', hours: 6 },
      { date: '2026-11-12', hours: 8 },
      { date: '2026-11-13', hours: 2 },
    ]);
  });

  it('Stundenumstellung mitten im Sonderurlaub (ab Do 12.11. 20 h/Woche): 8/8/8/4/4 h — jede Periode für ihre Tage', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: '2026-11-12', weeklyHours: 40, workSchedule: null });
    insertTestWorkPeriod(employee.id, { validFrom: '2026-11-12', validTo: null, weeklyHours: 20, workSchedule: null });
    const base = await startTestServer(admin);
    const res = await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-11-09', endDate: '2026-11-13' });
    expect(res.status).toBe(201);
    expect(specialCredits(employee.id)).toEqual([
      { date: '2026-11-09', hours: 8 },
      { date: '2026-11-10', hours: 8 },
      { date: '2026-11-11', hours: 8 },
      { date: '2026-11-12', hours: 4 },
      { date: '2026-11-13', hours: 4 },
    ]);
  });

  it('Feiertag (01.05.2026) zählt nicht als Tag und bekommt 0 h gutgeschrieben', async () => {
    expect(db.prepare(`SELECT 1 AS x FROM holidays WHERE date = '2026-05-01'`).get()).toEqual({ x: 1 });
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const base = await startTestServer(admin);
    const res = await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-04-27', endDate: '2026-05-01' });
    expect(res.status).toBe(201);
    expect((db.prepare(`SELECT days FROM absence_requests WHERE userId = ?`).get(employee.id) as { days: number }).days).toBe(4);
    expect(specialCredits(employee.id)).toEqual([
      { date: '2026-04-27', hours: 8 },
      { date: '2026-04-28', hours: 8 },
      { date: '2026-04-29', hours: 8 },
      { date: '2026-04-30', hours: 8 },
      { date: '2026-05-01', hours: 0 }, // Feiertag: Soll 0 h → Gutschrift 0 h
    ]);
  });

  it('Mitarbeiter wird benachrichtigt, Admins bekommen keine „Neuer Antrag"-Meldung', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const base = await startTestServer(admin);
    await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-11-09', endDate: '2026-11-10', reason: 'Umzug' });

    const employeeNotes = db.prepare(`SELECT type, title, message FROM notifications WHERE userId = ?`).all(employee.id) as Array<{ type: string; title: string; message: string }>;
    expect(employeeNotes).toHaveLength(1);
    expect(employeeNotes[0].title).toBe('Sonderurlaub eingetragen');
    expect(employeeNotes[0].message).toContain('09.11.2026 bis 10.11.2026');
    expect(employeeNotes[0].message).toContain('Bemerkung: Umzug');
    expect(db.prepare(`SELECT COUNT(*) c FROM notifications WHERE userId = ? AND type = 'absence_requested'`).get(admin.id)).toEqual({ c: 0 });
  });

  it('Admin trägt sich selbst Sonderurlaub ein: erlaubt, keine Benachrichtigung', async () => {
    const base = await startTestServer(admin);
    const res = await post(`${base}/api/absences`, { type: 'special', startDate: '2026-11-09', endDate: '2026-11-09' });
    expect(res.status).toBe(201);
    const row = db.prepare(`SELECT status, approvedBy FROM absence_requests WHERE userId = ?`).get(admin.id);
    expect(row).toEqual({ status: 'approved', approvedBy: admin.id });
    expect(db.prepare(`SELECT COUNT(*) c FROM notifications WHERE userId = ?`).get(admin.id)).toEqual({ c: 0 });
  });

  it('Überschneidung mit einem Sonderurlaub nennt „Sonderurlaub"', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const base = await startTestServer(admin);
    await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-11-09', endDate: '2026-11-10' });
    const res = await post(`${base}/api/absences`, { type: 'sick', userId: employee.id, startDate: '2026-11-10', endDate: '2026-11-10' });
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toContain('Sonderurlaub');
  });

  it('Stornieren entfernt die Gutschrift und meldet „storniert", nicht „abgelehnt"', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const base = await startTestServer(admin);
    const created = await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-11-09', endDate: '2026-11-11' });
    const id = (created.body.data as { id: number }).id;
    expect(specialCredits(employee.id)).toHaveLength(3);

    const res = await post(`${base}/api/absences/${id}/reject`, { adminNote: 'falscher Zeitraum' });
    expect(res.status).toBe(200);
    expect((db.prepare(`SELECT status FROM absence_requests WHERE id = ?`).get(id) as { status: string }).status).toBe('rejected');
    expect(specialCredits(employee.id)).toEqual([]);

    const titles = (db.prepare(`SELECT title FROM notifications WHERE userId = ? ORDER BY id`).all(employee.id) as Array<{ title: string }>).map((n) => n.title);
    expect(titles).toEqual(['Sonderurlaub eingetragen', 'Sonderurlaub storniert']);
  });
});

describe('Teamkalender — Kollegen sehen neutral „Abwesend" ohne Bemerkung', () => {
  it('Kollege: type=absent, reason=null; Eigentümer: type=special, reason=null; Admin: type=special', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const year = new Date().getFullYear();
    // Im laufenden Jahr, damit /team (laufendes + Folgejahr) ihn liefert.
    const day = `${year}-01-05`;
    const adminBase = await startTestServer(admin);
    const created = await post(`${adminBase}/api/absences`, { type: 'special', userId: employee.id, startDate: day, endDate: day, reason: 'Todesfall' });
    expect(created.status).toBe(201);
    const id = (created.body.data as { id: number }).id;
    await stopTestServer();

    const fetchTeam = async (viewer: SessionUser) => {
      const base = await startTestServer(viewer);
      const res = await fetch(`${base}/api/absences/team`);
      const body = (await res.json()) as { data: Array<{ id: number; type: string; reason: string | null; adminNote: string | null }> };
      await stopTestServer();
      return body.data.find((a) => a.id === id);
    };

    expect(await fetchTeam(colleague)).toMatchObject({ type: 'absent', reason: null, adminNote: null });
    expect(await fetchTeam(employee)).toMatchObject({ type: 'special', reason: null });
    expect(await fetchTeam(admin)).toMatchObject({ type: 'special', reason: null });
  });
});

describe('Änderungsweg (PUT) — mitbehobene Lücken', () => {
  it('status lässt sich per PUT nicht setzen (vorher Selbstgenehmigung möglich)', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const id = Number(
      db
        .prepare(`INSERT INTO absence_requests (userId, type, startDate, endDate, days, status) VALUES (?, 'unpaid', '2026-11-09', '2026-11-09', 1, 'pending')`)
        .run(employee.id).lastInsertRowid
    );
    const base = await startTestServer(employee);
    const res = await put(`${base}/api/absences/${id}`, { status: 'approved' });
    expect(res.status).toBe(400);
    expect((db.prepare(`SELECT status FROM absence_requests WHERE id = ?`).get(id) as { status: string }).status).toBe('pending');
  });

  it('Admin-Notiz darf der Eigentümer nicht schreiben', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const id = Number(
      db
        .prepare(`INSERT INTO absence_requests (userId, type, startDate, endDate, days, status) VALUES (?, 'unpaid', '2026-11-09', '2026-11-09', 1, 'pending')`)
        .run(employee.id).lastInsertRowid
    );
    const base = await startTestServer(employee);
    const res = await put(`${base}/api/absences/${id}`, { adminNote: 'genehmigt vom Chef' });
    expect(res.status).toBe(403);
    expect((db.prepare(`SELECT adminNote FROM absence_requests WHERE id = ?`).get(id) as { adminNote: string | null }).adminNote).toBeNull();
  });

  it('Eigentümer kann den Grund eines offenen Antrags weiterhin ändern', async () => {
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 40, workSchedule: null });
    const id = Number(
      db
        .prepare(`INSERT INTO absence_requests (userId, type, startDate, endDate, days, status) VALUES (?, 'unpaid', '2026-11-09', '2026-11-09', 1, 'pending')`)
        .run(employee.id).lastInsertRowid
    );
    const base = await startTestServer(employee);
    const res = await put(`${base}/api/absences/${id}`, { reason: 'Arzttermin' });
    expect(res.status).toBe(200);
  });
});

describe('Aufräumnachweis', () => {
  it('kein tspecial-Nutzer bleibt zurück', () => {
    cleanupTestUsers();
    expect(db.prepare(`SELECT COUNT(*) c FROM users WHERE username LIKE 'tspecial-%'`).get()).toEqual({ c: 0 });
  });
});

describe('Sonderurlaub rechnet exakt wie Urlaub (gleiche Stunden je Tag, gleicher Saldo)', () => {
  it('derselbe Zeitraum als Urlaub (genehmigt) und als Sonderurlaub ergibt dieselben Gutschriften und denselben Monatssaldo', async () => {
    const schedule = { monday: 8, tuesday: 0, wednesday: 6, thursday: 8, friday: 2, saturday: 0, sunday: 0 };
    insertTestWorkPeriod(employee.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 24, workSchedule: schedule });
    // Zwilling mit identischem Arbeitszeitmodell, der denselben Zeitraum als Urlaub nimmt.
    const twin = createUser('twin', 'employee');
    insertTestWorkPeriod(twin.id, { validFrom: '2020-01-01', validTo: null, weeklyHours: 24, workSchedule: schedule });

    const base = await startTestServer(admin);
    // Sonderurlaub für employee
    expect((await post(`${base}/api/absences`, { type: 'special', userId: employee.id, startDate: '2026-11-09', endDate: '2026-11-13' })).status).toBe(201);
    // Urlaub für colleague, regulär beantragt und genehmigt
    db.prepare(`INSERT OR IGNORE INTO vacation_balance (userId, year, entitlement, carryover, taken) VALUES (?, 2026, 30, 0, 0)`).run(twin.id);
    const vac = await post(`${base}/api/absences`, { type: 'vacation', userId: twin.id, startDate: '2026-11-09', endDate: '2026-11-13' });
    expect(vac.status).toBe(201);
    const vacId = (vac.body.data as { id: number }).id;
    expect((await post(`${base}/api/absences/${vacId}/approve`, {})).status).toBe(200);

    const vacationCredits = db
      .prepare(`SELECT date, SUM(hours) AS hours FROM overtime_transactions WHERE userId = ? AND type = 'vacation_credit' GROUP BY date ORDER BY date`)
      .all(twin.id);
    expect(specialCredits(employee.id)).toEqual(vacationCredits);

    const days = (id: number) => (db.prepare(`SELECT days FROM absence_requests WHERE userId = ?`).get(id) as { days: number }).days;
    expect(days(employee.id)).toBe(days(twin.id));

    const nov = (id: number) =>
      db.prepare(`SELECT targetHours, actualHours, overtime FROM overtime_balance WHERE userId = ? AND month = '2026-11'`).get(id);
    expect(nov(employee.id)).toEqual(nov(twin.id));

    // Einziger Unterschied: Urlaub bucht das Urlaubskonto, Sonderurlaub nicht.
    // (Beim Urlaub entsteht zusätzlich die Anspruchsbuchung des neu angelegten Kontos.)
    expect(db.prepare(`SELECT COUNT(*) c FROM vacation_transactions WHERE userId = ? AND type = 'vacation_taken'`).get(twin.id)).toEqual({ c: 1 });
    expect(db.prepare(`SELECT COUNT(*) c FROM vacation_transactions WHERE userId = ?`).get(employee.id)).toEqual({ c: 0 });
  });
});
