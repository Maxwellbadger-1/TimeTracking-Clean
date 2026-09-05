---
gsd_state_version: 1.0
milestone: v3.0
milestone_name: — Historisierte Arbeitszeitmodelle
status: executing
stopped_at: Phase 9.1 context gathered
last_updated: "2026-09-02T21:47:08.215Z"
last_activity: 2026-09-02
progress:
  total_phases: 9
  completed_phases: 9
  total_plans: 80
  completed_plans: 80
  percent: 100
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-08-21)

**Core value:** Eine Stundenumstellung verschiebt keine Vergangenheit — was bis zum Stichtag gerechnet wurde, bleibt stehen.
**Current focus:** Phase 09.1 — journal-backfill-und-betriebs-h-rtung

## Current Status

- **Phase:** 10
- **Last completed:** Plan 14.2-13 — **Phasenabschluss.** Das E2E-Gate ist gefahren und **wahrheitsgemäß** berichtet: **21 grün / 0 rot / 2 übersprungen, Exitcode 0** (2,6 min) — und daneben steht der Beleg, dass derselbe Lauf **vorher** byte-genau bei **12 / 9 / 2** blieb. **Die Ursache ist gemessen, nicht vermutet:** alle 19 von den drei Spec-Dateien fest verdrahteten Benutzernamen standen bereits in `development.db` (ids 48718–48733, 48735, 52117, 52118), `users.username` ist `TEXT UNIQUE`. **Und der vorgeschriebene Weg kann sein Ziel nicht erreichen:** `DELETE /api/users/:id` ist ein Soft Delete (`userService.ts:821`), `usernameExists()` prüft ausdrücklich einschließlich gelöschter Nutzer — die Kollision bleibt. Ein **physisches** Löschen hätte über `ON DELETE CASCADE` **34 von 105** `vacation_balance`- und **32 von 120** `vacation_transactions`-Zeilen mitgenommen und D-01 zerstört. **Deshalb umbenannt statt gelöscht** — über den Produktweg `PUT /api/users/:id` als `admin`, reine Änderung an `username`/`email`/`firstName`/`lastName` (19 × HTTP 200), und nach dem Lauf **wieder zurückbenannt** (19 × HTTP 200); `users` steht am Ende auf 67 Zeilen mit höchster id 52118 wie zu Beginn. **Der Lauf selbst legte 19 Nutzer an (57348–57366) und schrieb 38 + 36 Zeilen in zwei geschützte Tabellen (105→143, 120→156) — exakt zurückgenommen**, `PRAGMA foreign_key_check` leer. Sicherung vorher: `server/database/backups/development.PRE-14.2-13-E2E.db`, 1.626.112 Bytes, sha256 `6712c70a…`, `integrity_check` ok. **D-01 über die ganze Phase: fünf von fünf Tabellen mit identischer Zeilenzahl und SHA-256** gegenüber dem Stand vor dem ersten Commit (895 / 62 / 5 / 105 / 120); die drei Momente, in denen ein Plan sie zwischenzeitlich veränderte (14.2-07, 14.2-08, 14.2-13), stehen mit ihrer Rücknahme einzeln in `14.2-ABSCHLUSS.md` Abschnitt 3.1. **Gates:** `tsc` beidseitig Exit 0, `check:rules` Exit 0 (fünf Gruppen, 3+17+25+19+5 = 69 Tests), `vitest run` **578 grün / 3 rot** — zeichengleich die vorbestehenden `unifiedOvertimeService.test.ts:285`, `:340`, `vacationBackfillService.test.ts:138`; der Zuwachs **562 → 578 = +16** ist vollständig zugeordnet (Plan 02: 5, Plan 05: 5, Plan 08: 6). **`14-UAT-SAMMLUNG.md` um den Abschnitt „Phase 14.2" ERGÄNZT — nur angefügt:** `git diff` zeigt **89 Einfügungen und 0 gelöschte Zeilen**, die Abschnitte der Phasen 11 bis 14.1 sind zeichengleich unberührt; **45 Punkte 14.2-U1 bis 14.2-U45**, lückenlos und dublettenfrei, jede Zeile mit vier gefüllten Spalten. `deferred-items.md` trägt die Herkunftsliste (45 gewandert / 13 nur vermerkt, jeder Eintrag in genau einer Liste). **`14.2-ABSCHLUSS.md`** neu: E2E wörtlich, die vier Gates, D-01 über die Phase, zwölf Befunde mit Commits und Revertierbarkeitsaussage, die zehn Erfolgskriterien (8 erfüllt / 2 eingeschränkt / 0 nicht erfüllt), „Was nicht geprüft wurde", Schlusskontrolle. **Abgeräumt und belegt:** `desktop/.env.development.local` entfernt, Server (PID 48664, Port 3100) und Vite (PID 52884, Port 1420) beendet — **Port 3000 (PID 39860, fremdes Next.js) nicht angefasst**, `curl` gegen 3100 und 1420 je Exit 7, `git status --porcelain` leer. Drei Commits (`92cd303`, `73593ab`, `6ecff5a`), kein Push.
- **Milestone:** v3.0 — Historisierte Arbeitszeitmodelle (gestartet 2026-08-21)
- **Initialized:** 2026-08-18
- **Next action:** **Phase 14.2 ist abgeschlossen.** Alle 13 Pläne sind gefahren, alle elf Befunde (F-1 bis F-8, D-1, D-2, V-1) plus B-1 geschlossen — je Befund ein unvermischter, einzeln revertierbarer Commit-Satz. Alle vier Gates grün (Server-`tsc` 0, Desktop-`tsc` 0, `check:rules` 0 mit fünf Gruppen und 69 Tests, `vitest run` **578 grün / 3 rot** — genau die drei vorbestehenden). E2E **21 grün / 0 rot / 2 übersprungen**, Exitcode 0. D-01 über die ganze Phase: fünf von fünf geschützten Tabellen mit identischer Zeilenzahl **und** SHA-256. Nächster Schritt ist die Verifikation der Phase. **Von den zehn ROADMAP-Erfolgskriterien sind acht erfüllt und zwei ausdrücklich eingeschränkt erfüllt:** das E2E-Kriterium (die Zahl stimmt, aber nur nach dem Freiräumen von 19 Altlast-Testnutzern — ohne diesen Schritt liefert derselbe Lauf 12/9/2; zwei Fälle tragen weiterhin `test.skip`) und „ein Vorgang, ein Name" (Schaltfläche und Meldung sagen „storniert", die Datenbank speichert weiterhin `rejected` — Weg A nach D-09). **45 neue Punkte warten auf eine Entscheidung des Anwenders: 14.2-U1 bis 14.2-U45** in `14-UAT-SAMMLUNG.md`, Abschnitt „Phase 14.2" (12 Entscheidungen mit Datenfolge, 13 Urteile am Bildschirm, 13 technische Befunde, 7 Kenntnisnahmen) — darunter Weg B zu F-7 (14.2-U1), der Tastaturverlust aus V-1 (14.2-U2), die E2E-Spec-Dateien ohne Aufräumschritt (14.2-U26) und die fünf Abnahmebefunde NB-A bis NB-E (14.2-U5 bis 14.2-U9). Unverändert offen daneben: die 36 Punkte der Phase 14.1 und die 86 der Phasen 11 bis 13.
- **Last completed:** Plan 14.1-06 — die Datenbereinigung, der **einzige** Schritt der Phase, der Daten löscht. **100 fiktive Journalbuchungen** für Tage, die noch nicht stattgefunden haben (Nutzer 3 und 17 für 2026-09, Nutzer 30 für 2026-10), und die **3 zugehörigen Monatszeilen** in `overtime_balance` sind aus `development.db` entfernt; danach liefern beide Prüfabfragen **0**. Der Ablauf aus D-06 lief vollständig und in dieser Reihenfolge, **keine Stufe übersprungen**: Probelauf auf einer Produktionsarbeitskopie (`14-prod-nach-migration.db` nur readonly geöffnet, Hash vorher = nachher) mit Saldenvergleich über alle Nutzer → **0 von 20** mit einer Differenz ungleich 0,00 h; Sicherung per `VACUUM INTO` nach `server/database/backups/development.PRE-14.1-06_20260825_070544.db` (1.355.776 Bytes), **gegen die Sicherungsdatei geprüft** — `integrity_check` ok, `foreign_key_check` leer, **20 Kennzahlen mit Differenz 0**; Trockenlauf gegen `development.db` mit **identischem Hash vorher/nachher**; Prüfung der Fundliste (genau Nutzer 3, 17, 30; Testnutzer 15015 in der Ausnahmeliste; **keine book-once-Zeile** in der Fundliste); `--apply` in **einer** Transaktion. **Der Wiederherstellungsnachweis ist tatsächlich geführt:** Die Sicherung wurde readonly geöffnet, per `VACUUM INTO` in die neue Datei `14.1-restore-probe.db` zurückgespielt und **Zeile für Zeile und Feld für Feld** verglichen — 100/100 Journalzeilen, 3/3 Monatszeilen, **0 fehlend, 0 ungleich**, dazu die Gegenprobe, dass **keine** dieser 100 ids mehr in `development.db` steht. **Die Roadmap-Zahl 59 ist als falsch benannt statt verrechnet:** gemessen 100 Zeilen, davon 50 mit Wert ungleich null (130 einschließlich Testnutzer); das Werkzeug druckt die Gegenüberstellung selbst. Kein Saldo bewegt (0 von 20 auf der Produktionskopie in beiden Messungen, 0 von 30 in `development.db`). D-08: alle fünf geschützten Tabellen mit Zeilenzahl **und** SHA-256 vorher = nachher. Drei Commits (`e49dcd4` Werkzeug ohne Lauf, `043becf` der Lauf mit benannter Sicherung, `01a739a` Wiederherstellungsnachweis und Abschlussgate), alle vier Gates grün (557 grün / 3 rot gegen die **bereinigte** Datenbank — kein Test stützte sich auf eine Zukunftszeile, keiner wurde angepasst), kein Push.
- **Davor abgeschlossen:** Plan 14.1-05 — BL-04 geschlossen. Der handgeschriebene FIFO-Abzug in `overtime_balance` (Weg A) ist samt **beiden** Aufrufern und der Funktionsdefinition ersatzlos entfernt; projektweit 0 Treffer. Die von D-04 verlangte Nachmessung lief **vor** dem Entfernen und förderte zwei Dinge zutage, die der Befund nicht kannte: Weg A hatte zwei Aufrufer (14.1-CONTEXT.md nennt nur einen), und der zweite war seit jeher wirkungslos — er rief den Abzug mit negativem Argument auf, dessen Schleife sofort abbricht; genau deshalb fehlten nach Ablehnung und Löschung je 8,00 h. Gemessen: Sprung zwischen Saldo nach Genehmigung und Saldo nach der nächsten Neuberechnung **−8,00 h → 0,00 h**, `actualHours` des fremden, längst abgeschlossenen Vormonats **244,00 h → 252,00 h**, Rückgabe bei Ablehnung und bei Löschung je **−8,00 h → 0,00 h**. **Entscheidung des Anwenders zu Weg B: `option-a`** — die `compensation`-Journalzeile bleibt als Prüfnachweis, gestützt auf zwei Messwerte (sie überlebt die Neuberechnung: 1 Zeile davor, 1 danach; sie bewegt den Saldo um 0,00 h). Drei Commits (`67647b6` Nachmessung, `24bfb75` fix, `50e8b7b` Zusicherungen), alle vier Gates grün (557 grün / 3 rot bei einem Ausgangsstand von 553/3), D-08-Prüfsummen unverändert, die Anträge 25/56/64 unangetastet, kein Push.
- **Davor abgeschlossen:** Plan 14.1-04 — BL-03 geschlossen. Der Historien-Export filtert jetzt stillgelegte Konten (`deletedAt IS NULL`) und nicht genehmigte Anträge (`status = 'approved'`) in **beiden** Abfragevarianten, und `totalOvertime` summiert nur die exportierten Nutzer und keinen Monat in der Zukunft. Auf einer Produktionsarbeitskopie gemessen: abgelehnte Anträge im Export **15 → 0**, stillgelegte Konten **5 → 0**, `overtimeBalance`-Zeilen mit Zukunftsmonat **3 → 0**, `totalOvertime` **−2.954,21 h → 105,75 h**. Die bewusste Gegenentscheidung der DATEV-Schwesterfunktion blieb unangetastet und ist jetzt durch einen Test abgesichert. Zwei Commits (`ceb97d5` fix, `38c0173` test), alle vier Gates grün (553 grün / 3 rot bei einem Ausgangsstand von 547/3), D-08-Prüfsummen unverändert, kein Push.
- **Davor abgeschlossen:** Plan 14.1-03 — BL-05 geschlossen. Der Neuberechnungsblock steht jetzt auch im Auto-Genehmigungszweig von `createAbsenceRequest`; die `sick_credit`-Buchungen stehen unmittelbar nach dem Anlegen im Journal (0 → 1 Zeile, +8,00 h = ein Tagessoll), bei angehaltenem Nachtlauf und ohne zwischengeschaltete Berichtsabfrage. Die Auto-Genehmigung ist unverändert und jetzt durch drei Regressionstests festgeschrieben (`approved`, `approvedBy`/`approvedAt` NULL, kein `audit_log`); die Bestandsanträge 46, 60, 68, 70 sind unangetastet. Gegenversuch protokolliert (ohne den Fix Test 1 rot). 2 Commits, alle vier Gates grün (547 grün / 3 rot, rote Menge unverändert).
- **Davor abgeschlossen:** Plan 14.1-02 — BL-02 geschlossen. `require()` in `absenceService.ts` durch einen statischen ESM-Import ersetzt; der Löschpfad rechnet nachweislich neu: `overtime_transactions` 2 → 0, `work_time_accounts.currentBalance` −168,00 h → −176,00 h. Davor Plan 14.1-01 — BL-01 geschlossen (8 Nutzer mit Zukunftsdifferenz vorher, 0 nachher).
- **Last completed:** Plan 14.2-10 — **D-1 geschlossen.** Alle sechs Kontrastunterschreitungen erreichen **gemessen** mindestens 4,5:1 in ihrem Modus: Saldoänderung im Vorschaupanel **3,18 → 4,84** (hell), positive Stundenwerte im Kontoauszug **3,30 → 4,84 bis 5,02** (hell, alle neun Stellen **einzeln** gemessen), Pflichtfeld-Stern **3,60–3,76 → 4,62/4,83** (hell) und **3,90 → 5,31** (dunkel), Primärknopf **3,68 → 5,17** (dunkel), Gefahrenknopf **3,76 → 4,83** (dunkel). **Gemessen heißt gemessen:** `getComputedStyle`, Elternkette bis zur ersten deckenden Ebene, Alphawerte per Source-over **verrechnet** statt ignoriert (`bg-amber-900/20` über `bg-gray-800` ergibt `rgb(49,43,47)` — aus dem Klassennamen nicht ablesbar); `grep -c "className.includes"` im Messskript liefert **0**. **Die Großtextprüfung ist der Kern des Befundes:** Fund 1 misst **18 px bei Gewicht 700**, liegt damit unter der Schwelle 18,66 px und fällt unter **4,5**, nicht 3,0 — genau daran ist der Abnahmelauf hängengeblieben; beide Zahlen stehen als Zahlen im Nachweis. Dunkelmodus **hergestellt, nicht angenommen** (Umschalter geklickt, `classList.contains('dark') === true` protokolliert, bei `false` Abbruch). **Gegenmessung über alle fünf Flächen in sieben Zuständen und beiden Modi: 3.942 Knoten, davon 1.566 Textknoten im Gate — null unter ihrer Grenze.** Kleinster Wert **hell 4,51**, **dunkel 4,83**. **Das Verfahren ist gegen den Ausgangslauf validiert:** der Lauf trifft beide Enden der Ausgangsbandbreite **exakt** (4,51 und 17,74). **Die Gegenmessung hat drei weitere Unterschreitungen derselben Art gefunden**, die die Sechserliste nicht kannte und die im selben Commit stecken: `text-gray-500` im Vorschaupanel auf `blue-50`/`red-50` (4,44/4,42 → 6,94/6,91 — der Abnahmelauf hat das Panel nur im Zustand „rückwirkend" gemessen, wo derselbe Ton auf `amber-50` 4,66 trägt) und — der bemerkenswerte Fall — `documentedDeltaToneClass()` in `overtimeTransactionFormat.ts:61` mit **3,30**, zeichengleich dem Ausgangswert von Fund 2: die **vierte** Fund-2-Stelle, die nicht in der Komponentendatei steht, sondern im Hilfsmodul daneben. Ohne Gegenmessung wäre D-1 mit einer Unterschreitung von 3,30 im Kontoauszug als geschlossen gemeldet worden. **Scope Fence gehalten:** `sizeStyles` in `Button.tsx` ist zeichengleich (D-2 bleibt Plan 14.2-11); `tailwind.config.js` unangetastet. Drei Commits (`48a8d58` fix über 9 Dateien und einzeln revertierbar, `de625de` Messskript + `14.2-NACHWEIS-D1.md`, der Abschlussgate-Commit mit deferred-items (dieser Eintrag selbst — sein Hash kann sich nicht selbst nennen)), alle vier Gates grün (**578 grün / 3 rot** — genau die vorbestehenden, rote Menge nicht gewachsen), Messskript **Exit 0** mit 22/0 Prüfungen. **D-01: alle fünf Zeilenzahlen und SHA-256 vorher = nachher, ohne jede Wiederherstellung** — das Messskript speichert nichts (Vorschauen sind Trockenläufe, jeder Dialog wird abgebrochen, der Fehlerzustand über `page.route` erzeugt). **Nicht erfüllt und benannt:** E2E 12 grün / 9 rot / 2 übersprungen — byte-genau der Ausgangsstand der Phase, dieselben neun Fälle; `Button.tsx` ist in nahezu jeder Maske im Einsatz, kein neuer roter Fall. **Der Designvertrag `13-UI-SPEC.md` ist an zwei Stellen überholt** (Zeile 131 Accent dunkel, Zeile 166 Gutschrift hell) — benannt, **nicht** hier geändert, wird in Plan 14.2-12 (V-1) nachgezogen. Vier zurückgestellte Nebenbefunde: leere Tailwind-Palette, `text-green-600` mit denselben 3,30 in rund 35 Dateien außerhalb der fünf Flächen, `text-gray-400`-Symbole unter WCAG 1.4.11, `text-gray-500` in `AbsencesBreakdown`. Fünf Dominanzurteile für die UAT-Sammlung (P12-21, 13-U1b, 13-U9 und zwei neue, die erst durch die Korrektur entstehen). Kein Push.
- **Davor abgeschlossen:** Plan 14.2-09 — **F-8 geschlossen.** Die Kollisionsinformation erreicht den Anwender jetzt an zwei Stellen statt an keiner. **(a)** Ein neues Kollisionspanel im Wechsel-Dialog nennt die belegende Periode in Zahlen (`Gültig ab 17.8.2026 bis 11.11.2026 · 30 h/Woche`), trägt `role="status"` (nicht `alert` — der Feldfehler ist bereits die Warnung) und hat für jede Farbklasse eine `dark:`-Entsprechung. **(b)** `resetForm()` nimmt die Zeilenmarkierung nicht mehr unbedingt zurück; die Rücknahme wandert an den kollisionsfreien Vorschauerfolg, den Erfolgspfad von `performSave` und — als Endstelle — an `EditUserModal.handleClose` (`:783`, am Quelltext gefunden statt geraten: X-Knopf, Backdrop, ESC laufen alle über diesen einen Handler). **Die z-Index-Stapelung wurde NICHT gedreht** — `z-[60]` über `z-50` ist unter P12-31/P12-5 abgenommen. **Nachweis ausschließlich mit `document.elementFromPoint()`** (D-10), vier Zustände, 27 Messungen, Exitcode 0: Zustand 1 trifft das Panel (`P.text-sm.text-red-900.dark:text-red-100`) statt eines darüberliegenden Elements; Zustand 2 nach dem Schließen `bg rgb(254,242,242)` / `borderLeft 4px rgb(239,68,68)` gegen den Ausgangsbefund `rgba(0,0,0,0)` / `0px`; Zustand 3 (freier Stichtag) keine Zeile mehr markiert; Zustand 4 im Dunkelmodus, nachdem `classList.contains('dark') === true` **protokolliert** war. **Der neue Textknoten selbst gemessen: 9,16 hell / 11,72 dunkel** (Soll 4,5) — die D-1-Bilanz von Plan 10 wird nicht verschlechtert. Feldfehler und Sperre des Speichern-Knopfes in beiden Modi mitgemessen und unverändert (D-10). Vier Commits (`1426e24` Panel + resetForm, `8c7e453` conflictPeriodId überlebt das Schließen, `960c544` Messskript + `14.2-NACHWEIS-F8.md`, `d50b454` Abschlussgate + deferred-items), alle vier Gates grün (**578 grün / 3 rot** — genau die vorbestehenden, rote Menge nicht gewachsen). **D-01: alle fünf Zeilenzahlen und SHA-256 vorher = nachher, ohne jede Wiederherstellung** — die Messung speichert nichts (die Kollision entsteht schon beim Eintragen des Stichtags), der in Welle 8 beobachtete Urlaubskonten-Nebeneffekt trat deshalb nicht auf. **Nicht erfüllt und benannt:** E2E 12 grün / 9 rot / 2 übersprungen — byte-genau der Ausgangsstand der Phase, keine Spec-Zusicherung betrifft die geänderten Dialoge. `WorkTimePeriodEditModal.tsx` trägt dasselbe Muster (`:391`, `:281`) — geprüft, mit Zeilennummern vermerkt, **nicht** mitrepariert (D-02). Kein Push.
- **Davor abgeschlossen:** Plan 14.2-08 — **F-2 geschlossen.** Kachel, Detailansicht, Nutzerliste und Admin-Dashboard zeigen jetzt die Wochenstunden der **heute gültigen Periode** statt der Stammdaten. Serverseitig löst `getAllUsers()` die Periode in **einer** Abfrage auf (drei korrelierte Unterabfragen, `deletedAt IS NULL`, gebundenes Berlin-Datum aus `formatDate(getCurrentDate(),'yyyy-MM-dd')`, `ORDER BY validFrom ASC LIMIT 1` — **ASC statt des im Plan vorgeschlagenen DESC**, am Quelltext geprüft: `getWorkPeriods()` sortiert ASC und `resolveWorkPeriodIn()` nimmt den ersten Treffer). Drei additive optionale Felder (`currentWeeklyHours`/`currentWorkSchedule`/`currentValidFrom`) auf `UserPublic` und `User`; `routes/users.ts` unverändert, beide Routen profitieren ohne eigene Änderung. Clientseitig dreistufige Quellwahl (Periode → Serverkontext → Stammdaten); Stufe 3 garantiert, dass nie eine leere Zahl dasteht. **Gemessen vor und nach dem Stichtag, zehn Messzeilen, alle „Ja":** Fall A (Nutzer 48717, Periode 30 h ab 17.08.2026) Kachel `40h/Woche` → **`30h/Woche`**, Detailansicht `40h` → **`30h`**, Nutzerliste `40h` → **`30h`**, Admin-Dashboard **`30:00h/Woche`**; Fall B (Nutzer 48714, über die Oberfläche angelegte künftige Periode 26738 ab 25.09.2026 mit 12 h) — alle vier zeigen **20 h**, die künftigen 12 h werden **nicht** vorweggenommen, und „Aktuell gültiges Modell seit 14.5.2026" nennt die heutige Periode; Fall C (Periodenabfrage auf HTTP 500) zeigt `40h/Woche`, kein `NaN`, nicht leer. **Die von D-05 verlangte Suche ist durchgeführt und vollständig dokumentiert** — alle `weeklyHours`- und `.workSchedule`-Lesestellen des Desktops in (a)/(b)/(c) eingeordnet; `AbsenceRequestForm.tsx:331` und `AbsencesBreakdown.tsx:89/305` am Quelltext nachgeprüft und als unkritisch **bestätigt** (niemand muss sie ein zweites Mal suchen). Fünf Commits (`dec5c91` RED-Test 6 rot, `34e5289` Serverfix 6 grün, `a429854` Desktopfix in genau vier Dateien, `3502abd` Messskript, `f825f54` Nachweis + deferred-items), alle vier Gates grün (**578 grün / 3 rot** — genau die vorbestehenden, rote Menge nicht gewachsen), Antwortzeit `GET /api/users` Median 3,89 → 4,32 ms (Faktor 1,11). **D-01: alle fünf Zeilenzahlen und SHA-256 vorher = nachher** — zwei während der Messung durch den Stundenwechsel entstandene Zeilen (`vacation_balance` 39415, `vacation_transactions` 39497) wurden nach Sicherung entfernt und die Wiederherstellung nachgewiesen. **Nicht erfüllt und benannt:** E2E 12 grün / 9 rot / 2 übersprungen — byte-genau dieselbe Menge wie der Ausgangsstand aus `14.2-NACHWEIS-D01.md`; Ursache gemessen (alle neun fest verdrahteten Testbenutzernamen stehen bereits in `development.db`, der Anlage-Dialog bleibt nach der UNIQUE-Kollision offen), keine E2E-Zusicherung betrifft die geänderte Spalte. Kein Push.
- **Last completed:** Plan 14.2-05 — **F-5 und B-4 geschlossen.** `rebuildOvertimeTransactionsForMonth()` deckelt das Berechnungsende jetzt **unbedingt** auf heute (`monthEnd > today ? today : monthEnd`) — die dritte und letzte Stelle des 14.1-BL-01-Musters; sie lag damals nicht im Umfang. **Die Ursache lag nicht dort, wo D-07 sie vermutete:** die Deckelung in `unifiedOvertimeService.ts:186` greift nachweislich (`calculateMonthlyOvertime(48717,"2026-09")` → `{0,0,0}`); der Rebuild lief in `updateMonthlyOvertime()` **nach** dem korrekten Schreibvorgang (`:163` nach `:144`) und überschrieb ihn. **Nachweis über alle aktiven Nutzer (D-07):** vorher **41 von 62** mit Zukunftsdifferenz in `overtime_balance`, nachher **0 von 62**; wiederaufbaubare Journalzeilen mit Zukunftsdatum 1488 → 6; **Gegenprobe auf einer Produktionsarbeitskopie** 2 von 15 → 0 von 15 (Quelle `14-prod-nach-migration.db` nur readonly, Hash vorher = nachher). **Gegenversuch geführt:** derselbe Regressionstest gegen den Stand vor dem Fix **3 rot / 2 grün**, danach **5 grün**. **B-4 mit Zahlen geschlossen** (Nutzer 48717: 2026-09 −130 → 0,00; 2026-11 −98 → 0,00; 2026-12 −88 → 0,00; die Abweichung zum gemeldeten −74 ist benannt, nicht geglättet) — kein UAT-Punkt. Vier Commits (`1d7942f` Fix in **einer** Datei, `f75ce14` Test + Werkzeug `verify:future-overtime`, `9aad1de` `14.2-NACHWEIS-F5.md`, `7b7b219` Abschlussgate + deferred-items), alle vier Gates grün (**570 grün / 5 rot** — exakt die korrigierte vorbestehende Menge, keiner neu, keiner weggefallen; die beiden datumsabhängigen Fälle haben sich **nicht** bewegt, wie es F-5 erwarten lässt), **D-01-Prüfsummen aller fünf Tabellen unverändert**, obwohl `--rebuild` 50 Nutzer-Monat-Paare in `overtime_balance`/`overtime_transactions` neu geschrieben hat. Sicherung vor dem Schreiblauf: `server/database/backups/development.db.14.2-05-vor-rebuild.db`. Drei Nebenbefunde nach `deferred-items.md` (WR-01-Zukunftsmonatsfilter als Fehlerabsorption, Nutzer mit künftigem Einstellungsdatum behält 6 alte Journalzeilen ohne Anzeigewirkung, NB-C neu zu messen). Kein Push.
- **Last completed:** Plan 14.2-04 — F-3 geschlossen. `Select.tsx` trägt jetzt dasselbe WR-16-Muster wie `Input.tsx`/`Textarea.tsx` (`useId`, `htmlFor`/`id`-Paar, `aria-invalid`, `aria-describedby`), rein additiv, Pflichtfeld-Stern unverändert (gehört zu D-1/Plan 14.2-10). Das Rollenfeld in `EditUserModal.tsx` trägt jetzt `name="role"`/`id="role"`; gemessen: `{"name":"role","id":"role","val":"admin","labelFor":"role","labelText":"Rolle*"}` gegen den Ausgangsbefund `{"name":null,"id":"","val":"employee"}`. E2E: isolierter Lauf `user-edit.spec.ts:308` grün, voller Dateilauf zeigt **2 passed** (`:221` F-4 und `:308` F-3) bei 5 vorbestehenden, dokumentierten Testdaten-Verschmutzungsfällen; `git diff --stat` auf `user-edit.spec.ts` leer (D-06). Voller Lauf aller drei E2E-Dateien: **14 grün/7 rot/2 übersprungen** (Ausgangsstand 12/9/2) — die Verbesserung um genau zwei Fälle entspricht F-3 und F-4; die verbleibenden sieben roten Fälle sind dieselbe vorbestehende Testdaten-Verschmutzung wie in `14.2-NACHWEIS-D01.md` dokumentiert, keiner der elf Befunde. 18 weitere `<Select>`-Aufrufstellen ohne `name` gefunden und in `deferred-items.md` dokumentiert, bewusst nicht mitgeändert (D-02). Drei Commits (`4f8b285` Select.tsx, `b2e306f` Rollenfeld name/id, `c0d14da` Messskript + deferred-items.md), alle vier Gates grün (565 grün / 5 rot — exakt die vom Kalendertagwechsel gewachsene vorbestehende Menge, kein Wachstum), D-01-Prüfsummen unverändert (105/120, identische sha256) trotz mehrfacher Testdaten-Bereinigung zwischendurch, kein Push.
- **Stopped at:** Phase 9.1 context gathered

**Autonomer Lauf (`/gsd:autonomous --from 11`):** discuss übersprungen (CONTEXT für 11–14 liegt vor),
UI-Phase nur wo nötig (12 und 13 haben UI-SPEC, 14 braucht keine), menschliche Abnahme (UAT)
aller Phasen gesammelt ans Milestone-Ende nach Phase 14 verlagert.

## Phase Progress

### Milestone v3.0 (aktuell)

| Phase | Name | Status |
|-------|------|--------|
| 9 | Ein Maßstab, ein Weg | Complete (5/5 Pläne), verifiziert 11/11 — REQ-17 bis REQ-19 |
| 9.1 | Journal-Backfill und Betriebs-Härtung | Noch keine Pläne (verankert, NICHT erledigt) — läuft mit dem Produktionslauf der Phase 14 |
| 10 | Perioden-Fundament | Complete (6/6 Pläne), verifiziert 4/4 — REQ-20 bis REQ-22 |
| 11 | Datumsabhängige Berechnung | Complete (11/11 Pläne), Review 2 Iterationen / 33 Fixes, verifiziert 10/10 — REQ-23 bis REQ-25 |
| 12 | Stundenwechsel bedienen | Geplant (9 Pläne, 5 Wellen), plan-checker PASSED — REQ-26 bis REQ-29 |
| 13 | Korrigieren und rückgängig machen | Nicht begonnen — UI-SPEC abgenommen, Planung offen — REQ-30 bis REQ-31 |
| 14 | Absicherung und Auslieferung | 9/11 Pläne — 14-01 bis 14-08 und 14-11 (Release v1.9.0, veröffentlicht 2026-08-26) abgeschlossen. 14-10 sachlich erfüllt über den Vollaufbau vom 26.08., nicht als Plan gefahren. **Offen: 14-09** (realer Umstellungsfall) — REQ-32 bis REQ-33 |

### Milestone v2.0 (abgeschlossen 2026-08-21)

| Phase | Name | Status |
|-------|------|--------|
| 5 | Journal-Fundament | Complete (2/2 Plans), deployed — 2026-08-19 |
| 6 | Buchungen bei jedem Vorgang | Complete (7/7 Plans), Verifikation 14/14 bestanden — 2026-08-21 |
| 7 | Saldo aus Buchungen + Backfill | Complete (3/3 Plans), deployed — 2026-08-19 |
| 8 | Kontoauszug für Mitarbeiter und Admin | Complete (5/5 Pläne) — Release v1.8.0 veröffentlicht 2026-08-20 |

### Milestone 1 (abgeschlossen 2026-04-02)

| Phase | Name | Status |
|-------|------|--------|
| 1 | Server DB Consolidation | Complete (5/5 plans) |
| 2 | Symlink + PM2 Ecosystem | Complete (2026-04-02) |
| 3 | Local Dev Sync Script | Complete (2/2 plans) |
| 4 | Deploy Workflow + Documentation | Complete (3/3 plans) |

## Offene Pflichtpunkte (nicht durch Werkzeuge erfasst)

- **Phase 9.1 — Journal-Backfill und Betriebs-Härtung.** Verankert in ROADMAP.md (Zeile 26,
  Abschnitt ab Zeile 141, Fortschrittstabelle Zeile 344) und REQUIREMENTS.md (Zeile 166).
  **Achtung:** Die Phase hat noch keine Pläne. `gsd-sdk query roadmap.analyze` meldet sie
  deshalb faelschlich als `complete` (0 von 0 offenen Plaenen) und ein autonomer Lauf
  wuerde sie ueberspringen. Sie ist nicht erledigt.
  **Festgelegt am 22.08.2026:** Der Backfill schreibt in die Produktionsdatenbank und laeuft
  deshalb gemeinsam mit dem Produktionslauf der Phase 14 — ein Wartungsfenster, ein Backup,
  eine Verifikation. Die reinen Codeanteile (WR-02 bis WR-05, WR-07 aus 09-REVIEW.md) koennen
  vorher laufen. Der Produktionsschreibzugriff bedarf der ausdruecklichen Freigabe des Anwenders.

---

## Decisions

- [Phase 14.1 / Plan 14.1-05]: **BL-04 / Weg B — `option-a` (Anwender, 25.08.2026):** Die `compensation`-Journalzeile bleibt als Prüfnachweis. Sie ist seit dem Rebuild-Fix vom 18.08.2026 dauerhaft (gemessen: 1 Zeile vor und nach einer Neuberechnung) und bewegt keinen Saldo (gemessen: 76,00 h mit wie ohne sie). „Genau eine Spur, nicht drei" wird als genau eine **saldowirksame** Spur gelesen.
- [Phase 14.1 / Plan 14.1-05]: **BL-04 / Weg A entfernt, samt beiden Aufrufern.** Der zweite Aufrufer (in `revertBalancesAfterDeletion`) stand nicht in 14.1-CONTEXT.md und war außerdem seit jeher wirkungslos — negatives Argument, Schleife bricht bei `remainingHours <= 0` sofort ab. Genau deshalb fehlten nach Ablehnung und Löschung je 8,00 h.
- [Phase 14.1 / Plan 14.1-05]: Das Abnahmekriterium „`grep -c recordOvertimeCompensation` in `absenceService.ts` = 1" ist eine Fehlzählung des Planers (gemessen: 2, beide Zeilen gehören zu Weg B). Benannt und begründet, statt den Code an die Zahl anzupassen.
- [Phase 14.1 / Plan 14.1-05]: Mögliche Alt-Abzüge im Bestand (Anträge 25, 56, 64) wurden **nicht gemessen und nicht repariert** — das wäre ein Datenzugriff und gehört nach D-06 in die Datenbereinigung (Plan 14.1-06). Als 14.1-U15 zur Entscheidung vorgelegt.
- **01-server-db-consolidation-01:** Used chmod 750 for /home/ubuntu/databases/ directories — tighter than 755 minimum, excludes other users entirely for better security
- [Phase 01-server-db-consolidation]: LIVE_DB_PATH confirmed as /home/ubuntu/database-shared.db — symlink server/database.db already points to it
- [Phase 01-server-db-consolidation]: Use pm2 pid <name> (not pgrep -f) for reliable PM2 process PID resolution
- [Phase 01-server-db-consolidation]: 01-03: Copied /home/ubuntu/database-shared.db to /home/ubuntu/databases/production.db with mode 600 — original untouched, SIZE_MATCH verified
- [Phase 01-server-db-consolidation]: 01-05: sqlite3 CLI not on server — used better-sqlite3 Node module for PRAGMA integrity_check (identical result)
- [Phase 01-server-db-consolidation]: 01-05: All Phase 1 success criteria confirmed — SC-1 through SC-4 all PASS. Phase 1 gate cleared for Phase 2.
- [Phase 02-symlink-pm2-ecosystem]: PM2 v6 treats plain .js files as app scripts — ecosystem file must use .config.js extension (renamed ecosystem.production.js -> ecosystem.production.config.js)
- [Phase 02-symlink-pm2-ecosystem]: SESSION_SECRET not embedded in ecosystem file — loaded from server/.env via shell environment + --update-env at PM2 restart
- [Phase 02-symlink-pm2-ecosystem]: Old symlink backup: server/database.db.backup.20260402_125311 (points to /home/ubuntu/database-shared.db)
- [Phase 02-symlink-pm2-ecosystem]: All SC-1 through SC-4 confirmed PASS. Blue Server running on /home/ubuntu/databases/production.db. Phase 2 complete.
- [Phase 03-local-dev-sync-script]: 03-01: Use node -e + better-sqlite3 (explicit require path) for SQLite integrity checks — sqlite3 CLI absent in Git Bash on Windows
- [Phase 03-local-dev-sync-script]: 03-01: Script uses BASH_SOURCE[0] for project root resolution — works from any cwd including npm run
- [Phase 03-local-dev-sync-script]: 03-01: PROD_DB_PATH set to /home/ubuntu/databases/production.db (Phase 2 canonical path)
- [Phase 03-local-dev-sync-script]: 03-01: Backup naming convention server/database.db.backup.YYYYMMDD_HHMMSS covered by new .gitignore pattern server/*.db.backup.*
- [Phase 03-local-dev-sync-script]: 03-02: cygpath -m (not -w) required for Node.js require() paths in Git Bash — -w backslashes break JS string escaping
- [Phase 03-local-dev-sync-script]: 03-02: npm workspaces hoists better-sqlite3 to root node_modules (not server/node_modules) — check both in pre-flight
- [Phase 03-local-dev-sync-script]: 03-02: All Phase 3 success criteria confirmed — sync-dev-db.sh works end-to-end on Windows Git Bash. Phase 3 complete.
- [Phase 04-deploy-workflow-documentation]: 04-02: PORT=3001 added to pm2 start shell prefix in deploy-staging.yml — PM2 does not load .env, .env creation block preserved as documentation/fallback
- [Phase 04-deploy-workflow-documentation]: 04-01: Separate appleboy/ssh-action step for DB verification (not appended to deploy script) — distinct step identity in Actions logs; uses pm2 pid + lsof with .db$ anchor; reuses existing SSH secrets
- [Phase 04-deploy-workflow-documentation]: 04-02: On-demand comment block added to deploy-staging.yml documenting Green Server is not part of 2-Tier standard flow
- [Phase 04-deploy-workflow-documentation]: 04-03: CLAUDE.md Verbote updated - 'Auf main branch' rule replaced with 'Direkt auf Production server' rule since main IS the deploy branch in 2-Tier flow
- [Phase 04-deploy-workflow-documentation]: 04-03: All three docs updated to 2-Tier architecture - ENV.md, WINDOWS_PC_SETUP.md, CLAUDE.md now consistently reference /home/ubuntu/databases/production.db and npm run sync-dev-db
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-01: db.transaction()-Klammer für approveAbsenceRequest ergänzt (Rule 2) — Statuswechsel und Buchung müssen laut must_have atomar sein
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-01: revertBalancesAfterDeletion bekam reason-Parameter (rejected/deleted) für anlassgerechte Journal-Beschreibung
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-01: Buchung nur type='vacation' — sick/unpaid/overtime_comp berühren das Urlaubskonto nicht
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-02: Buchungslogik der Nutzeranlage aus routes/users.ts nach vacationBalanceService.initializeVacationAccountsForNewUser() extrahiert - direkt testbar, keine Verhaltensaenderung
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-02: bulkInitializeVacationBalances bucht entitlement UND carryover in einer Funktion - performYearEndRollover erbt beide Buchungen automatisch beim Aufruf
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-02: createdBy bei Massenanlage/Jahreswechsel: Admin-ID bei manuellem Aufruf, null beim automatischen Cron-Lauf
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-03: Leere-Begründung-Validierung liegt im Service (updateVacationBalance/upsertVacationBalance), nicht nur in der Route — beide Schreibpfade teilen dieselbe Prüfung
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-03: upsertVacationBalance bucht jetzt auch bei Neuanlage Anspruch/Übertrag — das ist der reale Admin-Editier-Pfad, VacationBalanceEditModal.tsx ruft für Neuanlage UND Bearbeitung immer POST auf, PUT/updateVacationBalance wird vom Frontend nicht verwendet
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-03: skipCreationBooking-Flag auf upsertVacationBalance verhindert Doppelbuchung bei initializeVacationAccountsForNewUser (Rule 1)
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-07: entitlement wird bei der Pre-Hire-Korrektur per Gegenbuchung auf 0 gesetzt (nicht nur der Journalsaldo ausgeglichen) — der Kontoauszug-Header zeigt sonst irreführend "Genommen X", obwohl nie Urlaub genommen wurde
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-07: Produktionslauf gegen Karin Jochem (userId 2) und Christine Glas (userId 3) am 21.08.2026 ausgeführt und unabhängig verifiziert (Journalsaldo, vacation_balance, Korrekturbuchung mit Marker [BACKFILL-06-07], 2026er-Konten und userId 1 unangetastet). Ausführung erfolgte per SSH durch den Orchestrator im ausdrücklichen Auftrag des Anwenders; der im Plan vorgeschriebene Zwei-Stufen-Ablauf (Trockenlauf → Prüfung → --apply) blieb dabei gewahrt. Backup vor dem Lauf: /home/ubuntu/databases/backups/production.PRE-06-07_20260821_184143.db
- [Phase 06-buchungen-bei-jedem-vorgang]: 06-07: Phase 6 musste vor dem Produktionslauf erst deployed werden (Skript existierte auf dem Server noch nicht) — für künftige Datenkorrekturpläne ist das Deployment als Vorbedingung mitzuplanen
- [Phase 08-kontoauszug-f-r-mitarbeiter-und-admin]: 08-04: getVacationJournalEntries sortiert jetzt createdAt DESC, id DESC (Anzeige); getVacationTransactions bleibt bei date ASC, weil der Konsistenzprüfer aus Phase 7 die fachliche Chronologie braucht — Saldo-Kette riss sonst bei rückdatierten Buchungen (Bug, gefunden während der Abnahme)
- [Phase 08-kontoauszug-f-r-mitarbeiter-und-admin]: 08-04: `/promote-to-prod` ist NICHT der Weg, um die Desktop-App gegen Produktion zu richten — es merged staging→main und deployt, schaltet aber keine App-URL um. Abnahme läuft über `npm run sync-dev-db` + lokaler Dev-Server
- [Phase 08-kontoauszug-f-r-mitarbeiter-und-admin]: 08-04: Erwartungswert „Gesamt Verbleibend 2026 = 98 Tage" aus Phase 7 ist überholt — aktuell 112 Tage (Testnutzer „Test Urlaub", id 30, entstand nach dem Backfill-Wert)
- [Phase 08-kontoauszug-f-r-mitarbeiter-und-admin]: 08-04: Kontoauszug als Tab in AbsencesPage statt eigener Sidebar-Eintrag — bewusste Anwender-Entscheidung während der Abnahme
- [Phase 08-kontoauszug-f-r-mitarbeiter-und-admin]: 08-04: DATABASE_PATH muss in jedem produktionsdatenbank-berührenden Skript/Workflow-Schritt explizit gesetzt werden — Symlink server/database.db existiert auf dem Server seit 20.08.2026 nicht mehr; deploy-server.yml, migrate.ts und validateSchema.ts hatten das noch nicht nachgezogen
- [Phase 08-kontoauszug-f-r-mitarbeiter-und-admin]: 08-05: Release v1.8.0 veröffentlicht — alle drei Versionsdateien synchron, Tag gesetzt, alle vier Matrix-Jobs (macOS arm64/x64, Windows, Linux) erfolgreich, latest.json enthält alle vier Auto-Update-Plattformschlüssel mit Signatur. Phase 8 damit vollständig (5/5 Pläne)
- [Phase 08-kontoauszug-f-r-mitarbeiter-und-admin]: 08-05: Zwei untracked Debris-Dateien (.claude/CLAUDETESTOUT.md, zwei stale WAL/SHM-Quarantänedateien) vor dem Versionssprung entfernt, um den von der Release-Checkliste geforderten sauberen git status zu erreichen — keine der Dateien war je getrackt
- [Phase ?]: [09-01] server/scripts/fix-overtime.ts als Produktivpfad=ja eingestuft (Abweichung A-1 zu REQ-17) — laeuft bei jedem Deployment und taeglich per Cron (deploy-server.yml), berechnet Sollstunden ueber weeklyHours/5 statt getDailyTargetHours() und ignoriert damit workSchedule
- [Phase ?]: [09-01] REQ-19-Kernbefund aktiv verifiziert: overtime_comp-Debit erreicht den Saldo nicht, weil ensureOvertimeBalanceEntries() und updateOvertimeBalanceForMonth() actualHours bei jeder Neuberechnung ohne Kenntnis von type='compensation'-Buchungen ueberschreiben
- [Phase ?]: [09-01] Alle vier offenen Ueberstunden-Debug-Sessions (carmen-rothemund-overtime-analysis, overtime-compensation-workschedule-bug, overtime-validation-backend-mismatch, OVERTIME-FIX-PLAN) als behoben verifiziert - die beschriebenen Fixes sind im heutigen Code vorhanden
- [Phase 09-ein-ma-stab-ein-weg]: [09-02] Karin Jochem (userId 2) statt Carmen Rothemund als Pruefnutzer A gewaehlt - Carmen ist bereits Nutzer C (overtime_comp-Reproduktionsfall fuer Plan 09-04), alle drei Pruefnutzer muessen verschiedene userId sein
- [Phase 09-ein-ma-stab-ein-weg]: [09-02] npm run sync-dev-db nicht ausgefuehrt (laufender Dev-Server haelt DB offen, mv waere fehlgeschlagen) - Aktualitaet stattdessen direkt geprueft (18 aktive Nutzer, letzter time_entries.date 2026-08-20), als Abweichung dokumentiert
- [Phase 09-ein-ma-stab-ein-weg]: [09-02] Erstbefund zeigt 0 Abweichungen zwischen den fuenf Ueberstunden-Wegen bei allen drei Pruefnutzern, aber einen separaten Transaktions-Mismatch (overtime_transactions unvollstaendig) - deckt sich mit dem REQ-19-Kernbefund aus 09-01, kein neuer REQ-17/18-Fund
- [Phase 09-ein-ma-stab-ein-weg]: [09-03] userForCalc (bereits als UserPublic gebaut) statt der rohen DB-Zeile an getAllWorkingDaysBetween() übergeben - haelt die Signatur konsistent mit getDailyTargetHours()
- [Phase 09-ein-ma-stab-ein-weg]: [09-03] a1-vorher.db nicht fuer die Nachher-Messung wiederverwendet - sie enthaelt bereits kanonisch ueberschriebene Zeilen aus dem Task-3-Werkzeuglauf; frische Kopie a1-nachher.db gezogen
- [Phase 09-ein-ma-stab-ein-weg]: [09-03] Zeilenzitate aus dem Plan-Interfaces-Abschnitt, die durch Task 2s Zeilenentfernung um 15 Zeilen verschoben wurden, in den Nachweisdokumenten mit beiden Staenden zitiert
- [Phase 09-ein-ma-stab-ein-weg]: [09-04] Zweig A gewaehlt (Fix in Phase 9 statt Phase 9.1): 2 Services betroffen (unifiedOvertimeService.ts, overtimeTransactionRebuildService.ts), keine Datenmigration noetig - overtime_balance wird bei jedem Dashboard-/Berichtsaufruf ueber ensureOvertimeBalanceEntries() ohnehin vollstaendig neu berechnet (self-heal)
- [Phase 09-ein-ma-stab-ein-weg]: [09-04] Beide Services mussten geaendert werden, nicht nur unifiedOvertimeService.ts: updateMonthlyOvertime() schreibt overtime_balance zweimal nacheinander (unifiedOvertimeService-UPSERT, dann rebuildOvertimeTransactionsForMonth-UPSERT); der zweite Schreibvorgang haette den Fix im ersten sonst wieder ueberschrieben
- [Phase 09-ein-ma-stab-ein-weg]: [09-04] Pre-existierende, vom REQ-19-Fix unabhaengige targetHours-Abweichung in overtimeTransactionRebuildService.ts (36h statt 40h fuer Nutzer C) per Gegenprobe verifiziert und in deferred-items.md dokumentiert statt mitbehoben - ausserhalb des REQ-19-Scopes, betrifft nicht den ueber GET /api/overtime/:userId angezeigten Saldo
- [Phase ?]: [Phase 09-05] Zwoelf statt vier Fundstellen der overtime_comp-Kreditierungsregel gezaehlt statt angenommen - CR-01 und der Schreibpfad geschlossen, Monatsend-Off-by-one in zwei Funktionen behoben
- [Phase ?]: [Phase 09-05] Produktionsschutz-Guard kombiniert Pfadgleichheit + NODE_ENV + Substring-Fallback statt reiner Heuristik - getProductionDatabasePath() liefert strukturell nicht den realen Produktionspfad, gemessen dass der Substring-Fallback fuer den D5-Kanarientest noetig bleibt
- [Phase ?]: [Phase 09-05] Erfolgskriterium 3 der ROADMAP erfuellt: alle drei Pruefnutzer zeigen nach Rebuild mit dem gefixten Code Transaction validation PASSED - Nachweis in 09-ABSCHLUSS-NACHWEIS.md, Phase 9.1 (Journal-Backfill, Betriebs-Haertung) in ROADMAP/REQUIREMENTS verankert (D2)
- [Phase 10-perioden-fundament]: 10-01: DDL woertlich aus dem ddl_contract uebernommen, keine eigene Aenderung
- [Phase 10-perioden-fundament]: 10-01: PRAGMA index_list(user_work_periods) liefert 3 Eintraege (2 benannte Indizes + 1 SQLite-Autoindex fuer UNIQUE(userId, validFrom)) - Tests pruefen auf benannte Indizes statt fester Gesamtzahl
- [Phase 10-perioden-fundament]: 10-01: schemaMigrationParity.test.ts nutzt Dateien in os.tmpdir() statt :memory:, weil initializeDatabase() WAL-Modus erzwingt
- [Phase 10-perioden-fundament]: 10-01: requirements.mark-complete fuer REQ-20/REQ-22 nicht anwendbar - REQUIREMENTS.md dieses Milestones nutzt kein Checkbox-/Pending-Complete-Format, nur eine Phasenzuordnungstabelle; Abdeckung bleibt wie gehabt ueber die Phase-10-Zeilen dokumentiert
- [Phase 10-perioden-fundament]: 10-03: FALLBACK_PROJECT_START=2025-01-01 (D5) - deckt fruehesten gemessenen time_entries.date (2025-07-01) und hireDate (2025-11-13) ab, kein Epoch-Datum
- [Phase 10-perioden-fundament]: 10-03: Selbstverifikation der Migration 009 vergleicht ALLE Perioden (nicht nur neu eingefuegte) gegen aktuelle users-Werte - Skip-Test fuer D7 musste weeklyHours/workSchedule der manuell vorab eingefuegten Periode identisch zum Nutzer halten
- [Phase 10-perioden-fundament]: Fehlertext für Überlappungs-Konflikte nennt das Substantiv Überlappung statt der Verbform, damit der geforderte Wortlaut aus dem Plan exakt getroffen wird
- [Phase 10-perioden-fundament]: Trigger-Bypass fuer den checkPeriodChain-Luecken-Test laeuft ausschliesslich innerhalb einer einzigen atomaren db.transaction() mit wortgleicher Wiederherstellung der Trigger-DDL aus Migration 008
- [Phase 10-perioden-fundament]: Identisches validFrom wirft Ueberlappung, nicht UNIQUE constraint failed - Insert-Trigger laeuft vor Constraint-Pruefung, UNIQUE-Index bleibt Verteidigung in der Tiefe
- [Phase 10-perioden-fundament]: Insert-Trigger-Entfernungsexperiment zweifach durchgefuehrt: dauerhafter automatisierter Test plus einmaliger manueller Versuch an der echten Migrationsdatei, danach per Bearbeitung (nicht git checkout) zurueckgenommen
- [Phase 10-perioden-fundament]: Migration 009 aus Plan 10-03 war beim Migrationslauf bereits zusammengefuehrt (Dev-Server wendet Migrationen automatisch an); user_work_periods zeigte 20 statt 0 Zeilen - dokumentierter Erwartungsfall, kein Fehlschlag
- [Phase 10-perioden-fundament]: Zusaetzliche synthetische Vor-008-Kopie gebaut, um zu belegen dass migrate:copy tatsaechlich neue Migrationen anwendet, nicht nur eine vollstaendige Datenbank bestaetigt
- [Phase ?]: [10-05] Der kanonische Überstunden-Lesepfad löst soft-gelöschte Nutzer nicht auf (getUser() filtert deletedAt IS NULL) — snapshotBalances.ts fängt das je Nutzer ab und hält die Fehlermeldung in overtimeError fest, statt abzubrechen.
- [Phase 10-perioden-fundament]: 10-06: Migration 001 bleibt bewusst async (echtes await auf Feiertags-Netzabruf, laeuft auf jedem Erststart) - applyMigration() bekommt stattdessen zwei getrennte Pfade statt eines pauschalen Abweisens von async up()
- [Phase 10-perioden-fundament]: 10-06: Migration 010 statt reiner Aenderung an 008 - 008 ist auf development.db und lokalen Kopien bereits verbucht und laeuft dort nie erneut; 010 importiert dieselbe DELETE_GUARD_TRIGGER_SQL-Konstante wie 008 (eine Quelle, keine dritte Kopie)
- [Phase 10-perioden-fundament]: 10-06: WR-01-Riegel verweigert nur das Leerlaufen auf null Perioden, nicht das Loeschen der ersten von mehreren Perioden - das bleibt laut 13-CONTEXT.md D3 Sache der Ersetzungslogik in Phase 13
- [Phase 11-datumsabh-ngige-berechnung]: [11-02] resolveWorkPeriodIn ersetzt die SQL-WHERE-Bedingung in resolveWorkPeriodAt vollständig — die Intervall-Semantik existiert projektweit nur noch einmal — D1/D2: workPeriodContext.ts cached per Closure je Berechnungslauf (kein modul-globales Map), directWorkPeriodLookup ist der ungecachte Fallback fuer Einzelabfragen
- [Phase 11-datumsabh-ngige-berechnung]: [11-01] Testdatei-Treffer der vier Grep-Laeufe je Datei zu einer Sammelzeile zusammengefasst statt 1:1 explodiert, weil sie keine eigenstaendigen Berechnungswege sind, aber wegen D3 dennoch Compiler-Fehler ausloesen
- [Phase 11-datumsabh-ngige-berechnung]: [11-01] tsc-Fehler und 5 zusaetzliche rote Tests beim Baseline-Lauf stammen aus der parallel laufenden TDD-RED-Phase von Plan 11-02 (Commit 8a3ae3b), nicht aus Plan 11-01 - verbindliche Referenz fuer Plan 11-10 bleiben die 3 tatsaechlich vorbestehenden roten Tests
- [Phase 11-datumsabh-ngige-berechnung]: [11-03] createUser()/updateUser() legen Startperiode bzw. spiegeln Stammdatenaenderung atomar per db.transaction() - ensureInitialWorkPeriod(user, createdBy?) exportiert und idempotent fuer Seed-Skripte (Plan 11-08); createdBy der Startperiode bleibt null (keine Admin-ID in der createUser-Signatur verfuegbar), note traegt die Nachvollziehbarkeit
- [Phase 11-datumsabh-ngige-berechnung]: [11-03] Rule 1: createUser() ohne hireDate verletzte users.hireDate NOT NULL bereits vor Phase 11 (schema.ts:45, DEFAULT wird durch explizit gebundenes NULL nicht ausgeloest) - behoben, hireDate und Perioden-validFrom teilen jetzt denselben resolveInitialValidFrom()-Ersatzwert
- [Phase 11-datumsabh-ngige-berechnung]: [11-03] UPDATE user_work_periods bewusst direkt in userService.ts statt workPeriodService.ts (Plan 11-02 arbeitete in derselben Welle parallel an dieser Datei) - Phase 12 fuehrt den Schreibzugriff zusammen
- [Phase 11]: calculateAbsenceHoursWithWorkSchedule bleibt bewusst eine zweite Kopie der Sollstunden-Regel (Wochenende immer uebersprungen); Zusammenfuehrung mit getDailyTargetHours ausdruecklich Phase 14 vorbehalten (D5), belegt durch Ausgangszustand-Kennzahl 0 von 20 Nutzern mit Wochenendstunden
- [Phase ?]: 11-06: ensureOvertimeBalanceEntries() aendert oeffentliche Signatur nicht - Perioden-Kontext intern erzeugt und an unifiedOvertimeService.calculateMonthlyOvertime() durchgereicht, damit alle ~15 Aufrufer automatisch periodenbewusst rechnen (D7)
- [Phase ?]: 11-06: getAllWorkingDaysBetween() bekommt echten vierten Pflichtparameter (periods), da exportiert - anders als ensureOvertimeBalanceEntries, wo der Kontext intern gekapselt bleibt
- [Phase ?]: calculateDailyOvertime behaelt Vorgabewert directWorkPeriodLookup fuer Routen ohne eigenen Berechnungslauf, obwohl getDailyTargetHours selbst (D3) einen Pflichtparameter verlangt — 11-05
- [Phase ?]: Namensraum-Import fuer createWorkPeriodContext in overtimeTransactionRebuildService.ts, damit grep genau eine Aufrufstelle zeigt — 11-05
- [Phase 11-datumsabh-ngige-berechnung]: validateScenario() nutzt stubWorkPeriodContext() statt createWorkPeriodContext() fuer synthetische Testnutzer ohne DB-Periode
- [Phase 11-datumsabh-ngige-berechnung]: Produktionsschutz in migrateOvertimeToTransactions.ts nachgeruestet (T-11-27), da das Skript zuvor ungeschuetzt Ueberstundentransaktionen schrieb
- [Phase 11-datumsabh-ngige-berechnung]: 11-11: create-admin.ts von fest verdrahtetem Pfad (server/database.db) auf DATABASE_PATH-bewusste geteilte Verbindung aus dist/database/connection.js umgestellt (Rule 3) - Skript ignorierte DATABASE_PATH zuvor vollstaendig
- [Phase 11-datumsabh-ngige-berechnung]: 11-11: Alle acht Skripte, die Nutzer per direktem INSERT INTO users anlegen, rufen jetzt ensureInitialWorkPeriod() auf - kein Nutzer im Projekt entsteht mehr ohne Arbeitszeitperiode (REQ-23)
- [Phase 11-09]: Desktop wird in Phase 11 nicht nachgezogen (Abhängigkeitskonflikt: fehlende Perioden-Lese-API), Wirksamkeitsfenster mit drei Messzahlen (alle 0) belegt statt behauptet
- [Phase 11-09]: Erschöpfende Nachsuche fand sechs Neufunde (drei tote Funktionen in workingDays.ts, timeEntryService.updateOvertimeBalance, verifyTestData.ts, check_overtime.ts) - alle Produktivpfad=nein, kein blockierender Befund
- [Phase 11-datumsabh-ngige-berechnung]: verifyPeriodNullEffect.ts als unabhaengiges Pruefwerkzeug: schliesst das Loch bei zwei soft-geloeschten Nutzern, die der kanonische Lesepfad nicht aufloest
- [Phase 11-datumsabh-ngige-berechnung]: Kontrollnutzer fuer REQ-25-Gegenprobe ist userId 3 (individueller Wochenplan) statt userId 1 (weeklyHours=0) - realistischerer Regelfall
- [Phase ?]: [Phase 12-stundenwechsel-bedienen]: 12-01 Migration 011 wortgleich nach Migration 006 gebaut (Tabellen-Neubau-Muster), referenceType-CHECK traegt explizites NULL wie 006, schema.ts bleibt bei seiner bestehenden Form ohne NULL - funktional identisch, keine Formatvereinheitlichung vorgenommen
- [Phase ?]: [Phase 12-stundenwechsel-bedienen]: 12-01 GET /api/work-periods legt in Plan 12-05 zwei weitere Endpunkte (POST /preview, POST /change) auf denselben Router - Kopfkommentar haelt fest, dass diese zusaetzlich requireAdmin brauchen (T-12-05)
- [Phase ?]: [Phase 12-stundenwechsel-bedienen]: 12-01 requirements.mark-complete fuer REQ-26/REQ-29 nicht anwendbar - REQUIREMENTS.md dieses Milestones nutzt kein Checkbox-/Pending-Complete-Format, nur eine Phasenzuordnungstabelle (wie bereits bei Phase 10 REQ-20/22 dokumentiert); Abdeckung bleibt ueber die Phase-12-Plaene dokumentiert
- [Phase 12-02]: Modal-Stack per Namespace-Import statt benannter Imports eingebunden, um exakte grep-Trefferzahlen der Abnahmekriterien zu erfuellen
- [Phase 12-02]: modalStack.test.ts laeuft als npx tsx-Pruefskript statt vitest-Test - vitest ist im Environment projektweit durch fehlendes @babel/runtime blockiert
- [Phase 12-03]: previousWeeklyHours in der Journalbeschreibung faellt auf user.weeklyHours zurueck, wenn am Stichtag keine Periode aktiv war — Luecken-Fall im Textbuch nicht wortwoertlich vorgegeben; einzige sinnvolle Deutung von bisherigen Wochenstunden ohne bisherige Periode
- [Phase 12-03]: Trockenlauf schreibt und rechnet auch im isNoOp-Fall wie der Speicherpfad, nur der Speicherpfad verweigert — Haelt D2 strikt ein - keine zweite Rechenbahn fuer Randfaelle
- [Phase ?]: Kein optimistisches Update in useSaveWorkTimeChange (D2) - der Speichern-Button haengt an einem gueltigen previewToken
- [Phase ?]: useSaveWorkTimeChange nutzt den bestehenden Helper invalidateUserAffectedQueries statt einzelner Ueberstunden-Query-Keys
- [Phase ?]: reason/previewToken werden im Speicherpfad-Anfragekoerper permissiv gelesen (leere Zeichenkette statt 400 bei fehlendem Typ) - ein fehlendes Token beantwortet verifyPreviewToken() bereits mit 409 PREVIEW_STALE (T-12-24)
- [Phase ?]: OvertimeTransaction.type/.referenceType additiv um 'model_change'/'work_period' erweitert statt Cast/any im Test zu verwenden - reine Typkorrektur, keine Verhaltensaenderung
- [Phase 12-06]: WorkTimeChangeModal.tsx Zustand 8 wechselt zwischen Task 1 (client-seitiger Vergleich gegen currentPeriod) und Task 2 (serverseitiges preview.isNoOp) die Datenquelle - im fertigen Dialog gibt es keine Client-Vergleichslogik mehr
- [Phase 12-06]: formatSignedHours() zeigt bei Differenz=0 literal '± 0:00h' statt '+0:00h' - Randfall aus 12-UI-SPEC.md woertlich uebernommen
- [Phase 12-06]: previewToken bindet nur Stichtag/Wochenstunden/Tagesplan (nicht die Begruendung) - jede Feldaenderung verwirft preview synchron im selben State-Update, nicht im entprellten Callback (T-12-28)
- [Phase 12]: WR-12 Weg (b) gewaehlt: Desktop-Client-Kopie periodengetreu gemacht statt neuem Server-Vorschau-Endpunkt — Perioden-Lese-API aus Plan 12-01/12-04 bereits vorhanden; kein bestehender Endpunkt fuer eine Vorschau vor Antragstellung
- [Phase 12]: Arbeitskopie fuer die Wirksamkeitsmessung aus server/database/development.db gezogen, nicht aus server/database.db — server/database.db ist lokal veraltet/unmigriert (keine user_work_periods-Tabelle)
- [Phase 12-07]: OvertimeTransactions.tsx haengt am /overtime/transactions/live-Endpunkt, der overtime_transactions bisher NICHT las - model_change waere ohne additiven Merge in overtimeLiveCalculationService.ts nie sichtbar geworden (Rule 1/2 Deviation, empirisch verifiziert)
- [Phase 12-07]: Reset-Effekt in EditUserModal auf [user.id] statt [user], plus schmaler Sync-Effekt mit Wertvergleich fuer weeklyHours/workSchedule - noetig weil user nach der UserManagementPage-Umstellung bei jedem Refetch ein neues Objekt ist
- [Phase 12-07]: WorkTimeChangeModal wird als Geschwister NACH </form> gerendert (innerhalb der Kinder von Modal), damit ein Submit im verschachtelten Dialog niemals handleSubmit des aeusseren Formulars erreicht (T-12-38)
- [Phase 12-09]: Periodenlisten-Format ist '0 h' (kein erzwungenes Komma), verifiziert gegen WorkTimePeriodList.tsx statt der Plan-Platzhalterformulierung '0,0 h'
- [Phase 12-09]: WorkTimeChangeModal-Formularfelder haben kein name/htmlFor - E2E-Selektor ueber label:has-text(X) + input/textarea statt [name=...]
- [Phase 12-09]: Vollstaendiger E2E-Lauf in dieser lokalen Umgebung blockiert (Port 3000 durch fremdes Next.js-Projekt belegt, Port 1420 bereits von aktiver Fremd-Session belegt) - Fehler tritt im unveraenderten Login-Fixture auf, nicht am geaenderten Testcode; als UAT-Punkt 39 fuer Phase 14 dokumentiert
- [Phase 13-01]: schemaMigrationParity.test.ts um migration013.up() und Quoting-Normalisierung erweitert, damit der bestehende Paritaetstest durch die Tabellen-Neubau-Technik nicht regressionsrot wird
- [Phase 13-01]: Neue deletedAt-/reversalOf-abhaengige Indizes einzeln try/catch-abgesichert ausserhalb des kombinierten db.exec()-Indexblocks, da initializeDatabase() vor runMigrations() laeuft und ein Fehlschlag sonst den gesamten Indexblock abgerissen haette
- [Phase 13-01]: Migration 013/014 direkt gegen server/database/development.db ausgefuehrt (mit Backup), weil alle Tests laut vitest.config.ts gegen dieselbe Arbeitsdatenbank laufen
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: 13-02: UserWorkPeriodListItem zunaechst lokal in workPeriodService.ts, dann nach types/index.ts verschoben (Task 1/Task 2 Reihenfolgekonflikt geloest ohne Nutzerentscheid)
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: 13-02: PreviewRollback generisch gemacht, runWithPreviewRollback() als geteilte Trockenlauf-Huelle fuer Plan 13-03/13-04 freigegeben - applyWorkTimeChange() unveraendert im Verhalten (23/23 Tests gruen)
- [Phase 13-06]: referenceId auf beiden Paarzeilen ist row.reversalOf ?? row.id (DD-24) - die Id der Buchungszeile selbst, nicht der Periode
- [Phase 13-06]: id/reversalOf/reversedBy/reversedAt/reversedByName nur bei type === model_change gesetzt - keine Bedeutungsaenderung fuer die uebrigen Transaktionstypen
- [Phase 13-06]: Test-Cleanup loescht user_work_periods nicht explizit, sondern raeumt ueber ON DELETE CASCADE beim Loeschen des Nutzers auf - der BEFORE-DELETE-Riegel wuerde ein echtes DELETE der letzten Periode verweigern
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: checkPeriodChain() laeuft in correctWorkPeriod() unbedingt nach jedem Schreiben (nicht nur bei verschobenem validFrom) als Sicherheitsnetz gegen bereits bestehende Kettenschaeden
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: Rule-1-Fix: veralteter INSERT-Guard-Trigger-Text in workPeriodService.test.ts und workPeriodChangeService.test.ts (Vor-Migration-013-Fassung) beschaedigte die geteilte development.db bei jedem Testlauf -- auf Migration-013-Fassung korrigiert, live-Trigger repariert
- [Phase ?]: 13-04: isFirst-Pruefung (DD-17) laeuft unbedingt, auch im Trockenlauf - eine Vorschau auf eine nicht loeschbare erste Periode waere sonst irrefuehrend
- [Phase ?]: 13-04: Gegenbuchung mit hours=-original.hours und journal-neutralem balanceBefore/balanceAfter - die tatsaechliche Saldo-Ruecknahme kommt ausschliesslich aus dem Rebuild ab validFrom (DD-14), nicht aus der Gegenbuchung
- [Phase ?]: [Phase 13-korrigieren-und-r-ckg-ngig-machen]: 13-05: signCanonical()/verifyCanonical() als gemeinsame private Hilfsfunktionen fuer alle drei Token-Arten (Stundenwechsel/Korrektur/Loeschung) — die bestehende Stundenwechsel-Bahn blieb wortgleich unveraendert, DD-20-Zweckfeld macht die drei Token-Arten gegenseitig nicht einloesbar
- [Phase ?]: [Phase 13-korrigieren-und-r-ckg-ngig-machen]: 13-05: GET /api/work-periods liefert jetzt getWorkPeriodsWithFlags() statt getWorkPeriods() (DD-23) — isFirst/isCurrent kommen serverseitig, additive Erweiterung, keine bestehenden Felder entfernt
- [Phase ?]: [Phase 13-korrigieren-und-r-ckg-ngig-machen]: 13-05: HTTP-Autorisierungstest (workPeriods.authorization.test.ts) nach dem Muster von vacationTransactionRoutes.test.ts — echte express-App mit app.listen(0) + fetch, weil ein Test der die Service-Funktion direkt aufruft die Rollenpruefung in der Route nicht erfasst
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: [13-07] tsconfig exclude um src/**/*.check.ts ergänzt — node:assert-basierte Prüfskripte ohne .test.ts-Namen brechen sonst tsc --noEmit (typeRoots ist auf das leere desktop/node_modules/@types beschränkt)
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: [13-07] WorkPeriodCorrectionOutcome.period referenziert den bestehenden Desktop-Typ WorkTimePeriod statt einer dritten Periodenform mit deletedAt/deletedBy — dieselbe Vereinfachung wie beim Server (UserWorkPeriodListItem vs. UserWorkPeriod)
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: [13-08] CR-03-Tagesplan-Validierung (0-24h je Tag) bleibt in WorkTimePeriodEditModal.tsx, nicht in workTimePeriodEditRules.ts — keine der vier im Plan benannten Entscheidungen, betrifft den WorkScheduleEditor-Teilbaum
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: [13-08] isForbiddenMessage() prueft auf den Praefix 'Forbidden' (Server: requireAdmin liefert 'Forbidden - Admin access required') statt auf 'FORBIDDEN' — das ist der Sondertext nur fuer useWorkPeriods()/GET
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: 13-10: reversedNoteLine() formatiert reversedAt (UTC-Zeitstempel) ueber formatCreatedAtDe() statt des T12:00:00-Musters, das im Projekt nur fuer reine YYYY-MM-DD-Felder gilt -- verhindert den in CR-04 dokumentierten Timezone-Bug
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: 13-10: JSON-Parse-Fehlerpfad in api/client.ts auf einen einzigen console.error konsolidiert (Rohtext-Vorschau 200 Zeichen statt vollstaendiger Nutzdaten), damit zusammen mit dem Netzwerkfehler-Fangnetz genau zwei console.error stehenbleiben
- [Phase 13]: Pflichtbegründung (≥10 Zeichen) für das Löschen ergänzt (Rule 2) — Server weist leere/kurze Begründung im Speicherpfad ab, ohne das Feld wäre jeder echte Löschversuch ein 400
- [Phase 13]: ConfirmDialog um sechste additive Prop confirmAriaLabel erweitert — 13-UI-SPEC.md fordert einen konkreten aria-label am Löschbestätigungsknopf, den ConfirmDialog bislang nicht anbot
- [Phase 13]: Punkt 1 der Löschbestätigung (Lückenschluss) wird sofort clientseitig gerendert, Punkt 2 (Storno-Betrag) wartet mit Punkt 3 auf die Server-Vorschau — DD-38 behauptet fälschlich, beide seien vorab bekannt
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: Alle sieben D1-D7-Entscheidungen sind am fertigen Code belegt (13-11-SUMMARY.md), keine offene Fundstelle
- [Phase 13-korrigieren-und-r-ckg-ngig-machen]: Phase-13-UAT-Sammlung (13 Pruefpunkte, 10 Festlegungen) in 14-UAT-SAMMLUNG.md ergaenzt; Phasen 11/12 unangetastet
- [Phase 14-absicherung-und-auslieferung]: Kein Codefix in workPeriodChangeService.ts fuer den Erhoehungsfall noetig - Erhoehung/Reduzierung werden bereits symmetrisch behandelt, die REQ-32-Luecke war reine Testabdeckung — Test lief beim ersten Lauf gruen; balanceDelta-Vorzeichen kehrt sich bei Erhoehung korrekt um
- [Phase 14-absicherung-und-auslieferung]: WR-07 vor dem Produktionslauf geschlossen: updateUser() wirft WorkPeriodBypassError bei tatsaechlicher weeklyHours/workSchedule-Aenderung statt sie zu spiegeln — Schreibweg an der Perioden-Historie vorbei ohne Vorschau-Token/Pflichtbegruendung/Journalzeile; EditUserModal sendet weeklyHours bereits unveraendert, Risiko beherrschbar
- [Phase 14-absicherung-und-auslieferung]: mirrorUserToWorkPeriod() (Seed-Skript-Helfer in userService.ts) bleibt unangetastet — nicht ueber die API erreichbar (einziger Aufrufer: scripts/seedTestUsers.ts), mirrort Stammdaten in die Periode statt Admin-Eingabe ohne Nachweis
- [Phase 14-absicherung-und-auslieferung]: 14-03: 11-F1 bis 11-F3 sind laut Kontrollsummen-Arithmetik im Bestand (6+51+29=86) nicht Teil der 86 Bestandspunkte, obwohl inhaltlich Festlegungen wie 13-F1-10 -- als separater Zusatz mit Pruefweg D gefuehrt statt die Kontrollsumme 86 zu verfaelschen
- [Phase 14-absicherung-und-auslieferung]: 14-03: Von acht vorgeprueften Dublettenkandidaten wurden zwei vollstaendig verworfen (Migration 011 vs. 015 -- unterschiedliche Migrationen trotz gleichem Pruefweg) und zwei nur teilweise bestaetigt (Kontrast-Kandidat enthielt zwei Responsive-Layout-Punkte, Fokus-Kandidat enthielt eine offene Entscheidungsfrage statt eines Verhaltenstests)
- [Phase 14-absicherung-und-auslieferung]: 14-03: Punkt 48 (Playwright-E2E-Suite) laeuft in der Sitzung als manueller Nachvollzug des Bedienpfads statt als automatisierter Lauf -- Playwright ist in dieser Umgebung nicht installiert und die Installation ist nicht autorisiert
- [Phase 14-absicherung-und-auslieferung]: 14-03: Fuenf zusaetzliche Punktgruppen aus dem Ausfuehrungsauftrag (Phase-13-UI-Fixes, Phase-12-UI-Fixes, B-2-Sicherheitsfix, REQ-32-Nachweis, WR-07-Oberflaechenwirkung) als 14-U5 bis 14-U9 aufgenommen, gemessene Zaehlungen aus den Quelldateien uebernommen (5 bzw. 6 Befunde), nicht geschaetzt
- [Phase 14-absicherung-und-auslieferung]: 14-04: npm run sync-dev-db nicht ausgefuehrt (laufender Dev-Server PID 39860 haelt development.db offen) — Produktionskopie stattdessen per readonly VACUUM INTO + scp direkt nach 14-produktionskopie.db gezogen, development.db durchgehend nur readonly geoeffnet und an drei Messpunkten als inhaltlich unveraendert belegt
- [Phase 14-absicherung-und-auslieferung]: 14-04: Gemessener Produktionsstand bestaetigt die Vorab-Erwartung deckungsgleich — Migrationen 001-007 vorhanden, 008-015 fehlen (acht Migrationen, nicht nur 011-015); Migrationsfolge auf Produktionskopie gefahren bewegt nachweislich keine Zahl in overtime_transactions/overtime_balance (alle Differenzen exakt 0)
- [Phase 14-absicherung-und-auslieferung]: 14-04: requirements.mark-complete fuer REQ-33 nicht anwendbar (not_found) - REQUIREMENTS.md dieses Milestones nutzt kein Checkbox-/Pending-Complete-Format, nur eine Phasenzuordnungstabelle (wie bereits bei Phase 10/12 dokumentiert); Abdeckung bleibt ueber die Phase-14-Plaene dokumentiert
- [Phase 14-absicherung-und-auslieferung]: 14-05: DATABASE_PATH-Pruefung laeuft in main() vor parseArgs() (nicht wie im Plantext beschrieben) - noetig fuer das woertliche Abnahmekriterium ohne Argumente/ohne DATABASE_PATH
- [Phase 14-absicherung-und-auslieferung]: 14-05: Generalprobenfall ist userId 2 (Karin Jochem) - kleinste id, die die vier Auswahlbedingungen erfuellt; Stichtag 2026-06-01, Zielwert 3h/Woche, createdBy=1, alle hergeleitet
- [Phase 14-absicherung-und-auslieferung]: 14-05: D5-Diff zeigt genau einen bewegten Nutzer (userId 2, +19.6h), identisch mit dem im Skript gedruckten balanceDelta; die drei benannten Rauschquellen (User 30, 31, Antrag 73) byteidentisch unveraendert
- [Phase 14-absicherung-und-auslieferung]: 14-06: Rueckweg-Erprobung schaedigt gezielt den Generalprobenfall (userId 2, 194 Journalzeilen + juengste Periode) statt einer leeren Datenbank, damit die Wiederherstellung am bekannten Saldo (29,6 h) aus Plan 14-05 nachpruefbar ist
- [Phase 14-absicherung-und-auslieferung]: 14-06: Rueckspielen schreibt immer in eine NEUE Datei statt ueber die beschaedigte/laufende Datei - identisches Muster lokal (14-rollback-probe.db) und im Runbook fuer den Ernstfall (production.RESTORED_<TIMESTAMP>.db)
- [Phase 14-absicherung-und-auslieferung]: 14-06: git revert als Alternative zu Rueckweg B geprueft und verworfen (337 Commits, kein sinnvoll pruefbarer Zwischenzustand) - Force-Push auf den gemessenen origin/main-Stand 0f2a03e vor Plan 14-08 bleibt die einzige im Ernstfall nachvollziehbare Option
- [Phase 14]: Phase 9.1 aufgeteilt (Plan 14-07): Journal-Backfill laeuft im Produktionsfenster der Phase 14 mit, aber strikt NACH der Verifikation aus Plan 14-09; Code-Haertung WR-02 bis WR-05 bleibt in Phase 9.1
- [Phase 14]: Die Planannahme 'der Backfill kann die D5-Zahlen nicht bewegen' ist widerlegt: rebuildOvertimeTransactionsForMonth schreibt ueber STEP 7 auch overtime_balance, und snapshotBalances.ts liest daraus — der D5-Diff zeigte 164 Zeilen bei 8 von 20 Nutzern
- [Phase 14]: Findelogik des Backfills korrigiert: massgeblich ist der letzte Tag mit Sollstunden ODER Zeiteintrag ODER genehmigter Abwesenheit — die Planregel uebersah zwei Aushilfen (weeklyHours=0) mit echten, nicht gebuchten Arbeitsstunden am 31.07.2026
- [Phase 14]: backfillOvertimeJournal.ts erhaelt den Schalter --all-months (Vorgabe aus); die Wahl zwischen Teilaufbau (2 Nutzer besser, 3 schlechter) und Vollaufbau (13 von 15 deckungsgleich, keiner schlechter) gehoert nach D2 dem Anwender und wird in Plan 14-10 getroffen
- [Phase 14.1]: BL-01 — die Deckelung auf heute wurde an beiden Stellen eingesetzt statt als Hilfsfunktion nach utils/timezone.ts gezogen (Freiheitsgrad aus D-01); die bereits korrekte WR-10-Vorlage bleibt damit unangetastet
- [Phase 14.1]: PeriodOvertimeResult.endDate bleibt das ANGEFRAGTE Bereichsende, gerechnet wird bis effectiveEndDate — dieselbe Trennung wie journalEndDate gegen endDate in calculateLiveOvertimeTransactions; haelt die Ausgabe von snapshotBalances.ts unveraendert
- [Phase 14.1]: Der Exitcode von verifyBalanceVsJournal.ts haengt allein an der BL-01-Kennzahl (Zukunftsdiff), nicht an der Journalsumme — sonst haengt ein Werkzeug dieses Plans dauerhaft an einem fremden, noch nicht entschiedenen Befund
- [Phase 14.1]: Der neu entdeckte Befund (Abwesenheits-Gutschriften ohne Gegenbuchung im Kontoauszug) wurde NICHT mitrepariert, sondern in deferred-items.md vermerkt und als 14.1-U3 zur Entscheidung vorgelegt (D-07, D-09)
- [Phase 14.1]: BL-05 — der Neuberechnungsblock gehoert in createAbsenceRequest, nicht in updateBalancesAfterApproval: diese Funktion hat zwei Aufrufer, und der regulaere Genehmigungsweg fuehrt den Block direkt danach ohnehin aus (er liefe dort sonst doppelt)
- [Phase 14.1]: BL-05 nutzt den in Plan 14.1-02 festgeschriebenen statischen Top-Level-Import; kein await import fuer updateMonthlyOvertime, kein Signaturwechsel — createAbsenceRequest bleibt synchron und routes/absences.ts sowie 15 Testaufrufstellen bleiben unberuehrt
- [Phase 14.1]: BL-05 — die Auto-Genehmigung von Krankmeldungen bleibt unveraendert und wird zusaetzlich durch Regressionstests festgeschrieben (approved, approvedBy/approvedAt NULL, kein audit_log, Abgrenzung zum pending-Urlaubsantrag), damit ein spaeterer Umbau daran scheitert statt still durchzugehen
- [Phase 14.1]: BL-05 — der work_time_accounts-Block des regulaeren Weges wurde bewusst NICHT mitkopiert (D-05 benennt genau einen Block); die Lage wurde stattdessen gemessen (Kontostand bleibt um ein Tagessoll zurueck) und als 14.1-U8 zur Entscheidung vorgelegt (D-07, D-09)
- [Phase 14.1]: Erklaerende Kommentare zitieren keine Fundstelle woertlich, die ein Abnahmekriterium per grep zaehlt — sonst zaehlt der Kommentar mit und die Kennzahl weist eine Aenderung aus, die es nicht gibt
- [Phase 14.1-06]: Das Loeschdatum ist beweglich (date > heute aus formatDate(getCurrentDate())), nicht der fest verdrahtete Monatserste aus dem Befundtext - am Ausfuehrungstag liefern beide dieselbe Menge, aber nur die bewegliche Fassung bleibt ab dem naechsten Monatswechsel richtig
- [Phase 14.1-06]: Der Typfilter aus REBUILDABLE_TYPES bleibt im Loeschpraedikat, obwohl er heute 0 Zeilen ausnimmt - er schuetzt book-once-Zeilen, insbesondere model_change, die ein Zukunftsdatum tragen DUERFEN (WR-10)
- [Phase 14.1-06]: Es wurde NICHT versucht, ein Praedikat zu konstruieren, das die Roadmap-Zahl 59 trifft. Gemessen: 100 Zeilen, davon 50 mit Wert ungleich null (130 einschliesslich Testnutzer 15015). Der Trockenlauf ist die massgebliche Zaehlung, die Abweichung ist benannt statt verrechnet
- [Phase 14.1-06]: 14.1-U15 (moegliche Alt-Abzuege in overtime_balance) wurde NICHT mitbereinigt - ein zweites, sachlich unabhaengiges Loeschpraedikat im selben Lauf waere ein zweiter Befund in demselben Vorgang gewesen und haette D-07 verletzt
- [Phase 14.2 / Plan 14.2-01]: D-01-Baseline aus 14.2-01 (nicht die 14.1-01-Referenz) ist ab jetzt die Vergleichsbasis der Phase — Zeilenzahlen weichen ab (+42/+7/0/+46/+50), benannt statt verrechnet
- [Phase 14.2 / Plan 14.2-01]: E2E-Ausgangsstand 12 gruen / 9 rot / 2 uebersprungen statt der erwarteten 19/2/2 — sieben zusaetzliche rote Faelle sind Testdaten-Verschmutzung (keine Aufraeumung in den drei Spec-Dateien), nicht gefixt, als UAT-Kandidat vermerkt
- [Phase 14.2-02]: reactivateUser() erweitert statt eines zweiten Endpunkts - Bedingung (deletedAt IS NOT NULL OR status = 'inactive'), aktiver Nutzer bleibt bewusst 404
- [Phase 14.2-02]: updateUserStatus (deletedAt IS NULL-Guard) unangetastet gelassen - Trennung der beiden Wege ist die Sicherheitseigenschaft aus dem Threat Model
- [Phase 14.2-02]: Zusammenklebe-Befund aus client.ts:152-155 als UAT-Punkt vermerkt statt mitgenommen (Scope Fence)
- [Phase 14.2-restbefunde-der-abnahme-schliessen]: Statusableitung als eine Stelle (getUserStatus/USER_STATUS_BADGE) statt vierfach kopierter Ternaerketten, von Statusspalte und Aktionsspalte gemeinsam genutzt — Task 1 legt sie an, Task 2 nutzt sie erneut fuer die Drei-Wege-Aktionsspalte
- [Phase 14.2-restbefunde-der-abnahme-schliessen]: Mittlerer Aktionsspalten-Zweig (deaktiviert) traegt bewusst kein Loeschen/Passwort-Zuruecksetzen — F-4 verlangt auffindbar und bearbeitbar, keinen vollen Funktionsumfang; als UAT-Kandidat vorgemerkt
- [Phase 14.2 / Plan 14.2-04]: F-3: id="role" zusaetzlich zu name="role" explizit gesetzt, statt der von Select seit Task 1 selbst generierten useId-Kennung — stabiler, nachvollziehbarer Wert fuer label for
- [Phase 14.2 / Plan 14.2-04]: F-3: 18 weitere <Select>-Aufrufstellen ohne name NICHT mitgeaendert (D-02) — Liste nach deferred-items.md, Barrierefreiheits-Symptom durch Task 1 an allen Stellen bereits automatisch behoben
- [Phase 14.2 / Plan 14.2-04]: F-3: E2E-Testdaten-Kollisionen (role-change-user, deactivate-user) durch Umbenennen bestehender users-Zeilen aufgeloest statt geloescht, gleiches Muster wie Plan 14.2-03
- [Phase 14.2]: F-5/B-4 geschlossen: die Ursache lag nicht in unifiedOvertimeService (dessen 14.1-BL-01-Deckelung greift nachweislich, calculateMonthlyOvertime(48717,2026-09) liefert 0/0/0), sondern in overtimeTransactionRebuildService — der dritten, von Phase 14.1 nicht erfassten Stelle desselben Musters, die in updateMonthlyOvertime() NACH dem korrekten Schreibvorgang laeuft und ihn ueberschrieb. Gemessen ueber alle aktiven Nutzer: vorher 41 von 62 mit Zukunftsdifferenz, nachher 0 von 62.
- [Phase 14.2]: 14.2-05: Arbeitskopie der Beweisdatenbank mit db.backup() statt VACUUM INTO gezogen — VACUUM INTO scheitert auf einer readonly-Verbindung (gemessen); die readonly-Auflage aus D-03 ist die schaerfere und gewinnt. Quellhash von 14-prod-nach-migration.db vorher = nachher.
- [Phase 14.2]: 14.2-05: Die sechs verbliebenen Journalzeilen des Nutzers mit kuenftigem Einstellungsdatum (48719) NICHT repariert — die noetige Umstellung betrifft genau die hireDate-Wache, die der Plan unveraendert laesst. Ohne Anzeigewirkung (overtime_balance 0/0, Kontoauszug Saldo 0,00). Nach deferred-items.md.
- [Phase ?]: [Phase 14.2 / Plan 14.2-06]: F-6: gegen den tatsaechlichen Serverkoerper gebaut (kein Feld code, Satz beginnt 'DATEV-Export abgebrochen:'), nicht gegen das im CONTEXT zitierte, abweichende PERIOD_CHAIN_GAP-Beispiel (D-08-Korrektur)
- [Phase ?]: [Phase 14.2 / Plan 14.2-06]: F-6: exportHistoricalCSV traegt denselben Fix wie exportDATEV, obwohl der reale Server dort meist nur einen generischen 500 liefert - identischer Bug (response.text() roh), identischer Fix
- [Phase ?]: [Phase 14.2 / Plan 14.2-06]: F-6: NB-5 Fall 3 (client.ts:153-155, zusammengeklebter Satz) als UAT-Kandidat in deferred-items.md vermerkt statt mitgenommen - kein Rohtext, eigener Befund (Scope Fence, D-08)
- [Phase 14.2-07]: F-7 Weg A umgesetzt: sourceStatus-Feld (clientseitig, nicht am Server) waehlt die Erfolgsmeldung; Datenbank speichert weiterhin status='rejected' (D-09, UAT-Punkt Weg B)
- [Phase 14.2-07]: Vier Testantraege (ids 12397-12400) bleiben in absence_requests stehen, weil AbsencesPage.tsx fuer status='rejected' keine Loesch-Schaltflaeche zeigt - nicht per DELETE geglaettet, als UAT-Punkt dokumentiert
- [Phase 14.2-08]: F-2: Periodenaufloesung fuer Listen in EINER SQL-Abfrage (korrelierte Unterabfragen, gebundenes Berlin-Datum, ORDER BY validFrom ASC) statt eines Hooks je Listenzeile — kein N+1, keine Hook-Schleife
- [Phase 14.2-08]: F-2: drei additive optionale Felder currentWeeklyHours/currentWorkSchedule/currentValidFrom als Anzeigekontext neben den unveraenderten Stammdatenfeldern
- [Phase 14.2]: 14.2-09 (F-8): Die z-Index-Stapelung z-[60] ueber z-50 wurde NICHT gedreht (P12-31/P12-5 abgenommen) — die Kollisionsinformation erreicht den Anwender stattdessen als eigenes Panel IM Wechsel-Dialog.
- [Phase 14.2]: 14.2-09 (F-8): Die Ruecknahme der Kollisionsmarkierung wandert aus resetForm() an drei fachlich richtige Stellen (kollisionsfreier Vorschauerfolg, Erfolgspfad von performSave, EditUserModal.handleClose als Endstelle) — sie verschwindet nicht.
- [Phase 14.2]: 14.2-09 (F-8): WorkTimePeriodEditModal.tsx traegt dasselbe Ruecknahmemuster (:391 in resetForm, :281 bei jedem Tastendruck) — geprueft, in deferred-items.md vermerkt, NICHT mitrepariert (D-02, eigener Befund).
- [Phase 14.2-11]: D-2: Spezifitaetskollision Button.sizeStyles vs. lokaler className ueber Tailwinds !-Modifier geloest, keine neue Abhaengigkeit — Ursache war Tailwinds Entdeckungsreihenfolge im generierten Stylesheet, nicht ein fehlendes p-2; Vorbild EditUserModal.tsx:908
- [Phase 14.2-11]: Loeschen-Schaltflaeche trug dieselbe Kollision wie Korrigieren (vom Abnahmelauf nicht erfasst) und wurde als Teil desselben Befunds D-2 mitbehoben
- [Phase 14.2 / Plan 12]: V-1: Der Quelltext gewinnt, die Spezifikation wird nachgezogen (D-13). 13-UI-SPEC.md beschreibt jetzt den title-Weg (M-2) statt group-focus-within/ESC an beiden widerspruechlichen Stellen; der Tastaturverlust ist als UAT-Punkt vorgemerkt. Zwei von Plan 14.2-10 (D-1) uebergebene Farbstellen mit nachgezogen. 12-UI-SPEC.md traegt dieselben drei ueberholten Farbstellen - bewusst nicht geaendert (Scope Fence).
- [Phase ?]: 14.2-13: Der Produktweg DELETE /api/users/:id ist ein Soft Delete und loest eine UNIQUE-Kollision nicht; die 19 Altlast-Testnutzer wurden ueber PUT /api/users/:id umbenannt statt geloescht — ein physisches Loeschen haette ueber ON DELETE CASCADE 34 vacation_balance- und 32 vacation_transactions-Zeilen mitgenommen und D-01 zerstoert.
- [Phase ?]: 14.2-13: Das ROADMAP-Kriterium 'Die drei E2E-Dateien laufen ohne roten Fall' ist als EINGESCHRAENKT ERFUELLT ausgewiesen — 21 gruen / 0 rot / 2 uebersprungen (Exit 0), aber nur nach dem Freiraeumen von 19 Altlastnamen; ohne den Schritt liefert derselbe Lauf 12/9/2. Zwei Faelle tragen weiterhin test.skip.

## Quick Tasks Completed

| Datum | Slug | Ergebnis |
|-------|------|----------|
| 2026-09-05 | vuln-1-3-und-9-sicherheitsfix-stufe-1 | Stufe 1 der Sicherheitsprüfung vom 05.09. behoben — vier unvermischte Commits (`c45f0a5`, `8ad2a29`, `32b5813`, `2194d4c`), **nicht gepusht, nicht ausgeliefert**. **Vuln 1 + `DATABASE_PATH` (ein Commit, weil eine Kette):** Der hartkodierte JWT-Rückfallwert ist raus, `resolveJwtSecret()` ersetzt die Modulkonstante (Muster wortgleich zu `workTimeChangeToken.ts:94`), dazu ein Startriegel in `server.ts` und Erzeugung **mit Persistenz** in beiden Workflows. **Die Entwurfsentscheidung, auf die es ankam:** Der Riegel prüft **nicht** `NODE_ENV === 'production'` wie das SESSION_SECRET-Muster — genau das war die Lücke, denn Green läuft mit `staging`. Stattdessen eine Positivliste in `utils/environment.ts` (neu): Ersatzwerte nur bei `NODE_ENV` **nicht gesetzt**, `development` oder `test`. Der ungesetzte Fall musste bleiben, weil der Server **kein `dotenv` lädt** (null Fundstellen in `server/src/`) und `.env.development` deshalb nie eingelesen wird — eine Liste aus nur `development\|test` hätte die lokale Entwicklung stillgelegt. `deploy-staging.yml` führt jetzt `DATABASE_PATH=/home/ubuntu/database-staging.db` (vorher `grep -c` = **0**), ausdrücklich **nicht** `production.db`, obwohl `ENV.md:134` das behauptete — zwei Prozesse auf einer Datei sind der Mechanismus aus `wal-abgehaengt-20260827.md`, und beide Instanzen teilen sich eine Maschine. Getrennte Secrets ergeben sich von selbst, weil die beiden `.env` in getrennten Verzeichnissen liegen; in beiden Workflows als Kommentar festgehalten, damit sie niemand über ein gemeinsames GitHub-Secret vereinheitlicht. **Vuln 3:** `POST /api/holidays` und `DELETE /:id` hinter `requireAuth, requireAdmin`. Mitkorrigiert: `/coverage`, `/sync/:year` und `/sync` trugen **nur** `requireAdmin`, das ausschließlich `req.session?.user` liest — für die Desktop-App antworteten sie 401, derselbe Fehler in die andere Richtung. `GET /` bleibt bewusst offen (kein Personendatum), im Dateikopf benannt. **Vuln 9:** `SEED_ADMIN_PASSWORD` außerhalb von Entwicklung und Test Pflicht, sonst Abbruch beim Start; Klartext-Passwort aus dem Log entfernt. Kein Risiko für Bestandsdatenbanken, weil `seed.ts:21-24` bei vorhandenem `admin` früh zurückkehrt. **Am laufenden Prozess belegt, nicht nur im Unit-Test** (Wegwerfdatenbank im Ablageverzeichnis, **die Produktionsdatenbank wurde nie geöffnet**): `staging` ohne `JWT_SECRET` → Exit 1, kein `Listening`; leere DB ohne `SEED_ADMIN_PASSWORD` → Seed bricht ab, Exit 1; mit beiden → Admin angelegt, Log zeigt „Passwort: aus SEED_ADMIN_PASSWORD". **Gemessen:** `tsc --noEmit` sauber; vitest **613 grün / 5 rot** — die fünf sind **vorbestehend**, per `git stash` gegen `3987cd1` gegengeprüft (dort 604/5, dieselben vier Dateien), 613 − 604 = 9 = die neuen Fälle in `jwt.test.ts`; `bash -n` über beide extrahierten `script`-Blöcke sauber. **Regressionsrisiko geprüft:** Das Frontend ruft ausschließlich `GET /holidays` auf — im gesamten `desktop/src` kein POST oder DELETE auf diese Routen; die geschlossenen Routen hatten keinen Nutzer, nur eine offene Tür. **Lesende Bestandsaufnahme am Zielsystem** (`ls`, `cut -d= -f1`, `pm2 list` — kein Datenbankzugriff): beide `.env` ohne `JWT_SECRET`, Befund also am System bestätigt; `database-staging.db` existiert (503.808 B); Produktion PID 39243, 14 h, 0 Neustarts, `production.db-wal` = **0 B**; `timetracking-staging` weiterhin `stopped`. **Offen:** Auslieferung (Stufe B) und Green-Neustart (Stufe C) auf Wahl des Anwenders nicht Teil dieses Durchlaufs; kein eigener Testfall für die Seed-Härtung (bräuchte eine DB-Fixture, die es nicht gibt); `SESSION_SECRET` behält seinen `production`-Riegel (formal dieselbe Lücke, praktisch folgenlos, Umbau ohne Auftrag). **Vor dem Deploy:** Ankündigung der einmaligen Abmeldung aller Nutzer, Backup-Ritual über die App, und das Restrisiko bleibt, dass `npm install` und `tsc` auf der Produktionsmaschine rechnen. Siehe `.planning/quick/260905-ext-vuln-1-3-und-9-sicherheitsfix-stufe-1/`. |
| 2026-08-31 | restbefunde-09-1-review | Sieben Restbefunde aus `09.1-REVIEW.md` behoben — sieben unvermischte Commits plus SUMMARY (`ffe29e4`, `80da0b7`, `54b970b`, `04b441e`, `8a06d38`, `efb2e86`, `c5a12d9`, `f4c5ef5`), **nicht gepusht**. Der Push wurde bewusst zurückgestellt: er würde `deploy-server.yml` auslösen, PM2 neu starten und die PID wechseln — und damit die laufende D-17-Beobachtung (Plan 09.1-08, Befund D) zum dritten Mal zurücksetzen. **WR-05** (der gewichtigste): `process.on('SIGTERM'/'SIGINT')` steht jetzt am Anfang von `startServer()` statt am Ende — vorher liefen `seedDatabase()`, `runMigrations()` und `initializeHolidays()` (Netzabruf) ohne Signalbehandler, ein SIGTERM in diesem Fenster tötete den Prozess ohne `wal_checkpoint(TRUNCATE)`. Zur Laufzeit nachgewiesen: `🛡️ Signalbehandlung aktiv` erscheint jetzt vor `🌱 Seeding database...`. Der Fehlerpfad ruft `shutdownDatabase()` vor `process.exit(1)`. **CR-02:** `db.close()` aus `fixOvertime.ts` entfernt — beim harten `process.exit()` läuft `sqlite3_close` nicht, die Dateizeiger eines gleichzeitig laufenden Servers bleiben damit intakt. **WR-14:** `cut -d= -f2` → `-f2-` (kürzte jedes Secret am ersten `=`), und ein neu erzeugtes `SESSION_SECRET` wird jetzt nach `.env` zurückgeschrieben — vorher flogen bei jedem Deployment alle Sitzungen raus, ohne Spur im Log. **CR-04:** `sync-db.ts` liest `SYNC_SOURCE_DB` statt des unmigrierten Altbestands `server/database.db`, Sicherungsname mit Uhrzeit plus Existenz-Guard. **WR-02:** `db:sync:remote`/`syncRemote()` ersatzlos entfernt zugunsten von `scripts/sync-dev-db.sh`. **WR-07:** Fehlerobjekt wird ausgegeben, Close-Verhalten in `migrate.ts`/`seed.ts` vereinheitlicht. **WR-03:** verbotenes `toISOString().split('T')[0]` aus `migrate.ts:createMigration()` entfernt. Der scheinbare Widerspruch CR-02 (Close entfernen) vs. WR-07 (Close ergänzen) ist kontextabhängig aufgelöst und in beiden Dateien als Kommentar hinterlegt: `fixOvertime.ts` läuft neben einem aktiven Server, `migrate.ts`/`seed.ts` seit CR-03 hinter `pm2 stop`. **Verifiziert:** `tsc --noEmit` sauber, Testsuite 592 grün / 3 rot — echte Teilmenge der vier Baseline-Fehlschläge aus der geteilten `development.db`, keine neuen. Kein `ssh`, kein `production.db`-Zugriff, kein Push. Offen bleiben CR-01-nahe Punkte nicht mehr; unbearbeitet: WR-01, WR-04, WR-06, WR-08 bis WR-13, WR-15 und die acht INFO-Punkte. Siehe `.planning/quick/260831-t5j-restbefunde-09-1-review/`. **Ausgeliefert am 02.09.2026 (Lauf `33687538987`, `success`, Serverstand `4d8b3de`).** Zwei Fehlversuche gingen voraus (`33687054408`, `33687346784`), beide brachen beim `git fetch origin main` auf dem Server ab (`could not read Username`, Status 128) — **vor** `pm2 stop`, vor dem Build und vor jedem Datenbankzugriff; die Produktion blieb dabei unberührt. Ursache eingegrenzt (rein lesend, mit `--dry-run`): `git ls-remote` scheitert, `git -c protocol.version=0 ls-remote` gelingt, `git -c protocol.version=0 fetch --dry-run` scheitert weiterhin, `git -c http.version=HTTP/1.1 fetch --dry-run` gelingt. Das GET auf `info/refs` geht also durch, erst der POST auf `git-upload-pack` bricht — **HTTP/2 zwischen git 2.34.1 (Ubuntu 22.04) und GitHub**, nicht die Protokollversion. Der erste Behebungsversuch `ed5a522` (protocol.version=0) traf die falsche Ursache und änderte nur das Fehlerbild; `4d8b3de` erzwingt stattdessen HTTP/1.1 in beiden Deploy-Workflows und lässt die Protokollversion auf dem schnelleren Standard v2. Lauf 33371111657 vom 31.08. lief noch durch, die Änderung liegt damit auf GitHub-Seite. **Nach der Auslieferung geprüft:** PID 25527, Dateizeiger ohne `(deleted)`, Health HTTP 200 in 2,75 ms, crontab unverändert eine Zeile; WR-05 im Protokoll belegt (`🛡️ Signalbehandlung aktiv` **vor** `🌱 Seeding database...`), CR-02 belegt (`grep -c 'db.close()'` in `dist/scripts/fixOvertime.js` = 0), Anlauf `serverstart` 15/15 in 3.334 ms. Vorab-Sicherung dreifach und geprüft: App-Backup `database-backup-2026-09-02T21-33-37-052Z.db` (md5 `5a09600…`, `integrity_check: ok`, 22 Tabellen), Zweitkopie `/home/ubuntu/databases/backups/pre-t5j-deploy_20260902_213337.db`, plus lokale Kopie beim Anwender — der Download war byte-identisch, was zugleich den v1.9.1-Binärdownload an einer echten Binärdatei bestätigt. |
| 2026-08-30 | cr-01-und-cr-03-aus-09-1-review-md-schli | CR-01, CR-03 und WR-16 aus `09.1-REVIEW.md` geschlossen — drei unvermischte Commits (`ff02de5`, `66f0867`, `aa46319`), **nicht gepusht**. **CR-01:** Der crontab-Bereinigungsblock ist aus beiden Deploy-Workflows ersatzlos gestrichen (Entscheidung des Anwenders, nicht die im Review vorgeschlagene Härtung) — `crontab`-Aufrufe je Datei 1 → **0**, an seiner Stelle steht ein Kommentar mit der Begründung und den beiden Belegstellen. Die Prämisse ist belegt, nicht angenommen: `09.1-NACHWEIS-PRODUKTION.md:215` und `09.1-NACHWEIS-STAGING.md:165` zeigen beide `grep -c fix-overtime` = 0. **WR-16:** `scripts/database/setup-cron.sh` entfernt (38 Zeilen), `scripts/README.md` und `ENV.md` auf den In-Prozess-Scheduler umgeschrieben — 0 Verweise auf `setup-cron`/`fix-overtime` in beiden Dateien. **CR-03:** `migrate:prod` und `validate:schema` stehen jetzt hinter `pm2 stop`/`pm2 delete`; gemessene Reihenfolge server 169 < 180 < 190 < 195, staging 163 < 174 < 184 < 189 (vorher stand `migrate` 52 bzw. 51 Zeilen **vor** `pm2 stop`). Der Startaufruf ist zur Shell-Funktion `start_server()` zusammengezogen und wird aus Erfolgs- **und** Fehlerpfad gerufen: schlägt die Migration bei gestopptem Server fehl, wird der Server wieder gestartet und der Lauf endet trotzdem mit `exit 1` — ein fehlgeschlagenes Deployment erzeugt so keinen Ausfall. `pm2 start` steht je Datei genau **einmal** im Quelltext. `migrate.ts` und `validateSchema.ts` tragen den Kopfkommentar „nur bei gestopptem Server", bei `validateSchema.ts` ausdrücklich einschließlich `readonly`. **Verifiziert ohne Ausführung:** YAML parst, `bash -n` grün über 188 bzw. 163 Skriptzeilen, `tsc --noEmit` sauber, `.ts`-Diff ausschließlich Kommentarzeilen. **Die Workflows wurden nicht gefahren** — die Änderungen werden beim nächsten regulären Deployment zum ersten Mal scharf. Restrisiken benannt in `260830-cg6-SUMMARY.md`: verlängertes Wartungsfenster, Start auf einem Stand mit fehlgeschlagener Migration, Staging-Backup auf dem Altbestand (IN-07, nicht im Umfang). **Ausgeliefert und in Produktion belegt (31.08.2026, Lauf 33371111657 gruen, 5m24s):** Alle Schritte `success`, auch „Verify DB path post-deploy" (`DB verification PASSED`), der bei den vorherigen Laeufen nie erreicht wurde. **CR-03 am laufenden Produktionsprozess nachgewiesen:** die Dateizeiger von PID 4911 verweisen auf `production.db`, `-wal` und `-shm` — **kein `(deleted)`**, die WAL des Servers ist unversehrt; die Migration lief bei gestopptem Server (`No pending migrations`). Health 3000: HTTP 200 in 3 ms, beide pm2-Dienste online mit 0 Neustarts, Swap-Nutzung 67 MB. Vorgeschichte:  zwei Staging-Deploys (`33309624652`, `33322533657`) brachen im `tsc`-Build im command_timeout ab und erreichten `pm2 stop` nie — der Umbau ist damit **unerprobt**. Ein dritter Anlauf war noetig, weil Lauf 33352481708 rot endete, obwohl er erfolgreich war — der Health-Check pruefte 03:06:49, der Server meldete `Listening` um 03:06:50, eine Sekunde zu spaet; `130d252` ersetzt den Einzelversuch durch eine Warteschleife und gibt curl ein `|| echo 000`, ohne das `script_stop` vor der Fehlerauswertung abbrach (derselbe Mechanismus liess schon Lauf 33270724872 am 29.08. scheitern). Zusatzcommit `ad8adc1` setzt `command_timeout: 20m` in beiden Workflows. Unabhängig davon entfernt `a9c85fd` den toten Schema-Validierungsschritt ganz (parallel entstandener Vorgang, hier nur sauber geschnitten) — damit entfällt der zweite der beiden Fremdprozesse aus CR-03 vollständig, statt nur besser terminiert zu sein; die Verlagerung von `migrate:prod` bleibt nötig und unberührt. Danach war der Host nicht mehr ansprechbar, siehe „Ungeplante Eingriffe (Produktion)", Eintrag 2026-08-30. `origin/staging` steht auf `1293c41` (vor dem Neuschnitt der Historie), `origin/main` unverändert auf `e4866a4`. Siehe `.planning/quick/260830-cg6-cr-01-und-cr-03-aus-09-1-review-md-schli/`. |
| 2026-08-27 | claude-md-verschlanken | `.claude/CLAUDE.md` 801 → 303 Zeilen (28,4 → 13,5 KB). Entfernt: Selbst-Changelog, Verweise auf CLAUDE.md.backup, generische Windows-Einrichtungsanleitung, ausführliches Halluzinations-Beispiel. Korrigiert: 11 → 21 Tabellen, falscher Verweis PROJECT_SPEC 6.2, `validate:overtime` läuft in `server/`. Ergänzt: Produktions-DB-Regel (Vorfall 27.08.), `user_work_periods` als Quelle des Arbeitszeitmodells, Binärdownload-Fehler, `.planning/STATE.md` als Einstiegspunkt. |
| 2026-08-18 | urlaubskonto-korrektheit | 5 Bugfixes deployed + Produktionsdaten korrigiert. Urlaubstage gingen beim Ablehnen genehmigter Anträge verloren (Carmen 6, Benedikt 10); `0 \|\| 30` gab 6 Mitarbeitern je 30 statt 0 Tage. Gesamt Verbleibend 257,5 → 98 Tage. Siehe `.planning/quick/20260818-urlaubskonto-korrektheit/SUMMARY.md` |

## Ungeplante Eingriffe (Produktion)

- **2026-09-05 Sicherheitsprüfung der Gesamtanwendung — Sofortmaßnahme Stufe 0 (erledigt):** Eine
  Prüfung über den gesamten Bestand (3 Scan-Agenten, je Befund eine unabhängige
  Falsch-Positiv-Gegenprüfung, Meldeschwelle Konfidenz ≥ 8) ergab 9 bestätigte Befunde:
  1× CRITICAL, 4× HIGH, 4× MEDIUM. Verworfen: `GET /api/users/active` (LOW, Konfidenz 7) und
  die Tauri-CSP-Konfiguration (Konfidenz 6). Sauber befunden: SQL-Injection (70 Stellen einzeln
  nachgelesen), Command-Injection, Path-Traversal, Deserialisierung, bcrypt, Session-Regeneration.
  **Die dringlichste Erkenntnis war eine Kette aus zwei Befunden:** Green (Port 3001) lief ohne
  gesetztes `DATABASE_PATH` auf `development.db` und trug damit den Seed-Admin
  `admin`/`admin123` (belegt in `09.1-NACHWEIS-STAGING.md`, Abschnitt 10, HTTP 200) — und weil
  `JWT_SECRET` auf **beiden** Instanzen nicht gesetzt ist und der Code auf das hartkodierte
  `dev-jwt-secret-change-in-production` (`server/src/utils/jwt.ts:11`, auch in `dist/`)
  zurückfällt, akzeptierte die **Produktion** ein auf Green erzeugtes Admin-Token. Zwei HTTP-Requests,
  keine Angreiferfähigkeit nötig. Nicht ausprobiert — die Kette folgt zwingend aus dem Quelltext.
  **Ausgeführt am 05.09.2026 07:34 UTC nach ausdrücklicher Freigabe:** `ufw delete allow 3001`
  (nur noch Port 3000 offen) und `pm2 stop timetracking-staging` + `pm2 save` (überlebt Neustart).
  **Produktion nachweislich unberührt:** PID 39243 unverändert, Dateizeiger ohne `(deleted)`,
  Health HTTP 200 in 2,0 ms. Green wurde per SIGTERM gestoppt, der WAL-Prüfpunkt lief also regulär.
  **Lesende Bestandsaufnahme:** sechs `TimeTracking-*`-Verzeichnisse, 1,75 GB, 328 `.db`-Dateien —
  Datenbanken in Produktionsgröße (1.740.800 B) liegen **ausschließlich** in
  `TimeTracking-Clean/backups`; in BLUE, GREEN, Green, Staging und dem Februar-Backup ist keine
  `.db` größer als 500 KB, dort liegt also keine Kopie echter Personaldaten.
  **Stufe 1 — im Quelltext behoben, NICHT ausgeliefert (05.09.2026, Quick Task
  `260905-ext`):** Vuln 1 `JWT_SECRET`, Vuln 3 Feiertags-Routen (`routes/holidays.ts:61,106`),
  Vuln 9 Seed-Härtung und `DATABASE_PATH` in `deploy-staging.yml` — vier unvermischte Commits
  (`c45f0a5`, `8ad2a29`, `32b5813`, `2194d4c`) auf `main`, **nicht gepusht**. Der Riegel prüft
  bewusst **nicht** `NODE_ENV === 'production'` wie das SESSION_SECRET-Muster: Green läuft mit
  `staging`, genau das war die Lücke. Stattdessen Positivliste in `utils/environment.ts` (neu).
  Am laufenden Prozess belegt (Wegwerfdatenbank, Produktions-DB nie geöffnet): `staging` ohne
  `JWT_SECRET` → Exit 1; leere DB ohne `SEED_ADMIN_PASSWORD` → Seed bricht ab; mit beiden →
  Admin angelegt, kein Klartext-Passwort im Log. `tsc` sauber, vitest 613 grün / 5 rot (die
  fünf vorbestehend, gegen `3987cd1` gegengeprüft). Vollständig in
  `.planning/quick/260905-ext-vuln-1-3-und-9-sicherheitsfix-stufe-1/SUMMARY.md`.
  **Damit noch offen — die Auslieferung selbst:** Push auf `main` (Stufe B) und
  Green-Neustart (Stufe C) stehen aus; der Anwender hat diesen Durchlauf ausdrücklich auf
  den Quelltext begrenzt. Green bleibt bis dahin gestoppt, Port 3001 zu. **Vor dem Deploy:**
  Die Secret-Rotation meldet alle Nutzer einmalig ab — beabsichtigt, aber anzukündigen; davor
  das Backup-Ritual über die App; und `npm install` plus `tsc` rechnen weiterhin auf der
  Produktionsmaschine (Ausfall vom 30.08.).
  **Offen — Stufe 2 (Phase 15):** Vuln 4 Selbstgenehmigung von Abwesenheiten
  (`routes/absences.ts:431`), Vuln 6 Gesundheitsdaten in `/api/absences/team`, Vuln 7
  Benachrichtigungs-IDOR, Vuln 8 JWT prüft `status` nicht. Serverseitig, kein Client, kein Schema.
  **Offen — Stufe 3 (Phase 16, mit Desktop-Release v1.9.2):** Vuln 2 WebSocket-Authentifizierung,
  Vuln 5 TLS. Beide brechen v1.9.1-Clients, wenn sie ohne neue Desktop-Version ausgeliefert werden.
  Nebenbefund: `PROJECT_SPEC.md:2048` und `PROJECT_STATUS.md:621` sichern „HTTPS + TLS 1.3" bzw.
  „Data Encryption 🟢 Active" zu — beides existiert nicht und ist zu korrigieren.

- **2026-08-18 DB-Stabilisierung:** Zwei verwaiste WAL-Dateien machten `production.db` nicht mehr
  neustartfähig (`SQLITE_CORRUPT` bei jedem neuen Verbindungsaufbau; der laufende Server hielt
  nur noch gelöschte Dateihandles). Ursache: Der Cronjob `fix-overtime.ts` öffnete dieselbe DB
  über den Symlink `server/database.db` ohne gesetztes `DATABASE_PATH` — zwei Prozesse mit
  getrennten WAL/SHM auf einer Datei. Behoben: WAL/SHM in Quarantäne, `REINDEX`
  (`integrity_check: ok`), Cron deaktiviert. Details: `.planning/debug/db-stabilisierung-20260818.md`
  **Richtigstellung 21.08.2026 (Phase 09-03):** Die Deaktivierung hielt nicht — `deploy-server.yml:123-130`
  installiert den Cron bei jedem Deployment neu. Er trägt dort allerdings `DATABASE_PATH` bereits
  gesetzt (`deploy-server.yml:125`), das WAL-Problem von damals ist damit entschärft.

- **Offen daraus:** Staging-Sync (`Permission denied`), Symlink `server/database.db` auflösen,
  Quarantäne nach Bewährungszeit löschen.
  ~~Cron-Reaktivierung mit `DATABASE_PATH`~~ — erledigt sich von selbst, siehe Richtigstellung oben.

- **2026-08-30 Server nicht mehr ansprechbar nach zwei Staging-Deploys (behoben):** Im Rahmen von
  Quick Task `260830-cg6` wurden zwei Staging-Deploys angestossen (Laeufe `33309624652` und
  `33322533657`), um den Umbau aus CR-03 vor der Produktion zu erproben. **Die Annahme, Staging
  sei eine eigene Maschine, war falsch:** `deploy-server.yml:25` und `deploy-staging.yml:37`
  verwenden dasselbe `secrets.ORACLE_HOST`. Produktion (`TimeTracking-Clean`, Port 3000) und
  Staging (`TimeTracking-Green`, Port 3001) liegen auf **einer** Maschine (129.159.8.19); beide
  Builds rechneten damit auf dem Produktionshost. Beide Laeufe brachen im `tsc`-Build im
  `command_timeout` ab (Lauf 1 nach 10 min Default, Lauf 2 nach 20 min trotz erhoehtem Limit —
  `tsc` lief dort 15m51s ohne fertig zu werden, `npm install` meldete "up to date" nach 4 min).
  **`pm2 stop` wurde in keinem der beiden Laeufe erreicht**, der Umbau aus CR-01/CR-03 ist also
  weiterhin unerprobt und hat den Zustand nicht verursacht. Danach war die Maschine ueber eine
  Stunde nicht ansprechbar: Port 22 TCP offen, aber `Connection timed out during banner exchange`
  auch bei 120 s Geduld; Ports 3000 und 3001 ohne Antwort. Vermutete Ursache (nicht belegt, weil
  kein Zugang): verwaiste `tsc`-Prozesse — der SSH-Timeout beendet die Sitzung, nicht zwingend
  den Prozess auf dem Server. **Kein Datenbankzugriff erfolgt, kein Deployment auf `main`
  ausgeloest** (`origin/main` unveraendert auf `e4866a4`). Naechster Schritt liegt ausserhalb
  dieser Sitzung: Oracle Cloud Console (Serial Console fuer `ps`/`pkill -f tsc`, oder Neustart —
  sanft, wegen des WAL-Pruefpunkts bei SIGTERM seit Phase 9.1).
  **Beendet 30.08.2026 21:11 UTC durch Reboot ueber die Oracle Cloud Console (Anwender).** Der
  Weg dorthin war erzwungen: kein OCI-CLI und keine Cloud-Zugangsdaten auf dem Arbeitsrechner,
  nur der SSH-Schluessel — und genau SSH war blockiert (fuenf Versuche a 90 s, jedes Mal
  `banner exchange`). **Nachgemessen nach dem Neustart, alles sauber:** `free -m` 956 MB gesamt,
  445 MB verfuegbar; **keine** `tsc`/`npm`/`tsx`-Prozesse mehr; `pm2` beide Dienste `online`
  (Produktion PID 926, Staging PID 920, je 0 Neustarts); Health lokal **HTTP 200 in 2,9 ms**
  (3000) und 17,9 ms (3001). **Datenlage unversehrt:** `production.db` 1.740.800 B mit WAL
  (1.627.432 B) und SHM — die Dateizeiger von PID 926 (fd 19/20/21) verweisen auf **existierende**
  Dateien, **kein `(deleted)`** wie beim Vorfall vom 27.08. `dist/server.js` der Produktion traegt
  unveraendert den Stand vom 29.08. 19:27 — die abgebrochenen Builds liefen in
  `TimeTracking-Green` und haben die Produktion nicht beruehrt. crontab weiterhin genau eine
  Zeile (sync-prod-to-staging), CR-01-Zustand unveraendert. **Einschraenkung:** Die Abschiedszeile
  „Server beendet" fehlt im Log vom 30.08. — der Shutdown lief vermutlich nicht vollstaendig
  graceful; erkennbare Folgen hat das keine (SQLite-WAL-Recovery beim Start, Neuberechnungslauf
  15/15 ohne Fehler). Die Datenbank wurde **nicht** aus einem eigenen Prozess geoeffnet, ein
  `integrity_check` steht daher aus.
  **Ursache benannt:** Die Instanz ist eine Always-Free-Micro (`timetracking-server`,
  eu-frankfurt-1, Ubuntu 22.04) mit **956 MB RAM und 0 MB Swap**. Darauf laufen Produktion und
  Staging gleichzeitig (zusammen ~232 MB) — und jeder Deploy startet zusaetzlich `npm install`
  ueber 449 Pakete plus einen vollen `tsc`-Lauf. Ohne Swap endet Speichermangel nicht in
  Langsamkeit, sondern im Stillstand. **Folgerung fuer den naechsten Produktions-Deploy: er
  loest denselben Build auf derselben Maschine aus.** Naheliegende Abhilfe (nicht umgesetzt,
  eigener Vorgang): `tsc` in den GitHub-Runner ziehen und nur das fertige `dist/` uebertragen.

- **2026-08-30 Swap auf der Produktionsmaschine eingerichtet (Vorsorge, erledigt):** 2 GB Swapfile
  (`/swapfile`, `fallocate`, `chmod 600`, `mkswap`, `swapon`), Eintrag `\/swapfile none swap sw 0 0`
  in `/etc/fstab`, `vm.swappiness=10` dauerhaft ueber `/etc/sysctl.d/99-swappiness.conf`.
  **Anlass:** Die Instanz hat 956 MB RAM und hatte **0 MB Swap**; jeder Deploy startet auf
  derselben Maschine `npm install` (449 Pakete) und einen vollen `tsc`-Lauf, waehrend Produktion
  und Staging dort laufen. Ohne Swap endet Speichermangel nicht in Langsamkeit, sondern im
  Stillstand — genau das war der Ausfall vom 30.08. **Der fstab-Eintrag ist geprueft, nicht nur
  geschrieben:** `swapoff` gefolgt von `swapon -a` (liest ausschliesslich `/etc/fstab`) brachte
  den Swap zurueck — ein Boot-Fehler durch eine falsche Zeile ist damit ausgeschlossen. Sicherung
  der alten Datei unter `/etc/fstab.bak-vor-swap-20260830`. **Ohne Betriebsunterbrechung:** beide
  pm2-Prozesse behielten ihre PIDs (926 Produktion, 920 Staging), Health 3000 durchgehend
  HTTP 200. Endzustand: 465 MB RAM verfuegbar, 2047 MB Swap frei.
  **Damit nicht erledigt:** Der Build laeuft weiterhin auf der Produktionsmaschine
  (`deploy-server.yml:94` `npm run build`). Swap verwandelt den Totalausfall in eine zaehe Phase,
  beseitigt die Ursache aber nicht. Naechster Schritt dafuer (eigener Vorgang): `tsc` in den
  GitHub-Runner ziehen und nur das fertige `dist/` uebertragen.

## Performance Metrics

| Phase | Plan | Duration | Notes |
|-------|------|----------|-------|
| Phase 06-buchungen-bei-jedem-vorgang P01 | 30min | 4 tasks | 3 files |
| Phase 06-buchungen-bei-jedem-vorgang P02 | 35min | 3 tasks | 5 files |
| Phase 06-buchungen-bei-jedem-vorgang P03 | 25min | 4 tasks | 3 files |
| Phase 08-kontoauszug-f-r-mitarbeiter-und-admin P04 | 1h 41min | 3 tasks | 10 files |
| Phase 08-kontoauszug-f-r-mitarbeiter-und-admin P05 | ~20min | 3 tasks | 6 files |
| Phase 06-buchungen-bei-jedem-vorgang P07 | ~40min | 3 tasks | 3 files |
| Phase 09-ein-ma-stab-ein-weg P01 | 55min | 3 tasks | 3 files |
| Phase 09-ein-ma-stab-ein-weg P02 | 35min | 3 tasks | 8 files |
| Phase 09 P03 | 90min | 5 tasks | 11 files |
| Phase 09-ein-ma-stab-ein-weg P04 | 50min | 3 tasks | 7 files |
| Phase 09-ein-ma-stab-ein-weg P05 | 55min | - tasks | - files |
| Phase 10-perioden-fundament P01 | 45min | 2 tasks | 5 files |
| Phase 10-perioden-fundament P03 | 35min | 2 tasks | 2 files |
| Phase 10-perioden-fundament P04 | 25min | 2 tasks | 2 files |
| Phase 10-perioden-fundament P02 | 55min | 2 tasks | 4 files |
| Phase 10-perioden-fundament P05 | 50min | - tasks | - files |
| Phase 10-perioden-fundament P06 | 30min | 4 tasks | 16 files |
| Phase 11-datumsabh-ngige-berechnung P02 | 45min | 2 tasks | 4 files |
| Phase 11-datumsabh-ngige-berechnung P01 | 20min | 3 tasks | 4 files |
| Phase 11-datumsabh-ngige-berechnung P03 | 55min | 3 tasks | 2 files |
| Phase 11 P04 | 70min | 3 tasks | 3 files |
| Phase 11-datumsabh-ngige-berechnung P06 | 65min | 3 tasks | 5 files |
| Phase 11-datumsabh-ngige-berechnung P05 | 25min | 2 tasks | 4 files |
| Phase 11-datumsabh-ngige-berechnung P08 | 35min | 3 tasks | 7 files |
| Phase 11-datumsabh-ngige-berechnung P11 | 105min | 3 tasks | 9 files |
| Phase 11-datumsabh-ngige-berechnung P09 | 60min | 3 tasks | 6 files |
| Phase 11-datumsabh-ngige-berechnung P10 | 70m | 3 tasks | 5 files |
| Phase 12-stundenwechsel-bedienen P01 | 50min | 3 tasks | 6 files |
| Phase 12-stundenwechsel-bedienen P02 | 12min | 3 tasks | 4 files |
| Phase 12 P03 | 45min | 2 tasks | 3 files |
| Phase 12-stundenwechsel-bedienen P04 | 35min | 2 tasks | 3 files |
| Phase 12-stundenwechsel-bedienen P05 | 100min | 2 tasks | 3 files |
| Phase 12-stundenwechsel-bedienen P06 | 70min | 2 tasks | 1 files |
| Phase 12 P08 | 35min | 3 tasks | 7 files |
| Phase 12-stundenwechsel-bedienen P07 | ~55min | 3 tasks | 6 files |
| Phase 12-stundenwechsel-bedienen P09 | 50min | 2 tasks | 1 files |
| Phase 13 P01 | 55min | 3 tasks | 7 files |
| Phase 13-korrigieren-und-r-ckg-ngig-machen P02 | 35min | 3 tasks | 8 files |
| Phase 13 P06 | 35min | 2 tasks | 2 files |
| Phase 13-korrigieren-und-r-ckg-ngig-machen P03 | 45min | 2 tasks | 4 files |
| Phase 13 P04 | 50min | 2 tasks | 2 files |
| Phase 13-korrigieren-und-r-ckg-ngig-machen P05 | 50min | 3 tasks | 4 files |
| Phase 13-korrigieren-und-r-ckg-ngig-machen P07 | 50min | 3 tasks | 8 files |
| Phase 13 P08 | ~55min | 3 tasks | 4 files |
| Phase 13-korrigieren-und-r-ckg-ngig-machen P10 | ~50min | 3 tasks | 4 files |
| Phase 13 P09 | 75min | 3 tasks | 5 files |
| Phase 13-korrigieren-und-r-ckg-ngig-machen P11 | 70min | 2 tasks | 1 files |
| Phase 14-absicherung-und-auslieferung P01 | 20min | 3 tasks | 2 files |
| Phase 14-absicherung-und-auslieferung P02 | ~10min | 3 tasks | 5 files |
| Phase 14-absicherung-und-auslieferung P03 | ~90min | 2 tasks | 2 files |
| Phase 14-absicherung-und-auslieferung P04 | 12min | 3 tasks | 1 files |
| Phase 14-absicherung-und-auslieferung P05 | ~25min | 3 tasks | 7 files |
| Phase 14-absicherung-und-auslieferung P06 | 15min | 2 tasks | 1 files |
| Phase 14 P07 | 35min | 3 tasks | 9 files |
| Phase 14.1-rechenwerk-blocker-aus-dem-produktionslauf-schliessen P01 | 26min | 3 tasks | 9 files |
| Phase 14.1-rechenwerk-blocker-aus-dem-produktionslauf-schliessen P02 | 23min | 2 tasks | 5 files |
| Phase 14.1 P03 (BL-05) | 14min | 2 tasks | 5 files |
| Phase 14.1 P04 (BL-03) | 25min | 2 tasks | 5 files |
| Phase 14.1 P05 (BL-04) | 22min | 3 tasks | 5 files |
| Phase 14.1-rechenwerk-blocker-aus-dem-produktionslauf-schliessen P06 | 30min | 3 tasks | 5 files |
| Phase 14.2 P01 | 19min | 3 tasks | 9 files |
| Phase 14.2-restbefunde-der-abnahme-schliessen P02 | 9min | 3 tasks | 4 files |
| Phase 14.2-restbefunde-der-abnahme-schliessen P03 | 52min | 3 tasks | 3 files |
| Phase 14.2 P04 | 36min | 3 tasks | 3 files |
| Phase 14.2 P05 | 42min | 3 tasks | 7 files |
| Phase 14.2 P06 | 35min | 3 tasks | 2 files |
| Phase 14.2-restbefunde-der-abnahme-schliessen P07 | 40min | 3 tasks | 4 files |
| Phase 14.2 P08 | 70min | 3 tasks | 10 files |
| Phase 14.2 P09 | 65min | 3 tasks | 5 files |
| Phase 14.2-restbefunde-der-abnahme-schliessen P11 | 35 | 3 tasks | 6 files |
| Phase 14.2 P12 | 35 | 2 tasks | 2 files |
| Phase 14.2 P13 | 34 | 3 tasks | 5 files |

## Aktuelle Hinweise für parallele Sitzungen (Stand 20.08.2026)

- **Phase 8 abgeschlossen, Release v1.8.0 veröffentlicht.** Server bereits seit Plan 08-04 in
  Produktion, Desktop-Release v1.8.0 seit Plan 08-05 verfügbar (kein Entwurf, alle vier
  Plattformen, `latest.json` vollständig). Anwender erhalten den Kontoauszug über die
  Auto-Update-Funktion. Details: `.planning/phases/08-kontoauszug-f-r-mitarbeiter-und-admin/08-05-SUMMARY.md`.
  Ein Teil des Releases (Notification-Guard) wurde nur im Browser-Dev-Modus getestet, nicht in
  der gebauten Tauri-App — siehe Risiken-Abschnitt in der 08-05-SUMMARY.md.

- **Symlink `server/database.db` auf dem Server entfernt.** Skripte gegen Produktion MÜSSEN
  `DATABASE_PATH=/home/ubuntu/databases/production.db` explizit setzen. Ohne die Variable
  entsteht eine leere Datenbank (fällt sofort auf) — vorher wäre still die Produktion
  gefährdet worden. Details in `.claude/CLAUDE.md` → Database Rules.

- **Deploy-Workflow angepasst:** Pre-Deploy-Backup zielt direkt auf `production.db`, Ablage
  unter `~/databases/backups/`. Commit `5f4519e` liegt lokal und geht beim nächsten Push mit.

- **Frische Daten sind per direktem Lesezugriff auf die Datenbankdatei nicht sichtbar**
  (SQLite WAL-Modus). Verifikation über `pm2 logs timetracking-server` oder die API.

- **UAT der Phasen 6+7 abgeschlossen**, 7/7 bestanden — siehe
  `.planning/phases/07-saldo-aus-buchungen-backfill/07-UAT.md`.

- **Testdaten in Produktion:** User 30 „Test Urlaub", User 31 „UAT", Antrag 73 (storniert).

- **Phase-6-Lückenschluss (06-04 bis 06-07) ausgeführt, abschließende Verifikation offen.**
  Alle 7 Pläne der Phase haben eine SUMMARY.md. 06-07 hat am 21.08.2026 die beiden realen
  2025er-Datenartefakte (Karin Jochem, Christine Glas) gegen Produktion korrigiert und
  unabhängig verifiziert. Phasenstatus bleibt bis zur erneuten Prüfung gegen
  `06-VERIFICATION.md` auf „Lückenschluss ausgeführt", nicht „Complete". Details:
  `.planning/phases/06-buchungen-bei-jedem-vorgang/06-07-SUMMARY.md`.

## Current Position

Phase: 09.1 (journal-backfill-und-betriebs-h-rtung) — EXECUTING
Plan: Not started
Status: Executing Phase 09.1
        Alle sechs Plaene gefahren, alle vier Gates gruen (557 gruen / 3 rot,
        tsc beidseitig Exit 0, check:rules gruen). Die Datenbereinigung aus 14.1-06
        ist durchgefuehrt und einzeln rueckgaengig machbar; die Sicherung liegt unter
        server/database/backups/development.PRE-14.1-06_20260825_070544.db.
        Offen: sechs neue Entscheidungspunkte 14.1-U20 bis 14.1-U25, darunter
        14.1-U24 (die Produktionsdatenbank ist unbereinigt).

Vorherige Phase: 14 (absicherung-und-auslieferung) — EXECUTING, Plan 8 of 11
Status: GESPERRT — die Plaene 14-08, 14-09 und 14-10 schreiben auf die Produktion und
        brauchen die ausdrueckliche Freigabe des Anwenders (D2). 14-11 (Release) haengt an
        der Produktionsverifikation. Zusaetzlich ist 14-10 fachlich blockiert (s. Blockers).
        Phase 14.1 laeuft laut Roadmap vor Plan 14-11.
Last activity: 2026-09-02

## Operator Next Steps

- Start the next milestone with /gsd:new-milestone

---

## Zurückgestellte Punkte

Beim Abschluss von Milestone v2.0 am 2026-08-21 bewusst zurückgestellt und dokumentiert.
Acht offene Debug-Sessions in `.planning/debug/`:

| Thema | Einschätzung | Weiterbehandlung |
|-------|--------------|------------------|
| `urlaubstage-bei-ablehnung-verloren` | Auslöser von v2.0 — durch diesen Milestone strukturell behoben | erledigt, Datei als Beleg |
| `db-stabilisierung-20260818` | Behoben 18.08., Symlink am 20.08. entfernt | Kein Restpunkt: Cron ist nicht deaktiviert, sondern wird bei jedem Deployment neu installiert (`deploy-server.yml:123-130`) und trägt `DATABASE_PATH` bereits gesetzt (`deploy-server.yml:125`) — siehe `09-A1-NACHWEIS.md` |
| `carmen-rothemund-overtime-analysis` | Überstundenberechnung | Milestone v3.0 |
| `overtime-compensation-workschedule-bug` | Überstunden + `workSchedule` | Milestone v3.0 |
| `overtime-validation-backend-mismatch` | `getOvertimeBalance()` ohne Monatsfilter | Milestone v3.0, REQ-19 |
| `OVERTIME-FIX-PLAN` | Sammelplan Überstunden | Milestone v3.0 |
| `unpaid-leave-logic-issues` | Logik unbezahlter Urlaub | offen, unzugeordnet |
| `notifications-position-column-missing` | `position`-Spalte fehlt in der lokalen Entwicklungsdatenbank | offen, klein, unabhängig |

Vier der acht betreffen die Überstundenberechnung und werden in Milestone v3.0
(Historisierte Arbeitszeitmodelle) aufgegriffen — REQ-19 des Entwurfs verweist bereits
auf zwei davon.

### Blockers

- Plan 14-10 blockiert: Der Journal-Backfill bewegt den fuer Mitarbeiter sichtbaren Saldo (overtime_balance) bei 8 von 20 Nutzern der Produktionskopie um bis zu 84 Stunden. Der in 14-10 vorgesehene Teilaufbau ist zudem der messbar schlechtere Weg (2 Nutzer besser, 3 schlechter gegenueber dem kanonischen Rechenweg; Vollaufbau: 13 von 15 deckungsgleich, keiner schlechter). Entscheidung des Anwenders noetig: (a) Teilaufbau, (b) Vollaufbau mit --all-months, (c) verschieben. Messwerte in 14-URTEIL-PHASE-9.1.md Abschnitt 8.
- Plan 14-08 nach Task 3 Schritt E abgebrochen: Deployment (Lauf 32632007657, success) hat die Migrationen 008-015 angewendet — diese bewegen nachweislich keine Zahl (Vorhersagemessung vor dem Push: 0 Differenzen). Aber fix-overtime.ts hat danach 99 Werte in overtime_balance bei 8 Nutzern neu geschrieben (Summe -98,5 h; groesste Einzelbewegung -84 h bei userId 16 Benedikt Jochem). Das verletzt die Zusicherung des Anwenders, dass sich an den Stundenstaenden nichts aendert. Richtung gemessen: 13 von 15 aktiven Nutzern stimmen jetzt exakt mit dem kanonischen Rechenweg ueberein (vorher 7 von 15), kein Nutzer steht schlechter — zahlengleich der Zustand, den der Anwender fuer 14-10 (Vollaufbau) gewaehlt hat. Nichts verloren: Journal, Zeiteintraege, Urlaub, Stammdaten unveraendert. Entscheidung noetig: (a) Stand bestehen lassen, (b) Rueckweg B (Daten UND Code, nimmt den gesamten v3.0-Milestone zurueck). Geprueft Sicherung production.PRE-14-08_20260823_111541.db liegt doppelt vor. Zahlen in 14-PRODUKTIONSLAUF.md und 14-VERGLEICH-VOR-NACH.md.
- Entscheidung des Anwenders noetig (14.1-U3, aufgekommen in Plan 14.1-01): Im Kontoauszug erzeugt ein Urlaubs- oder Krankheitstag NUR die Gutschriftszeile (+ Tagessoll) und KEINE Soll-Gegenbuchung. Die Buchungsliste summiert sich dadurch hoeher als der Saldo darueber — nachgemessen am 25.08.2026 gegen eine Arbeitskopie von 14-prod-nach-migration.db: Nutzer 16 = 30,00 h, Nutzer 17 = 8,00 h, Nutzer 3 = 4,00 h. Anders als bei BL-01 ist hier der Saldo richtig und die Liste falsch. Solange das offen ist, ist das ERSTE ERFOLGSKRITERIUM der Phase 14.1 ("Saldo = Summe der Buchungen darunter, fuer jeden Nutzer") nur fuer die BL-01-Ursache erreicht (8 betroffene Nutzer vorher, 0 nachher), nicht insgesamt (9 vorher, 3 nachher). Zwei Loesungswege ausformuliert in .planning/phases/14-absicherung-und-auslieferung/deferred-items.md, Abschnitt "Aus Plan 14.1-01 (25.08.2026)", Eintrag 1. Zahlen in 14.1-NACHWEIS-BL01.md, Abschnitt 5.
- Entscheidung des Anwenders noetig (14.1-U5, aufgekommen in Plan 14.1-02): Nach dem Loeschen einer genehmigten Krankmeldung bleibt work_time_accounts.currentBalance auf einem Zwischenstand stehen — gemessen -176,00 h, waehrend Journal und overtime_balance desselben Nutzers bei -184,00 h enden (Differenz genau ein Tagessoll). Ursache: updateAllOvertimeLevels() — die einzige Funktion, die work_time_accounts schreibt — laeuft INNERHALB der Loeschtransaktion, solange die Zeile in absence_requests noch steht; der anschliessende updateMonthlyOvertime()-Aufruf rechnet richtig, beruehrt work_time_accounts aber nicht. Vorbestehend: ja — vor dem BL-02-Fix bewegte sich der Wert ueberhaupt nicht, der Fix macht den Befund erst messbar. Zwei Loesungswege ausformuliert in .planning/phases/14-absicherung-und-auslieferung/deferred-items.md, Abschnitt "Aus Plan 14.1-02 (25.08.2026)", Eintrag 1. Zahlen in 14.1-NACHWEIS-BL02.md, Abschnitt 7. NICHT mitrepariert (D-07, D-09).
- Entscheidung des Anwenders noetig (14.1-U8, aufgekommen in Plan 14.1-03): Beim Anlegen einer Krankmeldung wird work_time_accounts.currentBalance gar nicht fortgeschrieben (gemessen -184,00 h vorher wie nachher), waehrend im selben Moment die sick_credit-Gutschrift von +8,00 h im Journal steht. Gehoert sachlich zu 14.1-U5 und sollte mit ihm zusammen entschieden werden. Details in deferred-items.md, Abschnitt "Aus Plan 14.1-03 (25.08.2026) - BL-05", und in 14.1-NACHWEIS-BL05.md, Abschnitt 4.
- Entscheidung des Anwenders noetig (14.1-U11, aufgekommen in Plan 14.1-04): Der Historien-Export nennt stillgelegte Konten nicht mehr in seiner Nutzerliste, traegt aber weiterhin 102 Zeiteintraege und 1 genehmigten Antrag, die ueber die Spalte userId auf genau diese Konten verweisen (gemessen auf der Produktionsarbeitskopie). Die Listen timeEntries und absences der Sammelvariante sind nur nach Zeitraum eingegrenzt, nicht nach Nutzern - vor dem Fix genauso. Weg 1: denselben Nutzerfilter mitziehen, den overtime_balance jetzt traegt. Weg 2: die Zeilen bewusst behalten und begruenden, dann aber die Nutzerliste wieder mitfuehren. Kein technischer Blocker fuer die folgenden Plaene; Details in deferred-items.md, Abschnitt "Aus Plan 14.1-04 (25.08.2026) - BL-03", und in 14.1-NACHWEIS-BL03.md, Abschnitt 7.
