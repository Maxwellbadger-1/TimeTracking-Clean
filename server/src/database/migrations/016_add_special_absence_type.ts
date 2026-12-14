/**
 * Migration 016 — Abwesenheitsart 'special' (Sonderurlaub) in absence_requests zulassen.
 *
 * ANFORDERUNG (14.12.2026): Administratoren vergeben Sonderurlaub. Er ist bezahlt, wird wie
 * Urlaub mit dem Tagessoll der gültigen Periode gutgeschrieben und mindert den Urlaubsanspruch
 * nicht. Die Überstundenrechnung kennt 'special' seit Langem (unifiedOvertimeService,
 * overtimeService.recordSpecialCredit, Rebuild: 'special_credit'); erreichbar war die Art nie,
 * weil der CHECK-Constraint von absence_requests sie abweist.
 *
 * WARUM EIN TABELLEN-NEUBAU: SQLite kennt kein ALTER TABLE ... DROP/ADD CONSTRAINT. Muster wie
 * Migration 012 (overtime_transactions), hier mit vier zusätzlichen Sicherungen, weil
 * absence_requests Produktionsdaten ohne Ableitung trägt (sie lassen sich nicht neu berechnen):
 *
 *  1. KEINE ABGESCHRIEBENE TABELLENDEFINITION. Die CREATE-Anweisung wird aus sqlite_master
 *     gelesen; ausgetauscht wird ausschließlich die CHECK-Liste der Spalte `type`, die genau
 *     einmal in exakt erwarteter Form vorkommen muss. Weicht die Tabelle ab, bricht die
 *     Migration ab, statt eine Spalte, einen Standardwert oder einen Fremdschlüssel zu verlieren.
 *  2. JEDE ZEILE, JEDE SPALTE WIRD VERGLICHEN, bevor die alte Tabelle verworfen wird
 *     (EXCEPT in beide Richtungen + Zeilenzahl), nicht nur die Zeilenzahl.
 *  3. INDIZES WORTGLEICH: alle Indizes der Tabelle werden vorher samt SQL gesichert und
 *     danach identisch neu angelegt (Produktion trägt 10, teils aus indexes.ts).
 *  4. AUTOINCREMENT-ZÄHLER BLEIBT: DROP TABLE löscht den sqlite_sequence-Eintrag; der Neubau
 *     setzt ihn sonst auf MAX(id). Wurden früher Anträge mit höheren IDs gelöscht, bekämen neue
 *     Anträge deren alte IDs — und Journal-, Urlaubs-, Benachrichtigungs- und Audit-Zeilen, die
 *     über referenceId/entityId auf die alte ID zeigen, hingen plötzlich am falschen Antrag.
 *     Der alte Zählerstand wird deshalb gesichert und wiederhergestellt.
 *
 * Trigger oder Views auf absence_requests gibt es nicht (geprüft auf einer Kopie der
 * Produktionssicherung vom 14.12.2026). Existiert doch einer, bricht die Migration ab —
 * er würde beim DROP TABLE still verschwinden.
 *
 * ATOMAR: Der migrationRunner führt up() in einer Transaktion aus (migrationRunner.ts,
 * applyMigration). Jeder Wurf rollt alles zurück; die alte Tabelle bleibt unverändert und die
 * Migration gilt als nicht angewendet.
 *
 * IDEMPOTENT: Enthält der CHECK bereits 'special' (frische Datenbank aus schema.ts), tut die
 * Migration nichts.
 */

import Database from 'better-sqlite3';
import logger from '../../utils/logger.js';

const TABLE = 'absence_requests';
const TEMP_TABLE = 'absence_requests_new';
const OLD_CHECK = "CHECK(type IN ('vacation', 'sick', 'unpaid', 'overtime_comp'))";
const NEW_CHECK = "CHECK(type IN ('vacation', 'sick', 'unpaid', 'overtime_comp', 'special'))";

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

export default {
  up(db: Database.Database): void {
    logger.info('🚀 Migration 016: Abwesenheitsart special (Sonderurlaub) zulassen...');

    const table = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(TABLE) as { sql: string } | undefined;
    if (!table) {
      throw new Error(`Migration 016: Tabelle ${TABLE} existiert nicht`);
    }

    if (table.sql.includes("'special'")) {
      logger.info('Migration 016: CHECK enthält special bereits — nichts zu tun');
      return;
    }

    if (countOccurrences(table.sql, OLD_CHECK) !== 1) {
      throw new Error(
        `Migration 016: erwarteter CHECK nicht genau einmal gefunden — Tabellendefinition weicht ab, ` +
          `Abbruch ohne Änderung. Gefunden: ${table.sql}`
      );
    }

    const createPattern = new RegExp(`^CREATE TABLE\\s+("?)${TABLE}\\1\\s*\\(`);
    if (!createPattern.test(table.sql)) {
      throw new Error(`Migration 016: unerwarteter Anfang der Tabellendefinition: ${table.sql.slice(0, 80)}`);
    }

    const dependents = db
      .prepare(`SELECT type, name FROM sqlite_master WHERE tbl_name = ? AND type IN ('trigger', 'view')`)
      .all(TABLE) as Array<{ type: string; name: string }>;
    if (dependents.length > 0) {
      throw new Error(`Migration 016: unerwartete Trigger/Views auf ${TABLE}: ${JSON.stringify(dependents)}`);
    }

    const leftover = db
      .prepare(`SELECT name FROM sqlite_master WHERE name = ?`)
      .get(TEMP_TABLE);
    if (leftover) {
      throw new Error(`Migration 016: ${TEMP_TABLE} existiert bereits — Abbruch ohne Änderung`);
    }

    // Sicherung: Indizes (samt SQL), Spaltenliste, Zeilenzahl, AUTOINCREMENT-Zähler.
    const indexes = db
      .prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name`)
      .all(TABLE) as Array<{ name: string; sql: string }>;
    const columns = (db.prepare(`PRAGMA table_info(${TABLE})`).all() as Array<{ name: string }>).map(
      (c) => c.name
    );
    const columnList = columns.join(', ');
    const countBefore = (db.prepare(`SELECT COUNT(*) AS c FROM ${TABLE}`).get() as { c: number }).c;
    const sequenceBefore = db
      .prepare(`SELECT seq FROM sqlite_sequence WHERE name = ?`)
      .get(TABLE) as { seq: number } | undefined;

    logger.info(
      { rows: countBefore, indexes: indexes.map((i) => i.name), columns, sequence: sequenceBefore?.seq ?? null },
      'Migration 016: Bestand vor dem Neubau'
    );

    // Neue Tabelle: identische Definition, nur der CHECK der Spalte `type` ist erweitert.
    const newSql = table.sql
      .replace(OLD_CHECK, NEW_CHECK)
      .replace(createPattern, `CREATE TABLE ${TEMP_TABLE} (`);
    db.prepare(newSql).run();

    db.prepare(`INSERT INTO ${TEMP_TABLE} (${columnList}) SELECT ${columnList} FROM ${TABLE}`).run();

    // Vollständiger Vergleich, bevor irgendetwas verworfen wird.
    const countAfter = (db.prepare(`SELECT COUNT(*) AS c FROM ${TEMP_TABLE}`).get() as { c: number }).c;
    const missing = (db
      .prepare(`SELECT COUNT(*) AS c FROM (SELECT ${columnList} FROM ${TABLE} EXCEPT SELECT ${columnList} FROM ${TEMP_TABLE})`)
      .get() as { c: number }).c;
    const extra = (db
      .prepare(`SELECT COUNT(*) AS c FROM (SELECT ${columnList} FROM ${TEMP_TABLE} EXCEPT SELECT ${columnList} FROM ${TABLE})`)
      .get() as { c: number }).c;
    if (countBefore !== countAfter || missing !== 0 || extra !== 0) {
      throw new Error(
        `Migration 016: Datenkopie nicht identisch — Quelle ${countBefore}, Ziel ${countAfter}, ` +
          `fehlend ${missing}, abweichend ${extra}. Abbruch, nichts verändert.`
      );
    }

    db.prepare(`DROP TABLE ${TABLE}`).run();
    db.prepare(`ALTER TABLE ${TEMP_TABLE} RENAME TO ${TABLE}`).run();

    for (const index of indexes) {
      db.prepare(index.sql).run();
    }

    // AUTOINCREMENT-Zähler: nie unter den alten Stand fallen lassen.
    if (sequenceBefore) {
      const current = db
        .prepare(`SELECT seq FROM sqlite_sequence WHERE name = ?`)
        .get(TABLE) as { seq: number } | undefined;
      if (current) {
        db.prepare(`UPDATE sqlite_sequence SET seq = ? WHERE name = ?`).run(
          Math.max(current.seq, sequenceBefore.seq),
          TABLE
        );
      } else {
        db.prepare(`INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)`).run(TABLE, sequenceBefore.seq);
      }
    }

    // Nachkontrolle: CHECK, Indizes, Zähler, Fremdschlüssel.
    const finalSql = (db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(TABLE) as { sql: string }).sql;
    if (!finalSql.includes(NEW_CHECK)) {
      throw new Error('Migration 016: neuer CHECK fehlt nach dem Neubau');
    }
    const indexesAfter = (db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name`)
      .all(TABLE) as Array<{ name: string }>).map((i) => i.name);
    if (JSON.stringify(indexesAfter) !== JSON.stringify(indexes.map((i) => i.name))) {
      throw new Error(`Migration 016: Indizes weichen ab — vorher ${JSON.stringify(indexes.map((i) => i.name))}, nachher ${JSON.stringify(indexesAfter)}`);
    }
    const sequenceAfter = db
      .prepare(`SELECT seq FROM sqlite_sequence WHERE name = ?`)
      .get(TABLE) as { seq: number } | undefined;
    if (sequenceBefore && (!sequenceAfter || sequenceAfter.seq < sequenceBefore.seq)) {
      throw new Error('Migration 016: AUTOINCREMENT-Zähler ist gesunken');
    }
    const fkIssues = db.prepare(`PRAGMA foreign_key_check(${TABLE})`).all();
    if (fkIssues.length > 0) {
      throw new Error(`Migration 016: Fremdschlüsselverstöße nach dem Neubau: ${JSON.stringify(fkIssues)}`);
    }

    logger.info(
      { rows: countAfter, indexes: indexesAfter.length, sequence: sequenceAfter?.seq ?? null },
      '✅ Migration 016: special zugelassen — alle Zeilen identisch, Indizes und Zähler erhalten'
    );
  },
};
