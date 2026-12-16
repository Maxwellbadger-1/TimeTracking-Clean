/**
 * Urlaub über den Jahreswechsel — Vorprüfung im Antragsformular (Desktop v1.9.2).
 *
 * Der Server teilt einen Urlaubsantrag über den 31.12. seit Commit b6c2b20 in einen Antrag je
 * Jahr und prüft jeden Teil gegen das Konto seines Jahres
 * (`createAbsenceRequestSplitByYear`, server/src/services/absenceService.ts). Das Formular
 * verglich bis v1.9.1 dagegen die Gesamttage mit dem Rest des laufenden Kalenderjahres und
 * blockierte damit Anträge, die der Server angenommen hätte (z. B. 6 Tage Rest 2026,
 * 28.12.–08.01. = 4 Tage 2026 + 4 Tage 2027).
 *
 * Diese Funktionen bilden die Server-Regel nach: zerlegen am 31.12., je Jahr zählen, je Jahr
 * prüfen. Ist der Rest eines Jahres unbekannt (`undefined`), wird für dieses Jahr nichts
 * behauptet — der Server prüft ohnehin verbindlich.
 */

export interface YearSegment {
  year: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

/**
 * Zerlegt einen Zeitraum an den Jahresgrenzen. Arbeitet auf den YYYY-MM-DD-Zeichenketten
 * des Formulars (keine Date-Objekte, also keine Zeitzonenverschiebung).
 * Voraussetzung: gültige Daten, startDate <= endDate — sonst leeres Ergebnis.
 */
export function splitDateRangeByYear(startDate: string, endDate: string): YearSegment[] {
  const pattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!pattern.test(startDate) || !pattern.test(endDate) || startDate > endDate) {
    return [];
  }
  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  const segments: YearSegment[] = [];
  for (let year = startYear; year <= endYear; year++) {
    segments.push({
      year,
      startDate: year === startYear ? startDate : `${year}-01-01`,
      endDate: year === endYear ? endDate : `${year}-12-31`,
    });
  }
  return segments;
}

export interface YearDemand {
  year: number;
  days: number;
}

export interface VacationShortfall {
  year: number;
  days: number;
  remaining: number;
}

/**
 * Erstes Jahr, dessen benötigte Tage den Rest übersteigen — oder `null`.
 * Jahre mit 0 benötigten Tagen (z. B. nur Wochenende/Feiertag) werden übersprungen, wie der
 * Server solche Teile verwirft. Jahre ohne bekannten Rest werden nicht geprüft.
 */
export function findVacationShortfall(
  demands: readonly YearDemand[],
  remainingByYear: ReadonlyMap<number, number | undefined>
): VacationShortfall | null {
  for (const { year, days } of demands) {
    if (days <= 0) continue;
    const remaining = remainingByYear.get(year);
    if (remaining === undefined) continue;
    if (days > remaining) {
      return { year, days, remaining };
    }
  }
  return null;
}

/**
 * Tage, die ein neuer Urlaubsantrag in `year` nutzen darf (Desktop v1.9.9).
 *
 * Für ein künftiges Jahr zählt ein positiver Übertrag erst ab dem 01.01. Bis v1.9.8 stand im
 * Dezember 2026 beim Konto 2027 „Verfügbar: 21“ (18 Anspruch + 3 Rest 2026), während dieselben
 * 3 Tage auch noch im Konto 2026 angeboten wurden. Gleiche Regel wie der Server
 * (`availableForNewVacation`, server/src/services/absenceService.ts).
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
 * Was ein NEUER Antrag in `year` noch nutzen kann: `availableForNewVacation` abzüglich der Tage
 * in offenen Anträgen dieses Jahres (`pending`, liefert der Server seit 16.12.2026). Gleiche
 * Rechnung wie `hasEnoughVacationDays` auf dem Server. Bis dahin zählten offene Anträge nicht:
 * Bei 15 von 18 Tagen offen beantragt ging ein weiterer Antrag über 18 Tage durch.
 */
export function availableForRequest(
  balance: { remaining: number; carryover: number; pending?: number },
  year: number,
  currentYear: number
): number {
  return availableForNewVacation(balance, year, currentYear) - (Number(balance.pending) || 0);
}

export interface BalanceYear {
  year: number;
  /**
   * `true`: das Formular fragt das Konto dieses Jahres ab und zeigt/prüft den Rest.
   * `false`: keine Zahl im Formular — der Server prüft beim Absenden verbindlich.
   */
  queryable: boolean;
}

/**
 * Urlaubskonten, die das Antragsformular anzeigt (Desktop v1.9.7).
 *
 * Bis v1.9.6 zeigte das Formular immer das Konto des laufenden Jahres — auch bei einem Urlaub
 * ganz im Folgejahr. Ein Antrag für Februar 2027 stand im Dezember 2026 neben „Verfügbar: 3“
 * (Rest 2026), obwohl er vom Konto 2027 abgezogen wird.
 *
 * Maßgeblich sind die Jahre, in denen der Urlaub Arbeitstage hat (`demands`, wie der Server
 * Teile mit 0 Tagen verwirft). Ist die Vorschau noch nicht berechnet, zählen die Jahre des
 * Zeitraums; ist der Zeitraum ungültig (z. B. während der Eingabe), das laufende Jahr.
 *
 * Abgefragt werden nur das laufende und das nächste Jahr: Der Server legt ein fehlendes Konto
 * beim Abruf an (`GET /absences/vacation-balance/:year`). Ein halb getipptes Datum
 * („0002-02-15“) oder eine Langzeitplanung soll keine Konten für fremde Jahre erzeugen.
 */
export function getBalanceYears(
  startDate: string,
  endDate: string,
  demands: readonly YearDemand[] | null,
  currentYear: number
): BalanceYear[] {
  const withDays = (demands ?? []).filter((demand) => demand.days > 0).map((demand) => demand.year);
  const segmentYears = splitDateRangeByYear(startDate, endDate).map((segment) => segment.year);
  const years = withDays.length > 0 ? withDays : segmentYears.length > 0 ? segmentYears : [currentYear];
  return years.map((year) => ({
    year,
    queryable: year === currentYear || year === currentYear + 1,
  }));
}
