import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { db } from '../database/connection.js';
import { getAbsenceRequestsPaginated } from './absenceService.js';
import { insertTestWorkPeriod } from '../test-support/workPeriodFixtures.js';

/**
 * ABWESENHEITSLISTE — STANDARDFILTER UND OBERGRENZE (Fix 14.12.2026)
 *
 * Fehlerbild: Urlaubsanträge für 2027, im Dezember 2026 gestellt, erschienen in der
 * Admin-Ansicht „Abwesenheiten" nicht — „Ausstehend 0", kein Genehmigen/Ablehnen. Der Kalender
 * zeigte sie, weil er das Jahr ausdrücklich mitschickt.
 *
 * Ursachen in `getAbsenceRequestsPaginated`:
 *  1. Admin ohne `year` → nur Anträge, die im laufenden Jahr beginnen oder enden.
 *  2. Ohne `limit` → höchstens 30 Zeilen (nach `createdAt DESC`).
 *
 * Neues Sollverhalten:
 *  - Admin ohne `year`: alles, was am 01.01. des laufenden Jahres oder später endet, plus jeder
 *    offene Antrag unabhängig vom Jahr.
 *  - Ohne `limit`: alle passenden Zeilen. Mit `limit`: Seiten wie bisher (max. 100).
 *
 * Läuft gegen die geteilte `development.db`; die Admin-Ansicht enthält deshalb auch fremde
 * Zeilen. Geprüft wird nur, ob die hier angelegten IDs enthalten sind oder fehlen. Alle Nutzer
 * tragen das Präfix `tabsdef-` und werden in `afterAll` entfernt (Aufräumnachweis am Ende).
 */

const Y = new Date().getFullYear();
const createdUserIds: number[] = [];

function createUser(suffix: string): number {
  const username = `tabsdef-${suffix}-${Math.random().toString(36).slice(2, 8)}`;
  const result = db
    .prepare(
      `INSERT INTO users (username, email, firstName, lastName, password, role, weeklyHours, hireDate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(username, `${username}@test.local`, 'TAbsDef', suffix, 'hash', 'employee', 40, '2020-01-01');
  const userId = Number(result.lastInsertRowid);
  createdUserIds.push(userId);
  insertTestWorkPeriod(userId, {
    validFrom: '2020-01-01',
    validTo: null,
    weeklyHours: 40,
    workSchedule: null,
    note: 'tabsdef-period',
  });
  return userId;
}

/** Direkt per SQL — die Anlage-Validierung (Urlaubskonto, Vergangenheit) ist hier nicht Prüfgegenstand. */
function insertAbsence(
  userId: number,
  startDate: string,
  endDate: string,
  status: 'pending' | 'approved' | 'rejected'
): number {
  const result = db
    .prepare(
      `INSERT INTO absence_requests (userId, type, startDate, endDate, days, status)
       VALUES (?, 'vacation', ?, ?, 1, ?)`
    )
    .run(userId, startDate, endDate, status);
  return Number(result.lastInsertRowid);
}

/**
 * Räumt jeden `tabsdef-`-Nutzer ab, auch Reste eines abgebrochenen Laufs. user_work_periods
 * wird nicht direkt gelöscht (ein Trigger verbietet, die letzte Periode zu entfernen), sondern
 * über ON DELETE CASCADE beim Löschen des Nutzers (Muster aus absencePeriodAwareness.test.ts).
 */
function cleanup(): void {
  const testUsers = db
    .prepare(`SELECT id FROM users WHERE username LIKE 'tabsdef-%'`)
    .all() as Array<{ id: number }>;
  for (const { id } of testUsers) {
    db.prepare('DELETE FROM absence_requests WHERE userId = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }
}

let userId: number;
const ids = {
  pendingNextYear: 0,
  approvedNextYear: 0,
  pendingLastYear: 0,
  approvedLastYear: 0,
  rejectedLastYear: 0,
  approvedCrossingIntoThisYear: 0,
  approvedThisYear: 0,
};

beforeAll(() => {
  db.pragma('foreign_keys = ON');
  expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  cleanup();
  userId = createUser('main');
  ids.pendingNextYear = insertAbsence(userId, `${Y + 1}-01-11`, `${Y + 1}-01-15`, 'pending');
  ids.approvedNextYear = insertAbsence(userId, `${Y + 1}-02-01`, `${Y + 1}-02-05`, 'approved');
  ids.pendingLastYear = insertAbsence(userId, `${Y - 1}-03-02`, `${Y - 1}-03-03`, 'pending');
  ids.approvedLastYear = insertAbsence(userId, `${Y - 1}-12-29`, `${Y - 1}-12-31`, 'approved');
  ids.rejectedLastYear = insertAbsence(userId, `${Y - 1}-06-01`, `${Y - 1}-06-02`, 'rejected');
  ids.approvedCrossingIntoThisYear = insertAbsence(userId, `${Y - 1}-12-30`, `${Y}-01-02`, 'approved');
  ids.approvedThisYear = insertAbsence(userId, `${Y}-05-04`, `${Y}-05-08`, 'approved');
});

afterAll(() => {
  cleanup();
});

describe('getAbsenceRequestsPaginated — Admin-Standardansicht ohne year', () => {
  it('enthält offene und genehmigte Anträge des Folgejahres (Fehlerbild 2027)', () => {
    const rowIds = getAbsenceRequestsPaginated({}).rows.map((r) => r.id);
    expect(rowIds).toContain(ids.pendingNextYear);
    expect(rowIds).toContain(ids.approvedNextYear);
  });

  it('enthält einen offenen Antrag aus dem Vorjahr', () => {
    const rowIds = getAbsenceRequestsPaginated({}).rows.map((r) => r.id);
    expect(rowIds).toContain(ids.pendingLastYear);
  });

  it('enthält Anträge des laufenden Jahres und den jahresübergreifenden Antrag', () => {
    const rowIds = getAbsenceRequestsPaginated({}).rows.map((r) => r.id);
    expect(rowIds).toContain(ids.approvedThisYear);
    expect(rowIds).toContain(ids.approvedCrossingIntoThisYear);
  });

  it('enthält keine abgeschlossenen Anträge, die vollständig im Vorjahr liegen', () => {
    const rowIds = getAbsenceRequestsPaginated({}).rows.map((r) => r.id);
    expect(rowIds).not.toContain(ids.approvedLastYear);
    expect(rowIds).not.toContain(ids.rejectedLastYear);
  });

  it('status=pending ohne year liefert offene Anträge aller Jahre (Admin-Dashboard)', () => {
    const rowIds = getAbsenceRequestsPaginated({ status: 'pending' }).rows.map((r) => r.id);
    expect(rowIds).toContain(ids.pendingNextYear);
    expect(rowIds).toContain(ids.pendingLastYear);
    expect(rowIds).not.toContain(ids.approvedNextYear);
  });
});

describe('getAbsenceRequestsPaginated — ausdrückliches year bleibt unverändert', () => {
  it('year = Folgejahr liefert nur Anträge dieses Jahres, keine offenen aus dem Vorjahr', () => {
    const rowIds = getAbsenceRequestsPaginated({ year: Y + 1 }).rows.map((r) => r.id);
    expect(rowIds).toContain(ids.pendingNextYear);
    expect(rowIds).toContain(ids.approvedNextYear);
    expect(rowIds).not.toContain(ids.pendingLastYear);
    expect(rowIds).not.toContain(ids.approvedThisYear);
  });

  it('year = Vorjahr liefert die abgeschlossenen Vorjahresanträge (Kalender, Historie)', () => {
    const rowIds = getAbsenceRequestsPaginated({ year: Y - 1 }).rows.map((r) => r.id);
    expect(rowIds).toContain(ids.approvedLastYear);
    expect(rowIds).toContain(ids.rejectedLastYear);
    expect(rowIds).toContain(ids.approvedCrossingIntoThisYear);
    expect(rowIds).not.toContain(ids.pendingNextYear);
  });
});

describe('getAbsenceRequestsPaginated — Mitarbeiteransicht (userId)', () => {
  it('liefert alle eigenen Anträge ohne Jahresfilter', () => {
    const rowIds = getAbsenceRequestsPaginated({ userId }).rows.map((r) => r.id).sort((a, b) => a - b);
    expect(rowIds).toEqual(Object.values(ids).sort((a, b) => a - b));
  });
});

describe('getAbsenceRequestsPaginated — Obergrenze', () => {
  it('ohne limit kommen mehr als 30 Anträge vollständig zurück', () => {
    const bulkUser = createUser('bulk');
    const bulkIds: number[] = [];
    for (let i = 0; i < 35; i++) {
      const day = String((i % 28) + 1).padStart(2, '0');
      const month = String(Math.floor(i / 28) + 1).padStart(2, '0');
      bulkIds.push(insertAbsence(bulkUser, `${Y + 1}-${month}-${day}`, `${Y + 1}-${month}-${day}`, 'pending'));
    }

    const result = getAbsenceRequestsPaginated({ userId: bulkUser });
    expect(result.rows).toHaveLength(35);
    expect(result.total).toBe(35);
    expect(result.hasMore).toBe(false);
    expect(result.totalPages).toBe(1);

    const adminRowIds = getAbsenceRequestsPaginated({}).rows.map((r) => r.id);
    for (const id of bulkIds) expect(adminRowIds).toContain(id);
  });

  it('mit limit wird weiterhin in Seiten geteilt', () => {
    const bulkUser = createdUserIds[createdUserIds.length - 1];
    const page1 = getAbsenceRequestsPaginated({ userId: bulkUser, limit: 10, page: 1 });
    expect(page1.rows).toHaveLength(10);
    expect(page1.total).toBe(35);
    expect(page1.totalPages).toBe(4);
    expect(page1.hasMore).toBe(true);

    const page4 = getAbsenceRequestsPaginated({ userId: bulkUser, limit: 10, page: 4 });
    expect(page4.rows).toHaveLength(5);
    expect(page4.hasMore).toBe(false);
  });

  it('limit über 100 wird weiterhin auf 100 gekappt', () => {
    const bulkUser = createdUserIds[createdUserIds.length - 1];
    const result = getAbsenceRequestsPaginated({ userId: bulkUser, limit: 500 });
    expect(result.limit).toBe(100);
  });
});

describe('Aufräumnachweis', () => {
  it('räumt nach dem Lauf alle tabsdef-Nutzer und ihre Anträge ab', () => {
    cleanup();
    expect(db.prepare(`SELECT id FROM users WHERE username LIKE 'tabsdef-%'`).all()).toHaveLength(0);
    for (const id of createdUserIds) {
      expect(db.prepare('SELECT id FROM absence_requests WHERE userId = ?').get(id)).toBeUndefined();
      expect(db.prepare('SELECT id FROM user_work_periods WHERE userId = ?').get(id)).toBeUndefined();
    }
  });
});
