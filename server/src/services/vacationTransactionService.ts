/**
 * Vacation Transaction Service — Urlaubs-Journal
 *
 * Jede Bewegung auf dem Urlaubskonto ist eine Buchungszeile; der verfügbare Rest eines
 * Jahres ist die Summe seiner Buchungen. Vorbild ist `overtimeTransactionService`.
 *
 * WARUM: `vacation_balance.taken` war ein handgepflegter Zähler ohne Historie. Wurde eine
 * Gegenbuchung vergessen, entstand eine stille Differenz, die niemand sehen konnte — im
 * August 2026 waren das 16 Urlaubstage bei zwei Mitarbeitern, drei Monate lang unentdeckt.
 * Mit einem Journal ist eine fehlende Gegenbuchung keine stille Differenz mehr, sondern
 * eine fehlende Zeile.
 *
 * BUCHUNGSTYPEN
 *   entitlement        Jahresanspruch                          positiv
 *   carryover          Übertrag aus dem Vorjahr                positiv
 *   vacation_taken     genehmigter Urlaub                      negativ
 *   vacation_reverted  Storno einer Genehmigung                positiv
 *   correction         manuelle Admin-Korrektur                beide Richtungen
 *   expiry             Verfall nicht genommener Tage           negativ
 *
 * VORZEICHEN: positive `days` schreiben verfügbaren Urlaub gut, negative verbrauchen ihn.
 * Damit ist der Rest schlicht `SUM(days)` — kein zweiter Wert, der abweichen kann.
 *
 * WICHTIG — DIESER SERVICE BLEIBT SYNCHRON.
 * better-sqlite3-Transaktionen sind synchron. Nur so lässt sich eine Buchung gemeinsam mit
 * dem Statuswechsel eines Antrags in eine `db.transaction()` klammern (Phase 6). Genau diese
 * Klammer verhindert künftig einen halb ausgeführten Vorgang. Kein async/await, keine
 * dynamischen Imports in diesem Modul.
 *
 * Analyse: .planning/debug/urlaubstage-bei-ablehnung-verloren.md
 */

import { db } from '../database/connection.js';
import logger from '../utils/logger.js';
import { getCurrentYear, getTodayString } from '../utils/timezone.js';

/**
 * Erstes Zieljahr, dessen Übertrag automatisch nachgeführt wird (Jahreswechsel 2026/2027).
 *
 * DATENSCHUTZ-RIEGEL: Konten bis einschließlich 2026 werden von der Nachführung NIE
 * angefasst. Dort stehen Überträge, die bewusst so gebucht wurden — u. a. der rückwirkend
 * erzeugte Übertrag aus der Phase-7-Nachbuchung, der niedriger ist als der heutige
 * Vorjahresrest (siehe Test 8 in vacationEntitlementBooking.test.ts). Ohne diesen Riegel
 * würde eine spätere Buchung im Jahr 2025 den Übertrag 2026 still umschreiben.
 */
export const DYNAMIC_CARRYOVER_FROM_YEAR = 2027;

/**
 * Berechnet den Übertrag ins Folgejahr aus dem Vorjahresrest.
 *
 * EINZIGE Berechnungsquelle der Übertragsregel. Liegt hier (und wird aus
 * vacationBalanceService re-exportiert), damit die Nachführung in diesem Modul sie nutzen
 * kann, ohne einen Importzyklus vacationBalanceService ↔ vacationTransactionService.
 *
 * Anwenderentscheidung (bindend): Übertrag ist unbegrenzt, kein Verfall. Resturlaub geht
 * vollständig ins Folgejahr.
 *
 * @returns Der zu übertragende Betrag — nie negativ, nie gekappt
 */
export function calculateCarryover(
  previousBalance: { remaining: number } | null
): number {
  return previousBalance && previousBalance.remaining > 0
    ? previousBalance.remaining
    : 0;
}

/**
 * Übertrag ins Zieljahr — 1:1, im Plus wie im Minus (Entscheidung des Anwenders 07.12.2026:
 * „+ und − soll 1:1 mit ins neue Jahr, nichts genullt").
 *
 * Wer am 31.12. sein Konto um 2 Tage überzogen hat, startet mit Übertrag −2; die Tage werden
 * vom neuen Anspruch abgezogen statt erlassen. Gleiches Prinzip wie beim Überstundensaldo, der
 * ohnehin kumulativ weiterläuft.
 *
 * Bestandsschutz: Für Zieljahre vor DYNAMIC_CARRYOVER_FROM_YEAR (bis 2026) gilt unverändert die
 * alte Regel `calculateCarryover` (negativer Rest → 0) — bereits gebuchte Jahre werden nicht
 * neu bewertet.
 */
export function calculateCarryoverIntoYear(
  previousBalance: { remaining: number } | null,
  targetYear: number
): number {
  if (targetYear < DYNAMIC_CARRYOVER_FROM_YEAR) {
    return calculateCarryover(previousBalance);
  }
  return previousBalance ? round2(Number(previousBalance.remaining) || 0) : 0;
}

/**
 * Zulässiger Bereich für einen manuell gesetzten Übertrag (Admin-Formular, Upsert).
 * Bis 2026: 0 … Vorjahresrest (alte Regel). Ab 2027: zwischen 0 und dem Vorjahresrest — bei
 * positivem Rest 0 … Rest, bei negativem Rest Rest … 0 (ein Admin darf ein Minus ganz oder
 * teilweise erlassen, aber keines erfinden).
 * Wirft mit verständlicher Meldung, wenn `carryover` außerhalb liegt.
 */
export function assertCarryoverAllowed(
  userId: number,
  year: number,
  carryover: number
): void {
  if (!Number.isFinite(carryover)) {
    throw new Error('Carryover must be a number');
  }
  if (year < DYNAMIC_CARRYOVER_FROM_YEAR && carryover < 0) {
    throw new Error('Carryover must be 0 or greater');
  }
  if (carryover === 0) {
    return;
  }

  const previousYear = year - 1;
  const previousBalance = db.prepare(`
    SELECT remaining FROM vacation_balance WHERE userId = ? AND year = ?
  `).get(userId, previousYear) as { remaining: number } | undefined;

  if (!previousBalance) {
    throw new Error(
      `Cannot set carryover for ${year} because no vacation balance exists for ${previousYear}. ` +
      `Create ${previousYear} balance first, or set carryover to 0.`
    );
  }

  const limit = calculateCarryoverIntoYear(previousBalance, year);
  const lower = Math.min(0, limit);
  const upper = Math.max(0, limit);
  if (year < DYNAMIC_CARRYOVER_FROM_YEAR && carryover > upper + 1e-9) {
    // Bis 2026 wörtlich die bisherige Meldung.
    throw new Error(
      `Carryover cannot exceed previous year's remaining balance. ` +
      `Maximum allowed: ${upper} days (${previousYear} remaining: ${previousBalance.remaining} days)`
    );
  }
  if (carryover < lower - 1e-9 || carryover > upper + 1e-9) {
    throw new Error(
      `Carryover must be between ${lower} and ${upper} days ` +
      `(${previousYear} remaining: ${previousBalance.remaining} days)`
    );
  }
}

export type VacationTransactionType =
  | 'entitlement'
  | 'carryover'
  | 'vacation_taken'
  | 'vacation_reverted'
  | 'correction'
  | 'expiry';

export type VacationReferenceType = 'absence' | 'manual' | 'system' | null;

export interface VacationTransaction {
  id: number;
  userId: number;
  year: number;
  date: string;
  type: VacationTransactionType;
  days: number;
  description: string | null;
  referenceType: VacationReferenceType;
  referenceId: number | null;
  balanceBefore: number | null;
  balanceAfter: number | null;
  createdAt: string;
  createdBy: number | null;
}

export interface RecordVacationTransactionInput {
  userId: number;
  year: number;
  /** Datum der Buchung, YYYY-MM-DD */
  date: string;
  type: VacationTransactionType;
  /** positiv = Gutschrift, negativ = Verbrauch. Darf nicht 0 sein. */
  days: number;
  /** Pflicht — eine Buchung ohne Begründung ist im Auszug wertlos */
  description: string;
  referenceType?: VacationReferenceType;
  referenceId?: number | null;
  /** Wer die Buchung ausgelöst hat. null nur für System-Automatismen. */
  createdBy?: number | null;
}

const VALID_TYPES: readonly VacationTransactionType[] = [
  'entitlement',
  'carryover',
  'vacation_taken',
  'vacation_reverted',
  'correction',
  'expiry',
];

/** Urlaub wird in halben Tagen geführt — auf 2 Nachkommastellen runden reicht und
 *  verhindert, dass sich Gleitkomma-Reste über viele Buchungen aufsummieren. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Verfügbarer Urlaub eines Nutzerjahres = Summe aller Buchungen.
 *
 * Das ist die eigentliche Kernaussage dieses Milestones: Es gibt keinen zweiten,
 * gepflegten Wert, der davon abweichen könnte.
 */
export function getVacationBalanceFromTransactions(userId: number, year: number): number {
  const result = db.prepare(`
    SELECT COALESCE(SUM(days), 0) AS balance
    FROM vacation_transactions
    WHERE userId = ? AND year = ?
  `).get(userId, year) as { balance: number };

  return round2(result.balance);
}

/**
 * Setzt `vacation_balance.taken` auf den Wert, der sich aus dem Journal ergibt.
 *
 * KERN DES MILESTONES: `taken` wird nicht mehr fortgeschrieben (`taken = taken ± x`),
 * sondern nach jeder Buchung **absolut neu berechnet**. Ein inkrementeller Zähler driftet,
 * sobald ein einziger Aufruf fehlt — genau das passierte im Mai 2026 und blieb drei Monate
 * unbemerkt. Ein absolut berechneter Wert kann das nicht.
 *
 * HERLEITUNG: Der Journal-Saldo ist definitionsgemäß der verfügbare Rest:
 *
 *     journalSaldo = entitlement + carryover − taken
 *   ⟹ taken        = entitlement + carryover − journalSaldo
 *
 * Diese Umformung ist der Grund, warum hier **nicht** nach Buchungstypen gefiltert wird.
 * Eine naheliegende Variante wäre, nur `vacation_taken` und `vacation_reverted` zu summieren
 * — dann müsste man aber `correction`-Buchungen danach unterscheiden, ob sie auf `taken`
 * oder auf `entitlement` zielen. Beide tragen denselben Typ; die Unterscheidung ginge nur
 * über die Beschreibung und wäre damit fragil.
 *
 * Über die Invariante fällt das Problem weg: Eine Korrektur an `entitlement` verändert die
 * Spalte **und** den Journal-Saldo um denselben Betrag, `taken` bleibt korrekt unverändert.
 * Eine Korrektur an `taken` verändert nur den Saldo — und genau das ist gewollt.
 *
 * `entitlement` und `carryover` bleiben Stammdaten des Kontos und werden nicht abgeleitet.
 *
 * SYNCHRON — in `db.transaction()` einsetzbar.
 *
 * @returns der neu gesetzte Wert von `taken`
 */
export function syncTakenFromJournal(userId: number, year: number): number {
  const balance = db.prepare(`
    SELECT entitlement, carryover FROM vacation_balance WHERE userId = ? AND year = ?
  `).get(userId, year) as { entitlement: number; carryover: number } | undefined;

  // Kein Konto vorhanden → nichts zu synchronisieren. Hier bewusst keines anlegen:
  // Konten entstehen bei der Nutzeranlage oder durch einen Admin, nicht als Nebenwirkung
  // einer Buchung.
  if (!balance) {
    logger.debug({ userId, year }, 'syncTakenFromJournal: kein Konto vorhanden, übersprungen');
    return 0;
  }

  const journal = db.prepare(`
    SELECT COALESCE(SUM(days), 0) AS balance
    FROM vacation_transactions WHERE userId = ? AND year = ?
  `).get(userId, year) as { balance: number };

  const taken = round2(balance.entitlement + balance.carryover - journal.balance);

  db.prepare(`UPDATE vacation_balance SET taken = ? WHERE userId = ? AND year = ?`)
    .run(taken, userId, year);

  logger.debug({ userId, year, journalBalance: round2(journal.balance), taken },
    'taken aus Journal synchronisiert');

  return taken;
}

/**
 * Journal eines Nutzers — chronologisch.
 *
 * Sortierung `date ASC, id ASC`: Mehrere Buchungen können dasselbe Datum tragen
 * (z. B. Storno und Neuantrag am selben Tag). `id` als Sekundärschlüssel hält die
 * Reihenfolge stabil, damit der laufende Saldo im Kontoauszug nachvollziehbar bleibt.
 */
export function getVacationTransactions(
  userId: number,
  options?: { year?: number; limit?: number }
): VacationTransaction[] {
  let query = `SELECT * FROM vacation_transactions WHERE userId = ?`;
  const params: unknown[] = [userId];

  if (options?.year !== undefined) {
    query += ` AND year = ?`;
    params.push(options.year);
  }

  query += ` ORDER BY date ASC, id ASC`;

  if (options?.limit !== undefined) {
    query += ` LIMIT ?`;
    params.push(options.limit);
  }

  return db.prepare(query).all(...params) as VacationTransaction[];
}

/**
 * Alle Buchungen zu einem Abwesenheitsantrag.
 *
 * Ein genehmigter und später stornierter Antrag hat hier zwei Zeilen, die sich zu 0
 * aufheben. Der Konsistenzprüfer (Phase 7) erkennt daran, ob eine Gegenbuchung fehlt.
 */
export function getVacationTransactionsForAbsence(absenceId: number): VacationTransaction[] {
  return db.prepare(`
    SELECT * FROM vacation_transactions
    WHERE referenceType = 'absence' AND referenceId = ?
    ORDER BY date ASC, id ASC
  `).all(absenceId) as VacationTransaction[];
}

/** Antragsdaten, die eine Journalzeile mit `referenceType = 'absence'` begleiten. */
export interface VacationJournalAbsence {
  id: number;
  type: string;
  startDate: string;
  endDate: string;
  status: string;
  days: number;
}

/** Journalzeile inklusive verknüpftem Abwesenheitsantrag (falls vorhanden). */
export interface VacationJournalEntry extends VacationTransaction {
  absence: VacationJournalAbsence | null;
}

/** Rohzeile der Journal-Abfrage vor der Zuordnung zu `VacationJournalEntry`. */
interface VacationJournalRow extends VacationTransaction {
  absenceId: number | null;
  absenceType: string | null;
  absenceStartDate: string | null;
  absenceEndDate: string | null;
  absenceStatus: string | null;
  absenceDays: number | null;
}

/**
 * Journal eines Nutzers inklusive des Abwesenheitsantrags, der eine Buchung ausgelöst hat.
 *
 * `LEFT JOIN`, nicht `JOIN`: Eine Buchung mit `referenceType = 'absence'`, deren Antrag
 * zwischenzeitlich gelöscht wurde, bleibt sichtbar — nur `absence` wird dann `null` statt
 * den Kontoauszug abzubrechen.
 *
 * Sortierung `createdAt DESC, id DESC` — neueste Buchung oben, und zwar nach dem
 * **Buchungs**zeitpunkt, nicht nach dem fachlichen Datum. Das ist keine Geschmacksfrage:
 * `balanceAfter` wird beim Schreiben in Erzeugungsreihenfolge fortgeschrieben. Sortiert man
 * die Anzeige nach `date`, zerreißt die Saldo-Kette, sobald eine Buchung mit früherem
 * fachlichem Datum später erfasst wird (rückdatierte Korrektur nach einem künftigen Urlaub)
 * — die Spalte springt dann zurück und die letzte Zeile widerspricht dem Kontostand.
 * Mit `createdAt` stimmt der gespeicherte Saldo zeilenweise und die oberste Zeile trägt
 * den aktuellen Stand. `id` als Sekundärschlüssel hält Buchungen derselben Sekunde stabil.
 *
 * `getVacationTransactions` sortiert weiterhin aufsteigend nach `date` — dort hängt der
 * Konsistenzprüfer aus Phase 7 dran, der die fachliche Chronologie braucht.
 */
export function getVacationJournalEntries(
  userId: number,
  options?: { year?: number; limit?: number }
): VacationJournalEntry[] {
  let query = `
    SELECT
      vt.*,
      ar.id AS absenceId,
      ar.type AS absenceType,
      ar.startDate AS absenceStartDate,
      ar.endDate AS absenceEndDate,
      ar.status AS absenceStatus,
      ar.days AS absenceDays
    FROM vacation_transactions vt
    LEFT JOIN absence_requests ar
      ON vt.referenceType = 'absence' AND vt.referenceId = ar.id
    WHERE vt.userId = ?
  `;
  const params: unknown[] = [userId];

  if (options?.year !== undefined) {
    query += ` AND vt.year = ?`;
    params.push(options.year);
  }

  query += ` ORDER BY vt.createdAt DESC, vt.id DESC`;

  if (options?.limit !== undefined) {
    query += ` LIMIT ?`;
    params.push(options.limit);
  }

  const rows = db.prepare(query).all(...params) as VacationJournalRow[];

  return rows.map((row) => {
    const {
      absenceId, absenceType, absenceStartDate, absenceEndDate, absenceStatus, absenceDays,
      ...transaction
    } = row;

    return {
      ...transaction,
      absence: absenceId === null ? null : {
        id: absenceId,
        type: absenceType as string,
        startDate: absenceStartDate as string,
        endDate: absenceEndDate as string,
        status: absenceStatus as string,
        days: absenceDays as number,
      },
    };
  });
}

/** Kontoauszug eines Nutzerjahres: Stammdaten aus `vacation_balance` plus Journalzeilen. */
export interface VacationAccountStatement {
  userId: number;
  year: number;
  entitlement: number;
  carryover: number;
  taken: number;
  available: number;
  journalBalance: number;
  transactions: VacationJournalEntry[];
}

/**
 * Kontoauszug: Stammdaten + laufender Saldo + Journal.
 *
 * `available` wird bewusst aus `vacation_balance` (entitlement + carryover − taken)
 * berechnet, nicht aus dem Journal — beide sind per Invariante identisch
 * (`syncTakenFromJournal`), `available` ist damit per Konstruktion der Wert, den auch die
 * Urlaubsliste zeigt. `journalBalance` wird zusätzlich ausgewiesen, damit ein Abweichen
 * dieser Invariante im Auszug selbst sichtbar würde.
 */
export function getVacationAccountStatement(
  userId: number,
  year: number,
  options?: { limit?: number }
): VacationAccountStatement {
  const balance = db.prepare(`
    SELECT entitlement, carryover, taken FROM vacation_balance WHERE userId = ? AND year = ?
  `).get(userId, year) as { entitlement: number; carryover: number; taken: number } | undefined;

  const entitlement = balance?.entitlement ?? 0;
  const carryover = balance?.carryover ?? 0;
  const taken = balance?.taken ?? 0;
  const available = round2(entitlement + carryover - taken);

  return {
    userId,
    year,
    entitlement,
    carryover,
    taken,
    available,
    journalBalance: getVacationBalanceFromTransactions(userId, year),
    transactions: getVacationJournalEntries(userId, { year, limit: options?.limit }),
  };
}

/**
 * Eine Buchung schreiben. SYNCHRON — in `db.transaction()` verwendbar.
 *
 * `balanceBefore`/`balanceAfter` werden mitgeschrieben, damit jede Zeile ihren eigenen
 * Nachweis trägt: Der Kontoauszug kann ohne Nachrechnen angezeigt werden, und eine
 * gebrochene Kette fällt sofort auf.
 *
 * @returns id der neuen Buchung
 */
export function recordVacationTransaction(input: RecordVacationTransactionInput): number {
  const {
    userId,
    year,
    date,
    type,
    days,
    description,
    referenceType = null,
    referenceId = null,
    createdBy = null,
  } = input;

  // Prüfungen vorab — eine unbrauchbare Buchung soll gar nicht erst entstehen.
  if (!Number.isFinite(days) || days === 0) {
    throw new Error(
      `Ungültige Buchung: days muss eine Zahl ungleich 0 sein (erhalten: ${days})`
    );
  }

  if (!description || description.trim() === '') {
    throw new Error(
      'Ungültige Buchung: description ist Pflicht — eine Buchung ohne Begründung ist im ' +
      'Kontoauszug wertlos'
    );
  }

  if (!VALID_TYPES.includes(type)) {
    throw new Error(
      `Ungültige Buchung: unbekannter Typ "${type}". Erlaubt: ${VALID_TYPES.join(', ')}`
    );
  }

  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new Error(`Ungültige Buchung: year muss zwischen 2000 und 2100 liegen (erhalten: ${year})`);
  }

  const balanceBefore = getVacationBalanceFromTransactions(userId, year);
  const balanceAfter = round2(balanceBefore + days);

  const result = db.prepare(`
    INSERT INTO vacation_transactions
      (userId, year, date, type, days, description,
       referenceType, referenceId, balanceBefore, balanceAfter, createdBy)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    year,
    date,
    type,
    round2(days),
    description.trim(),
    referenceType,
    referenceId,
    balanceBefore,
    balanceAfter,
    createdBy
  );

  logger.info(
    { userId, year, type, days, balanceBefore, balanceAfter, referenceType, referenceId },
    `✅ Urlaubsbuchung: ${type} ${days > 0 ? '+' : ''}${days} Tage`
  );

  // Der Cache zieht sofort nach. Damit ist es unmöglich, dass eine Buchung existiert,
  // ohne dass sich `taken` entsprechend ändert — die Fehlerklasse, die diesen Milestone
  // ausgelöst hat, kann per Konstruktion nicht mehr auftreten.
  //
  // Beides ist synchron und läuft damit in derselben Transaktion wie der auslösende
  // Vorgang: Entweder wird gebucht UND synchronisiert, oder keines von beidem.
  syncTakenFromJournal(userId, year);

  // Ändert sich der Rest dieses Jahres, zieht der Übertrag ins Folgejahr nach — sofern das
  // Folgejahreskonto schon existiert. Rekursiv: die Anpassungsbuchung im Folgejahr läuft
  // wieder durch diese Funktion und führt ihrerseits das übernächste Jahr nach.
  syncCarryoverIntoFollowingYear(userId, year);

  return result.lastInsertRowid as number;
}

/**
 * Führt den Übertrag im Folgejahr (`sourceYear + 1`) auf den aktuellen Rest von
 * `sourceYear` nach.
 *
 * WARUM: Bis Dezember 2026 wurde der Übertrag einmal festgeschrieben — beim Jahreswechsel
 * um 00:05 oder sogar schon im Dezember, sobald jemand Urlaub fürs neue Jahr beantragte
 * (Auto-Anlage des Folgejahreskontos). Wurde danach im alten Jahr noch ein Urlaub
 * genehmigt, storniert oder durch Krankmeldung zurückgebucht, blieb der Übertrag falsch:
 * Mitarbeiter bekamen Tage geschenkt oder verloren sie, ohne dass es auffiel.
 *
 * Jetzt gilt die Invariante „Übertrag(Y+1) = Rest(Y)" laufend — 1:1, auch im Minus
 * (calculateCarryoverIntoYear). Jede
 * Abweichung wird als nachvollziehbare `carryover`-Buchung mit Begründung ins Journal
 * geschrieben — kein stilles Umschreiben.
 *
 * GRENZEN (bewusst):
 * - Zieljahr < DYNAMIC_CARRYOVER_FROM_YEAR → nie (Bestandsdaten bis 2026 bleiben unberührt).
 * - Zieljahr < laufendes Jahr → nie (abgeschlossene Jahre werden nicht mehr bewegt).
 * - Kein Folgejahreskonto → nichts zu tun (es entsteht später mit dem richtigen Wert).
 * - Kein Konto für `sourceYear` → nichts zu tun (keine Grundlage, nichts wird auf 0 gesetzt).
 *
 * SYNCHRON — läuft in der Transaktion des auslösenden Vorgangs.
 *
 * @returns true, wenn eine Anpassung gebucht wurde
 */
export function syncCarryoverIntoFollowingYear(
  userId: number,
  sourceYear: number,
  createdBy: number | null = null
): boolean {
  const targetYear = sourceYear + 1;

  if (targetYear < DYNAMIC_CARRYOVER_FROM_YEAR || targetYear < getCurrentYear()) {
    return false;
  }

  const target = db.prepare(`
    SELECT carryover FROM vacation_balance WHERE userId = ? AND year = ?
  `).get(userId, targetYear) as { carryover: number } | undefined;

  if (!target) {
    return false;
  }

  const source = db.prepare(`
    SELECT remaining FROM vacation_balance WHERE userId = ? AND year = ?
  `).get(userId, sourceYear) as { remaining: number } | undefined;

  if (!source) {
    return false;
  }

  // 1:1 inklusive Minus (calculateCarryoverIntoYear; targetYear ≥ 2027 ist hier garantiert).
  const sollUebertrag = calculateCarryoverIntoYear({ remaining: Number(source.remaining) || 0 }, targetYear);
  const istUebertrag = round2(Number(target.carryover) || 0);
  const diff = round2(sollUebertrag - istUebertrag);

  if (diff === 0) {
    return false;
  }

  // Buchungsdatum: heute, aber nie vor dem 01.01. des Zieljahres — sonst stünde die
  // Anpassung im Kontoauszug vor dem Jahresanspruch.
  const today = getTodayString();
  const yearStart = `${targetYear}-01-01`;
  const bookingDate = today > yearStart ? today : yearStart;

  const apply = db.transaction(() => {
    // Erst die Spalte, dann die Buchung: syncTakenFromJournal rechnet
    // taken = entitlement + carryover − Journal-Saldo. Beide ändern sich um `diff`,
    // `taken` bleibt dadurch korrekt unverändert.
    db.prepare(`
      UPDATE vacation_balance SET carryover = ? WHERE userId = ? AND year = ?
    `).run(sollUebertrag, userId, targetYear);

    recordVacationTransaction({
      userId,
      year: targetYear,
      date: bookingDate,
      type: 'carryover',
      days: diff,
      description: istUebertrag === 0
        ? `Übertrag aus ${sourceYear}`
        : `Übertrag aus ${sourceYear} angepasst: ${istUebertrag} → ${sollUebertrag} Tage ` +
          `(Resturlaub ${sourceYear} hat sich geändert)`,
      referenceType: 'system',
      createdBy,
    });
  });

  apply();

  logger.info(
    { userId, sourceYear, targetYear, istUebertrag, sollUebertrag, diff },
    '🔁 Urlaubsübertrag ins Folgejahr nachgeführt'
  );

  return true;
}
