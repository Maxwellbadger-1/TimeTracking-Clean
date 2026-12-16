/**
 * Prüfskript für utils/vacationYearSplit.ts (Desktop v1.9.2, Urlaub über den Jahreswechsel).
 *
 * Wie timeUtils.periods.test.ts als `npx tsx`-Skript mit node:assert, weil der vitest-Lauf
 * des Desktop-Projekts an `@testing-library/react` scheitert (vorbestehend, siehe dort).
 *
 * Ausführung: npx tsx src/utils/vacationYearSplit.test.ts
 */
import assert from 'node:assert/strict';
import { splitDateRangeByYear, findVacationShortfall, getBalanceYears, availableForNewVacation, availableForRequest } from './vacationYearSplit';
import { countWorkingDaysForUser } from './timeUtils';
import type { WorkTimePeriod } from '../types';

let failed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`✗ ${name}`);
    console.error(error);
  }
}

const period: WorkTimePeriod = {
  id: 1,
  userId: 1,
  validFrom: '2020-01-01',
  validTo: null,
  weeklyHours: 40,
  workSchedule: null,
  note: null,
  createdAt: '2020-01-01T00:00:00.000Z',
  createdBy: null,
  isFirst: true,
  isCurrent: true,
};
// Feiertage wie in der Produktion (Bayern): Neujahr, Heilige Drei Könige, Weihnachten.
const holidays: ReadonlySet<string> = new Set([
  '2026-12-25', '2026-12-26', '2027-01-01', '2027-01-06',
]);

function demands(start: string, end: string) {
  return splitDateRangeByYear(start, end).map((s) => ({
    year: s.year,
    days: countWorkingDaysForUser(s.startDate, s.endDate, [period], holidays),
  }));
}

test('zerlegt am 31.12.', () => {
  assert.deepEqual(splitDateRangeByYear('2026-12-28', '2027-01-08'), [
    { year: 2026, startDate: '2026-12-28', endDate: '2026-12-31' },
    { year: 2027, startDate: '2027-01-01', endDate: '2027-01-08' },
  ]);
});

test('innerhalb eines Jahres genau ein Abschnitt', () => {
  assert.deepEqual(splitDateRangeByYear('2026-06-01', '2026-06-05'), [
    { year: 2026, startDate: '2026-06-01', endDate: '2026-06-05' },
  ]);
});

test('ungültige Eingaben → leer', () => {
  assert.deepEqual(splitDateRangeByYear('2027-01-08', '2026-12-28'), []);
  assert.deepEqual(splitDateRangeByYear('', '2026-12-28'), []);
});

test('Praxisfall Benedikt: 28.12.2026–08.01.2027 = 4 + 4 Tage, Summe wie Gesamtzählung', () => {
  const d = demands('2026-12-28', '2027-01-08');
  assert.deepEqual(d, [{ year: 2026, days: 4 }, { year: 2027, days: 4 }]);
  assert.equal(
    d[0].days + d[1].days,
    countWorkingDaysForUser('2026-12-28', '2027-01-08', [period], holidays)
  );
});

test('6 Tage Rest 2026 reichen für 4 Tage 2026 — früher blockiert (8 > 6), jetzt erlaubt', () => {
  const d = demands('2026-12-28', '2027-01-08');
  assert.equal(findVacationShortfall(d, new Map([[2026, 6]])), null);
});

test('2 Tage Rest 2026 reichen nicht für 4 Tage 2026 → Fehlbetrag 2026', () => {
  const d = demands('2026-12-28', '2027-01-08');
  assert.deepEqual(findVacationShortfall(d, new Map([[2026, 2]])), { year: 2026, days: 4, remaining: 2 });
});

test('Urlaub ganz im Folgejahr wird nicht am Rest des laufenden Jahres gemessen', () => {
  const d = demands('2027-01-11', '2027-01-22'); // 10 Tage
  assert.equal(findVacationShortfall(d, new Map([[2026, 3]])), null);
});

test('innerhalb des laufenden Jahres unverändert: 5 Tage bei 3 Rest → Fehlbetrag', () => {
  const d = demands('2026-06-01', '2026-06-05');
  assert.deepEqual(findVacationShortfall(d, new Map([[2026, 3]])), { year: 2026, days: 5, remaining: 3 });
});

test('Rest unbekannt (Konto lädt noch) → keine Behauptung', () => {
  const d = demands('2026-06-01', '2026-06-05');
  assert.equal(findVacationShortfall(d, new Map([[2026, undefined]])), null);
});

test('Teil ohne Arbeitstag zählt nicht: 31.12.2061 Samstag', () => {
  const d = splitDateRangeByYear('2061-12-31', '2062-01-06').map((s) => ({
    year: s.year,
    days: countWorkingDaysForUser(s.startDate, s.endDate, [period], new Set()),
  }));
  assert.equal(d[0].days, 0);
  assert.equal(findVacationShortfall(d, new Map([[2061, 0]])), null);
});

// --- getBalanceYears (v1.9.7): welches Konto zeigt das Formular? ---

test('Fall Silvia: Urlaub Feb. 2027, beantragt Dez. 2026 → Konto 2027, abfragbar', () => {
  const d = demands('2027-02-15', '2027-02-24');
  assert.deepEqual(getBalanceYears('2027-02-15', '2027-02-24', d, 2026), [{ year: 2027, queryable: true }]);
});

test('Urlaub im laufenden Jahr → nur Konto des laufenden Jahres', () => {
  const d = demands('2026-06-01', '2026-06-05');
  assert.deepEqual(getBalanceYears('2026-06-01', '2026-06-05', d, 2026), [{ year: 2026, queryable: true }]);
});

test('über den Jahreswechsel → beide Konten', () => {
  const d = demands('2026-12-28', '2027-01-08');
  assert.deepEqual(getBalanceYears('2026-12-28', '2027-01-08', d, 2026), [
    { year: 2026, queryable: true },
    { year: 2027, queryable: true },
  ]);
});

test('Teil ohne Arbeitstag fällt weg: 31.12.2061 Samstag → nur 2062', () => {
  const d = splitDateRangeByYear('2061-12-31', '2062-01-06').map((s) => ({
    year: s.year,
    days: countWorkingDaysForUser(s.startDate, s.endDate, [period], new Set()),
  }));
  assert.deepEqual(getBalanceYears('2061-12-31', '2062-01-06', d, 2061), [{ year: 2062, queryable: true }]);
});

test('Vorschau noch nicht berechnet → Jahre des Zeitraums', () => {
  assert.deepEqual(getBalanceYears('2027-02-15', '2027-02-24', null, 2026), [{ year: 2027, queryable: true }]);
});

test('ungültiger Zeitraum (während der Eingabe) → laufendes Jahr', () => {
  assert.deepEqual(getBalanceYears('2027-02-24', '2027-02-15', null, 2026), [{ year: 2026, queryable: true }]);
  assert.deepEqual(getBalanceYears('', '', null, 2026), [{ year: 2026, queryable: true }]);
});

test('halb getipptes Jahr oder übernächstes Jahr → nicht abfragen (Server legte sonst Konto an)', () => {
  assert.deepEqual(getBalanceYears('0002-02-15', '0002-02-15', null, 2026), [{ year: 2, queryable: false }]);
  assert.deepEqual(getBalanceYears('2028-03-01', '2028-03-03', null, 2026), [{ year: 2028, queryable: false }]);
});

test('Vorjahr (Nacherfassung im Januar) → nicht abfragen, Server prüft', () => {
  const d = demands('2026-12-28', '2027-01-08');
  assert.deepEqual(getBalanceYears('2026-12-28', '2027-01-08', d, 2027), [
    { year: 2026, queryable: false },
    { year: 2027, queryable: true },
  ]);
});

// --- availableForNewVacation (v1.9.9): Übertrag im künftigen Jahr zählt erst ab 01.01. ---

test('Screenshot-Fall: Konto 2027 im Dezember 2026 → 18 statt 21', () => {
  assert.equal(availableForNewVacation({ remaining: 21, carryover: 3 }, 2027, 2026), 18);
});

test('laufendes Jahr → Rest inklusive Übertrag', () => {
  assert.equal(availableForNewVacation({ remaining: 21, carryover: 3 }, 2027, 2027), 21);
  assert.equal(availableForNewVacation({ remaining: 3, carryover: 0 }, 2026, 2026), 3);
});

test('negativer Übertrag mindert weiterhin', () => {
  assert.equal(availableForNewVacation({ remaining: 16, carryover: -2 }, 2027, 2026), 16);
});

test('Screenshot-Fall gesamt: 2026 fehlt, 2027 mit 18 geprüft', () => {
  const remaining = new Map<number, number | undefined>([
    [2026, availableForNewVacation({ remaining: 3, carryover: 0 }, 2026, 2026)],
    [2027, availableForNewVacation({ remaining: 21, carryover: 3 }, 2027, 2026)],
  ]);
  assert.deepEqual(
    findVacationShortfall([{ year: 2026, days: 7 }, { year: 2027, days: 11 }], remaining),
    { year: 2026, days: 7, remaining: 3 }
  );
  // 20 Tage in 2027, im Dezember beantragt: früher angenommen (21), jetzt Fehlbetrag
  assert.deepEqual(
    findVacationShortfall([{ year: 2027, days: 20 }], remaining),
    { year: 2027, days: 20, remaining: 18 }
  );
});

// --- availableForRequest (v1.9.10): offene Anträge zählen mit ---

test('Silvia 2027: 18 Anspruch, 3 Übertrag, 15 offen beantragt, im Dezember → 3', () => {
  assert.equal(availableForRequest({ remaining: 21, carryover: 3, pending: 15 }, 2027, 2026), 3);
});

test('ohne pending-Feld (älterer Server) → wie availableForNewVacation', () => {
  assert.equal(availableForRequest({ remaining: 21, carryover: 3 }, 2027, 2026), 18);
});

test('laufendes Jahr: Rest minus offen', () => {
  assert.equal(availableForRequest({ remaining: 10, carryover: 0, pending: 4 }, 2026, 2026), 6);
});

if (failed > 0) {
  console.error(`\n${failed} Test(s) fehlgeschlagen`);
  process.exit(1);
}
console.log('\nAlle Tests grün');
