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
