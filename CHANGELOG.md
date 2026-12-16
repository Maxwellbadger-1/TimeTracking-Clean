# Changelog

All notable changes to **TimeTracking System** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### 🐛 Fixed — Offene Anträge zählen mit, Genehmigung prüft das Konto (16.12.2026, Server + App mit v1.9.10)

**Anlass:** Offene Anträge buchen nichts aufs Konto. Jeder neue Antrag wurde nur gegen
`remaining` geprüft, die Genehmigung prüfte den Urlaub gar nicht. Bei 15 von 18 Tagen offen
beantragt (Silvia 2027, Sicherung `production.stopped_20261216_202003.db`) ging ein weiterer
Antrag über 18 Tage durch; wer alles genehmigte, landete im Minus. Passiert ist das noch
nicht: 2027 ist nichts genehmigt, alle offenen Anträge liegen unter dem Anspruch.

**Jetzt:**
- **Beantragen:** verfügbar = Rest (künftiges Jahr ohne Übertrag) **minus offene Anträge
  desselben Jahres** (`getPendingVacationDays`, `hasEnoughVacationDays`).
- **Genehmigen:** prüft erneut gegen das bereits Genehmigte (gleiche Übertragsregel), andere
  offene Anträge zählen hier bewusst nicht, sonst ließe sich bei zwei zusammen zu großen
  Anträgen keiner genehmigen. Der erste geht durch, der nächste scheitert mit
  „Nicht genug Urlaubstage 2027: 8 benötigt, 0 verfügbar. Bitte den Antrag kürzen oder
  ablehnen.“ (HTTP 400, die Meldung erscheint beim Admin; vorher allgemeines 500).
- **API:** `GET /absences/vacation-balance/:year` liefert `pending` wieder mit echtem Wert (die
  Spalte gibt es seit Langem nicht mehr, das Feld kam leer an). Dadurch zeigt auch das
  Mitarbeiter-Dashboard „X beantragt“ unter dem Resturlaub wieder an.
- **Dialog:** „Verfügbar“ ist abzüglich offener Anträge, darunter klein „19 schon beantragt“.

Ältere Apps zeigen die offenen Anträge nicht an, der Server prüft trotzdem.

**Geprüft:** Server `tsc` sauber; `vacationCarryoverFutureYear.test.ts` 11/11 (neu: zweiter
Antrag zu viel → abgelehnt; beide passen → angenommen; zwei Altanträge zusammen zu viel →
erster genehmigt, zweiter abgelehnt und bleibt offen; eigener Antrag zählt nicht doppelt);
volle Suite unverändert 57/61 Dateien, dieselben 5 vorbestehenden Fehlschläge. App `tsc`
sauber, `vacationYearSplit.test.ts` 25/25. Lokal gegen eine Kopie der Entwicklungsdatenbank:
Dialog zeigt „0 / 19 schon beantragt“, −2 rot, Knopf gesperrt; über die API neuer Antrag
abgelehnt, Genehmigung von 9 + 6 + 4 Tagen (= Anspruch 19) durch, der vierte (8 Tage)
abgelehnt.

### 🛠️ Changed — CI wieder grün (16.12.2026 `fd42bb5`, nur Workflow)

„Check for hardcoded localhost URLs“ (`.github/workflows/test.yml`) schlug seit
`tauriHttpClient.test.ts` (27.08.2026) bei jedem Push fehl: Die Testdatei ruft
`universalFetch` mit einer festen Beispieladresse auf. Testdateien (`*.test.ts(x)`) sind
jetzt ausgenommen; ein echter Treffer im App-Code wird weiter erkannt (lokale Gegenprobe).
Die Workflow-Datei löst den Lauf jetzt auch selbst aus. **Geprüft:** CI-Lauf `49903301278`
grün, beide Jobs (Server und Desktop), erstmals seit August einschließlich der Schritte nach
der Prüfung.

### 🐛 Fixed — Resttage nicht mehr doppelt verfügbar; Urlaubskonto als Tabelle (16.12.2026, Server + App mit v1.9.9)

**Anlass:** Im Dezember 2026 zeigte der Antragsdialog „Verfügbar 2026: 3“ und zugleich
„Verfügbar 2027: 21“ (18 Anspruch + 3 Übertrag). Dieselben 3 Resttage standen damit zweimal
zur Verfügung. Der Übertrag folgt laufend dem Rest des Vorjahres
(`syncCarryoverIntoFollowingYear`), der Server prüfte aber jedes Jahr für sich
(`hasEnoughVacationDays` gegen `remaining`). Wer 2027 mit 21 Tagen verplante und danach die
3 Tage 2026 nahm, landete 2027 bei −3, ohne dass eine Prüfung anschlug.

**Regel jetzt (Server und App gleich, `availableForNewVacation`):** Für ein künftiges Jahr
zählt ein positiver Übertrag bei neuen Anträgen erst ab dem 01.01. Bis dahin gilt dort nur
der Anspruch. Ein negativer Übertrag mindert weiterhin. Gespeicherte Konten und bestehende
Anträge ändern sich nicht. So machen es auch gängige HR-Systeme: Ein Tag ist nie in zwei
Jahren gleichzeitig verfügbar.

**Dialog** (`AbsenceRequestForm.tsx`, nach impeccable „distill“): Statt mehrerer Sätze je
Jahr eine Tabelle „Urlaub · Verfügbar · Benötigt · Danach“, Fehlbetrag rot. Darunter nur bei
Fehlbetrag eine Zeile: „Bitte den Zeitraum kürzen.“ oder, wenn der Übertrag reichen würde,
„Der Rest aus 2026 kommt am 1. Januar dazu.“ Die blaue Box „Erforderlich“ entfällt bei Urlaub
(bleibt für Laden/Fehler und andere Arten), ebenso „X genehmigt · Y beantragt“ und der
Hinweisabsatz zu Überstundenausgleich/unbezahltem Urlaub.

**Bekannte Grenze:** Anträge für 2027, die vor diesem Stand nur dank Übertrag durchgingen,
bleiben gültig. Für sie gilt die alte Lücke weiter, falls danach noch Resttage 2026 genommen
werden. Das war über die vorhandene Kopie (Stand August 2026) nicht prüfbar.

**Geprüft:** Server `npx tsc --noEmit` sauber; neuer Test
`vacationCarryoverFutureYear.test.ts` 7/7; volle Suite 57/61 Dateien grün, die 5
Fehlschläge in 4 Dateien (Überstunden, Perioden, Backfill) treten identisch ohne die
Änderung auf. App `npx tsc --noEmit` sauber, `vacationYearSplit.test.ts` 22/22. Dialog per
Playwright gegen eine Kopie der Entwicklungsdatenbank (Silvia: Rest 2026 10, Übertrag 2027
10): 23 Tage 2027 → 19 verfügbar, −4, Hinweis „kommt am 1. Januar dazu“, Knopf gesperrt;
48 Tage → „Bitte den Zeitraum kürzen“; Jahreswechsel, Folgejahr, 2028 korrekt. Direkt über
die API: 23 Tage 2027 abgelehnt („Insufficient vacation days remaining“, vorher angenommen),
4 Tage angenommen.

### 🐛 Fixed — Antragsdialog zeigt Fehlbetrag vor dem Absenden (16.12.2026 `621b979`, App mit v1.9.8, nur Desktop)

**Anlass:** Urlaub 16.12.2026–08.01.2027 braucht 2026 sieben Tage, übrig sind drei. v1.9.7
zeigte „Verfügbar 2026: 3“ neben „Erforderlich: 9“; die Sperre kam erst nach dem Klick als
Meldung unter „Bis“. Man musste selbst rechnen.

**Jetzt** (`AbsenceRequestForm.tsx`):
- Je Jahr „Urlaubskonto 2026 — Verfügbar: X · Benötigt: Y“, darunter „Danach übrig: Z“ oder
  rot „Es fehlen N Tage.“ (Muster „Saldo nach Antrag“).
- Fehlt in einem Jahr etwas, ist „Urlaub beantragen“ gesperrt, mit Hinweis auf Kürzen,
  Überstundenausgleich oder unbezahlten Urlaub. Die Prüfung ist dieselbe wie vorher beim
  Absenden (`findVacationShortfall`) und wie auf dem Server.
- Die Zeile „Tage mit 0h zählen nicht als Arbeitstage (Best Practice: Personio, DATEV, SAP)“
  ist entfernt, der Hinweis zum Jahreswechsel gekürzt.

**Entschieden (16.12.2026):** Kein Vorgriff auf das Folgejahr. Reicht der Rest eines Jahres
nicht, bleibt der Antrag gesperrt, auch für Administratoren.

**Geprüft:** `npx tsc --noEmit` sauber; Dialog per Playwright gegen eine Kopie der
Entwicklungsdatenbank: Fehlbetrag über den Jahreswechsel (rot, Knopf gesperrt),
Jahreswechsel ausreichend, Folgejahr, übernächstes Jahr (je Knopf aktiv).

### 🐛 Fixed — Antragsdialog zeigt das Urlaubskonto des Urlaubsjahres (16.12.2026 `fe87abc`, App mit v1.9.7, nur Desktop)

**Anlass:** Ein Antrag für 15.–24.02.2027, gestellt im Dezember 2026, stand neben
„Verfügbar: 3 Urlaubstage / 16 genehmigt“, also dem Rest **2026**. Es sah aus, als fehle ein
Tag. Der Server zieht den Urlaub aber vom Konto 2027 ab (seit `b6c2b20` je Jahr).

**Fehler bisher:** `AbsenceRequestForm` las das Konto immer über `useRemainingVacationDays`
(= laufendes Jahr). Die Vorprüfung kannte nur diesen Rest; Folgejahre prüfte allein der Server.

**Jetzt:**
- `getBalanceYears()` (`utils/vacationYearSplit.ts`) bestimmt die Jahre, in denen der Urlaub
  Arbeitstage hat. Abgefragt werden nur laufendes und nächstes Jahr, denn
  `GET /absences/vacation-balance/:year` legt ein fehlendes Konto an; ein halb getipptes
  Datum oder eine Langzeitplanung soll keine Konten erzeugen. Andere Jahre: „wird beim
  Absenden geprüft“.
- `useVacationBalancesForYears()` (`hooks/useBalances.ts`) lädt diese Konten mit demselben
  Cache-Schlüssel wie `useVacationBalance`, Invalidierungen greifen unverändert.
- Der Dialog zeigt je Jahr „Verfügbar 2027: X Urlaubstage“ (bei Jahreswechsel beide), die
  Vorprüfung misst jedes Jahr am eigenen Konto („Für 2027 sind nur noch X Urlaubstage
  verfügbar“).

**Geprüft:** `npx tsc --noEmit` sauber; `npx tsx src/utils/vacationYearSplit.test.ts` 18/18
grün (8 neu); Dialog per Playwright gegen eine Kopie der Entwicklungsdatenbank in fünf Fällen
(Folgejahr, laufendes Jahr, Jahreswechsel, übernächstes Jahr, Überziehung 2027). Für 2028
wurde dabei kein Konto angelegt.

### 🐛 Fixed — Urlaubstage/Jahr gelten ab Stichtagsjahr, ohne Resturlaub zu verlieren (Server 16.12.2026 `0cf8f2f`, App mit v1.9.6)

**Anlass:** Bei zwei Mitarbeiterinnen steht seit dem Start ein Behelfswert als Jahresanspruch.
Zum neuen Jahr muss der richtige Wert gelten, der Resturlaub muss erhalten bleiben.

**Fehler bisher** (`userService.updateVacationEntitlementForUser`, entfernt): Eine Änderung
in „Benutzer bearbeiten“ schrieb den neuen Wert per rohem `UPDATE` in das laufende und alle
folgenden Urlaubskonten, ohne Journalbuchung und mit verschlucktem Fehler.
- Das laufende Jahr verschob sich sofort mit, und damit auch der Übertrag ins Folgejahr.
- Bei der nächsten Urlaubsbuchung drehte `syncTakenFromJournal()` die Änderung faktisch
  zurück. Gemessen mit Anspruch 35, Übertrag 3, Umstellung auf 30 und dann 2 Tagen Urlaub:
  „Genommen −3“, Rest 36 statt 31.

**Jetzt:**
- **Server:** `applyAnnualVacationDaysChange()` (`vacationBalanceService.ts`) läuft in
  derselben Transaktion wie das Speichern des Benutzers.
  - Angepasst werden nur Konten ab dem Jahr „gültig ab“ (Standard: nächstes Jahr; erlaubt:
    laufendes oder nächstes).
  - Jede Anpassung ist eine `correction`-Buchung mit Begründung und Admin; der Anspruch wird
    im Eintrittsjahr anteilig neu berechnet.
  - Vergangene Jahre bleiben unberührt; der Übertrag läuft weiter 1:1.
  - `PUT /api/users/:id` nimmt optional `vacationDaysValidFromYear`; fehlt es (ältere
    App-Versionen), gilt das nächste Jahr. Ein unzulässiges Jahr ergibt HTTP 400, ohne dass
    etwas geschrieben wird.
  - Die Benachrichtigung an den Mitarbeiter nennt das Jahr.
- **Desktop:** In „Benutzer bearbeiten“ erscheint bei geänderten Urlaubstagen das Feld „Neue
  Urlaubstage gelten ab“ mit einer Erklärung, was mit dem laufenden Konto passiert.
- **Tests:** `annualVacationDaysChange.test.ts`, 11 Fälle: Startbestand der beiden
  Mitarbeiterinnen, Regression des Zurückdrehens, fehlendes Folgejahreskonto, laufendes Jahr,
  unzulässige Jahre, Anteilsberechnung und HTTP. Keine Migration, keine Datenänderung beim
  Deployment.

### 🛡️ Added — Krisensichere Datensicherung (15.12.2026)

**Anlass:** Prüfung der Sicherungen am 15.12.2026 — alle Kopien lagen auf derselben Platte
wie die Live-Datenbank, Fehlschläge meldete niemand, Rückblick ≈ 4 Wochen. Plan und Belege:
`.planning/quick/261215-bak-automatische-datensicherung/PLAN.md`. Anleitung: `docs/BACKUP.md`.

- **Server (`backupService.ts`):** Jede Sicherung bekommt eine Begleitdatei `.manifest`
  (SHA-256, letzte Migration, Zeilenzahl je Tabelle), gezählt über die eigene Verbindung im
  selben synchronen Block wie die Kopie. Ein blockierter WAL-Prüfpunkt bricht Sicherung bzw.
  Wiederherstellung ab, statt still eine unvollständige Kopie zu verwenden.
- **Betrieb (`ops/backup/server/`):** systemd 02:30 — Prüfsumme, Test-Wiederherstellung per
  `VACUUM INTO` in eine Wegwerf-Datei mit exaktem Zeilen- und Migrationsvergleich, gpg AES-256
  mit Entschlüsselungsprobe, Aufbewahrung 14 + Monatserste 12; Wachhund 09:45; ntfy bei jedem
  Fehler. Öffnet nie `production.db` (Pfadsperre, auch gegen Symlinks). Abholbenutzer
  `ttbackup` mit Forced Command (nur list/get/ack, keine Weiterleitung).
- **Mac mini (`ops/backup/mac/`):** launchd 05:45 holt nur die verschlüsselte Datei, prüft
  SHA-256, legt sie in iCloud Drive (30 + Monatserste 24) und lokal ab, bestätigt beim Server.
  Getrennt von der DPolG-Abholung.
- **Getestet nur mit Kopien:** 8 Unit-Tests; 20/20 Sandbox-Prüfungen auf dem Server
  (9 Fehlerfälle, Live-DB nachweislich unverändert, 13/13 Alarme zugestellt); Abholung über
  echtes sshd mit temporärem Schlüssel (danach entfernt).
- **Erste echte Nacht (16.12.2026):**
  - Prüflauf 02:30: 21 Tabellen und 8045 Zeilen exakt, Migration 016.
  - Mac mini 05:45: beide Sicherungen abgeholt, in iCloud `Backups/TimeTracker/` abgelegt und bestätigt.
  - WAL des Servers danach regulär verknüpft.

### 🐛 Fixed — Sicherung und Wiederherstellung (15.12.2026)

1. **Wiederherstellung über die App ließ Migrationen aus.** Gemessen: Sicherung von vor
   Migration 016 eingespielt → Sonderurlaub vom CHECK abgewiesen, Oberfläche meldete „Kein
   Neustart nötig". `restoreBackup()` führt jetzt `runMigrations()` und den Kettenriegel-Reset
   aus; scheitert eine Migration, wird der Stand davor zurückgespielt — dabei wird die WAL der
   verworfenen Datenbank nicht mehr auf die Sicherheitskopie angewendet.
2. **Predeploy-Kopie bei laufendem Server entfernt** (`deploy-server.yml`). Nachweislich
   unvollständig (1412 statt 1413 `audit_log`-Zeilen gegenüber der `stopped`-Kopie 5 Min.
   später). Die vollständige Sicherung nach `pm2 stop` bleibt. Falscher Sicherungspfad in der
   Migrations-Fehlermeldung korrigiert.
3. **Veraltete Skripte entfernt:** `scripts/production/backup-db.sh` (holte eine leere
   16-KB-Datei und meldete Erfolg), `scripts/database/restore.sh`, `scripts/database/sync-prod.sh`,
   `server/scripts/sync-prod-to-staging.sh`. `14-ROLLBACK-RUNBOOK.md` als überholt markiert.
4. **Vier Datenbankdateien aus dem öffentlichen Repo genommen** (`git rm --cached`, lokal und
   auf dem Server unter `databases/backups/repo-altbestand-20261215/` erhalten). Die Historie
   enthält sie weiterhin.

### ✨ Added — Sonderurlaub (Server 14.12.2026, App mit v1.9.5)

**Anforderung:** Administratoren vergeben Sonderurlaub mit optionaler Bemerkung. Bezahlt;
gutgeschrieben wird je Tag das Soll der an diesem Tag gültigen Periode (Wochenplan oder
Wochenstunden/5, Feiertag 0 h) — exakt wie Urlaub. Kein Abzug vom Urlaubskonto.

- **Datenbank — Migration 016** (`016_add_special_absence_type.ts`): CHECK von
  `absence_requests.type` um `'special'` erweitert (Tabellen-Neubau). Liest die echte
  Tabellendefinition, tauscht nur die CHECK-Liste, übernimmt alle 9 Indizes wortgleich, sichert
  den AUTOINCREMENT-Zähler (sonst Wiederverwendung gelöschter IDs → Journal-/Audit-Verweise auf
  falsche Anträge), vergleicht vor dem DROP jede Zeile in jeder Spalte, bricht bei Abweichung,
  Triggern oder Views ab. Transaktional. Generalprobe auf der Produktionssicherung vom
  14.12.2026 (Quellcode und kompiliertes `dist/`): alle 21 Tabellen Zeile für Zeile identisch,
  `integrity_check: ok`, keine FK-Verstöße.
- **Server:** `type: 'special'` nur für Admins (403 sonst); entsteht sofort genehmigt mit
  `approvedBy`/`approvedAt`; Mitarbeiter bekommt „Sonderurlaub eingetragen" (nicht bei
  Selbsteintrag); Admins keine „Neuer Antrag"-Meldung; Audit mit Status und Genehmigendem.
  Überstundenrechnung unverändert — sie kannte `special`/`special_credit` bereits.
- **Teamkalender (`/api/absences/team`):** liefert Kollegen keine `reason`/`adminNote` mehr
  (vorher die ganze Zeile); fremder Sonderurlaub erscheint nur als `'absent'` („Abwesend").
- **App:** Art „Sonderurlaub (bezahlt)" nur für Admins, Feld „Bemerkung (optional)", Vorschau der
  Gutschrift; eigene Farbe/Symbol in allen Kalendern und Legenden; Filter; Listeneintrag
  „Vergeben von … am …"; Berichte → Abwesenheiten mit eigener Zeile; DATEV-Bezeichnung.

### 🐛 Fixed — mitbehoben (14.12.2026)

1. **Selbstgenehmigung per PUT:** `PUT /api/absences/:id` schrieb einen mitgeschickten
   `status` ungeprüft, auch für den Eigentümer. Jetzt 400; Status nur über approve/reject.
   `adminNote` per PUT nur noch durch Admins.
2. **DATEV-Export:** jede nicht genannte Art landete als „Unbezahlt" — jetzt feste Zuordnung.
3. **Wochenkalender:** Unbekannte Arten bekamen die Farbe von „unbezahlt" — jetzt neutral.
4. **Tageszählung periodengetreu:** `days` kam aus den Stammdaten (heutiges Modell) statt aus
   der am Tag gültigen Periode (`countAbsenceDaysForUser`, neu). Betrifft nur neue/geänderte
   Anträge; gespeicherte Werte bleiben. Alle 20 Produktionsnutzer haben eine lückenlose Kette.
5. **Migrationsrunner lud Testdateien** (`*.test.js` liegen in `dist/`) bei jedem
   Produktionsstart; ein Hook auf oberster Ebene hätte den Start abgebrochen (lokal
   reproduziert). Jetzt `isMigrationFile()`.
6. **Deployment:** zusätzliche Sicherung nach `pm2 stop` (Datenbank + ggf. WAL); das bisherige
   Backup entsteht bei laufendem Server und enthält WAL-Inhalte nicht.
7. **Storno-Meldung:** Ablehnung eines genehmigten Antrags meldet jetzt „storniert" statt „abgelehnt".
8. **Abwesenheitsseite (App):** Jahresauswahl („Aktuell & kommend" / Jahre); „Ausstehend" zählt
   immer alle Jahre, mit Hinweis auf offene Anträge außerhalb der Auswahl; Kalender ohne
   `limit=100`; Hook-Reihenfolge, Debug-Ausgaben und `any` bereinigt.
9. **Fehlermeldungen:** „vor Eintrittsdatum" kam als 500 statt als 400 mit Text.

**Nachweis:** 31 neue Tests (Migration 016: 10, Sonderurlaub über HTTP: 17, Tageszählung: 4 —
plus 2 angepasste Fixtures ohne Periode); Server-Suite 682 grün / 5 rot — dieselben 5 wie
vorher. Desktop: `tsc`, `lint` (geänderte Dateien), `check:rules`, 56 Vitest- und 3
node:test-Dateien grün. Ende-zu-Ende lokal (API + Oberfläche per Playwright): Wochenplan
Mo 4/Di 4/Do 4 → 3 Tage, 12 h, Saldo −52 → −40 h, Urlaubskonto unverändert, DATEV
„Sonderurlaub", Storno stellt −52 h wieder her; keine Konsolenfehler.

### 🐛 Fixed — Abwesenheitsanträge fürs Folgejahr für den Admin unsichtbar (14.12.2026)

**Fehlerbild:** Urlaubsanträge für 2027 (im Dezember 2026 gestellt) erschienen unter
„Abwesenheiten (Alle Mitarbeiter)" nicht — „Ausstehend 0", kein Genehmigen/Ablehnen. Kalender
und Benachrichtigungen zeigten sie, weil der Kalender das Jahr ausdrücklich mitschickt.

1. **Jahresfilter** (`absenceService.ts`, `getAbsenceRequestsPaginated`): Ohne `year` sah der
   Admin nur Anträge, die im laufenden Jahr beginnen oder enden. Betroffen: Abwesenheitsseite
   und offene Anträge im Admin-Dashboard. **Jetzt:** alles, was am 01.01. des laufenden Jahres
   oder später endet, plus **jeder offene Antrag unabhängig vom Jahr**. Mit ausdrücklichem
   `year` unverändert.
2. **Obergrenze 30:** Ohne `limit` kamen höchstens 30 Zeilen (`createdAt DESC`); die Kacheln
   Gesamt/Genehmigt/Abgelehnt zählten nur diese. **Jetzt:** ohne `limit` alle passenden Zeilen;
   mit `limit` Seiten wie bisher (max. 100).
3. **Teamkalender** (`GET /api/absences/team`): fragte mit `limit: 1000` an, der Service kappte
   auf 100 pro Jahr. Jetzt ohne Kappung; ein jahresübergreifender Antrag kommt nur noch einmal.

Reine Leseänderung — keine Migration, kein Schreibzugriff. Wirkt ohne neue Desktop-Version.
**Desktop-Nachzug:** Kalender ohne `limit=100` und Jahresauswahl auf der Abwesenheitsseite
sind mit v1.9.5 ausgeliefert.

**Nachweis:** 12 neue Tests (`absenceListDefaults.test.ts`); Suite 651 grün / 5 rot —
dieselben 5 wie ohne die Änderung (auf dem unveränderten Stand gegengeprüft).

### 🐛 Fixed — Jahreswechsel-Härtung vor dem ersten echten Lauf 2026/2027 (07.12.2026)

**Ausgangslage:** Der Jahreswechsel war in Produktion noch nie gelaufen (kein Audit-Eintrag,
nirgends `carryoverFromPreviousYear ≠ 0`). Die Prüfung vom 07.12.2026 fand fünf Fehler, die
ab dem 01.01.2027 gewirkt hätten. Kein Fix braucht eine Migration oder Schemaänderung.

1. **Monatsverlauf zählte den Vorjahressaldo doppelt** (`reportService.ts`,
   `getOvertimeHistoryFromBalance`). Der laufende Saldo ist kumulativ; im Januar wurde
   zusätzlich der gespeicherte Übertrag addiert. Simulation auf der Produktionssicherung vom
   07.12.: jeder Mitarbeiter hätte unter Berichte → „Aktueller Saldo" den doppelten Wert
   gesehen (z. B. +529 statt +264,5 h). **Jetzt:** Übertrag nur noch als Info-Spalte, Saldo =
   Gesamtsaldo. Jahresansicht (`/api/overtime/balance/:id/year/:year`, Berichte-Jahr),
   Jahresaufschlüsselung und `getYearEndOvertimeBalance()` rechnen den Übertrag **live** über
   `getOvertimeBalanceBeforeMonth()` — dieselbe Quelle wie der Gesamtsaldo. Die Spalte
   `carryoverFromPreviousYear` bleibt als Protokollwert, wird aber nirgends mehr summiert.
2. **Urlaubsübertrag wurde einmal festgeschrieben und nie nachgeführt** — weder bei späteren
   Genehmigungen/Stornos im alten Jahr noch, wenn ein Antrag fürs neue Jahr das Konto schon
   im Dezember anlegte. **Jetzt:** `syncCarryoverIntoFollowingYear()` hält
   Übertrag(Y+1) = Rest(Y) laufend aktuell, jede Anpassung als begründete `carryover`-Buchung.
   **Bestandsschutz:** Zieljahre bis 2026 (`DYNAMIC_CARRYOVER_FROM_YEAR = 2027`) und
   abgeschlossene Vorjahre werden nie angefasst.
3. **Manuelles Auslösen im Dezember war möglich** (die App schlägt das laufende Jahr vor →
   Nachspielen von 2025→2026). **Jetzt:** Route lehnt alles außer „laufendes Jahr, im
   Januar" mit HTTP 400 ab — serverseitig, unabhängig von der App-Version.
4. **Kein Nachholen:** Der Zeitplan feuerte einmal im Jahr (`5 0 1 1 *`). **Jetzt:** täglich
   00:05 Europe/Berlin plus bei jedem Serverstart; im Januar wird ausgeführt, solange kein
   erfolgreicher Lauf protokolliert ist (idempotent).
5. **Fehlschläge unsichtbar:** nur Erfolge wurden protokolliert, „erfolgreich" kam aus einem
   nie geschriebenen Feld. **Jetzt:** jeder Lauf mit `success`/`errors` im Audit-Log; Urlaub
   und Überstunden in **einer** Transaktion (vorher getrennt, entgegen dem Kommentar).

**Nachweis:** 20 neue Tests (`yearEndRolloverHardening.test.ts`, `absenceYearSplit.test.ts`,
Test 8/8b in `vacationEntitlementBooking.test.ts`); Suite 633 grün / 5 rot — dieselben 5 wie
vor der Änderung (613/5). Simulation 01.01.2027 00:05 auf einer Kopie der Produktionssicherung vom
07.12.2026: alle Tabellen und alle Daten bis 2026 hash-gleich vorher/nachher, Übertrag 2027 =
Rest 2026 = Vorschau für alle 15 Mitarbeiter, Konto = Journal, zweiter Lauf bucht nichts.

6. **Urlaub über den Jahreswechsel wurde komplett dem Startjahr gebucht** (28.12.–08.01. zog
   auch die Januar-Tage vom alten Jahr ab und wurde abgelehnt, wenn dessen Rest nicht
   reichte). **Jetzt:** `createAbsenceRequestSplitByYear()` teilt ihn beim Anlegen am 31.12.
   in einen Antrag je Jahr — gezählt mit den Feiertagen des jeweiligen Jahres, geprüft und
   gebucht gegen das jeweilige Jahreskonto, atomar (scheitert ein Teil, entsteht keiner).
   Teile ohne Arbeitstag entfallen; die Begründung trägt „Teil i/n, Gesamtzeitraum …".
   Genehmigung, Storno und Überstunden-Gutschrift laufen unverändert, weil jeder Teil ein
   normaler Antrag ist. Nur Urlaub; andere Typen bleiben ein Antrag. Ein bestehender Antrag
   kann nicht nachträglich über den Jahreswechsel verschoben werden (HTTP 400). Praxistest auf
   der Sicherungskopie: 28.12.2026–08.01.2027 → 4 Tage aus 2026, 4 Tage aus 2027 (Neujahr und
   Hl. Drei Könige ausgenommen), Übertrag 2027 zieht von 6 auf 2 nach.

7. **Überzogener Urlaub wurde beim Jahreswechsel erlassen** (`calculateCarryover`: negativer
   Rest → Übertrag 0). **Jetzt (Anwenderentscheidung „+ und − 1:1, nichts genullt"):** ab
   Zieljahr 2027 geht der Rest 1:1 ins Folgejahr, auch im Minus (`calculateCarryoverIntoYear`)
   — bei Jahreswechsel, Kontoanlage und Nachführung, jeweils als `carryover`-Buchung im
   Journal. Admin-Eingabe: zulässig ist 0 … Vorjahresrest (ein Minus darf erlassen, keines
   erfunden werden; `assertCarryoverAllowed`). Bis 2026 unverändert. Laut Sicherung vom
   07.12.2026 ist aktuell kein Konto im Minus — die Änderung verschiebt heute keinen Wert.
   Überstunden waren nie betroffen (Saldo läuft kumulativ, Plus wie Minus). 6 neue Tests;
   Suite: dieselben 5 roten Tests wie vor allen Änderungen.

### 🔒 Security

#### Ein auf dem Testserver erzeugtes Admin-Token wurde von der Produktion akzeptiert
**Was:** Zwei Befunde der Sicherheitsprüfung vom 05.09.2026 griffen ineinander. Der
Green-Server (Port 3001) lief ohne gesetztes `DATABASE_PATH` — `deploy-staging.yml` führte
die Variable an keiner Stelle — und startete deshalb auf einer frisch angelegten
`development.db`, die `seedDatabase()` beim Start mit dem Administrator
`admin`/`admin123` bestückte. Gleichzeitig war `JWT_SECRET` auf **beiden** Instanzen nicht
gesetzt, und `server/src/utils/jwt.ts` fiel auf ein hartkodiertes
`dev-jwt-secret-change-in-production` zurück, das auch im ausgelieferten `dist/` stand.
Beide Server signierten also mit demselben bekannten Schlüssel: Wer sich auf Green als
Administrator anmeldete, hielt ein Token, das die **Produktion** annahm. Zwei
HTTP-Requests, keine besondere Fähigkeit nötig.

**Nicht ausprobiert** — die Kette folgt zwingend aus dem Quelltext. Ob sie jemand genutzt
hat, ist nicht feststellbar.

**Sofort geschehen (05.09.2026, 07:34 UTC, vor diesem Fix):** Port 3001 in der Firewall
geschlossen, Green gestoppt. Die Produktion blieb dabei unberührt und lief durch.

**Jetzt:**
- `JWT_SECRET` ist Pflicht — ohne die Variable startet der Server nicht. Der Riegel prüft
  bewusst nicht auf `production`: Green läuft mit `NODE_ENV=staging` und wäre so weiter
  offen geblieben. Stattdessen gilt eine Positivliste — Ersatzwerte nur, wenn `NODE_ENV`
  nicht gesetzt, `development` oder `test` ist.
- Beide Deploy-Workflows erzeugen das Secret einmalig und **persistieren** es in der
  jeweiligen `.env`, nicht bei jedem Deployment neu. Weil die beiden `.env` in getrennten
  Verzeichnissen liegen, bekommen Produktion und Green zwangsläufig **verschiedene**
  Schlüssel — genau das bricht die Kette.
- `deploy-staging.yml` setzt `DATABASE_PATH=/home/ubuntu/database-staging.db`. **Nicht**
  die Produktionsdatei: beide Instanzen teilen sich eine Maschine, und zwei Prozesse auf
  einer SQLite-Datei sind der Mechanismus, der die WAL des laufenden Servers abhängt.
- Der Seed legt außerhalb von Entwicklung und Test keinen Administrator mit
  Standardpasswort mehr an; ohne `SEED_ADMIN_PASSWORD` bricht der Start ab. Das Passwort
  steht auch nicht mehr im Klartext im Serverlog.

**Folge beim ersten Deployment:** Die Schlüsselrotation macht alle bestehenden Anmeldungen
ungültig — **alle Nutzer werden einmalig abgemeldet**. Beabsichtigt, und vorher
anzukündigen.

#### Feiertage konnten ohne Anmeldung angelegt und gelöscht werden
**Was:** `POST /api/holidays` und `DELETE /api/holidays/:id` trugen keine
Zugriffsprüfung, obwohl beide im Quelltext seit jeher als „Admin only" bezeichnet waren.
Das ist nicht kosmetisch: Ein Feiertag setzt das Tagessoll auf 0 Stunden und überschreibt
dabei jede andere Regel — ein erfundener oder gelöschter Feiertag verschiebt die
Überstunden **aller** Mitarbeiter.

**Jetzt:** Beide Routen liegen hinter Anmeldung und Administratorrolle. Dabei fiel der
umgekehrte Fehler auf: `/api/holidays/coverage` und die beiden `sync`-Routen prüften die
Rolle, ohne vorher das Token auszuwerten — für die Desktop-App antworteten sie deshalb
mit „Nicht angemeldet". Auch das ist behoben. Die reine Leseroute `GET /api/holidays`
bleibt unverändert offen; sie liefert deutsche Feiertage und kein Personendatum.

**Noch offen:** Vier weitere Befunde (Selbstgenehmigung von Abwesenheiten,
Gesundheitsdaten in der Teamansicht, Benachrichtigungs-IDOR, JWT prüft den Nutzerstatus
nicht) sind für Phase 15 vorgesehen; WebSocket-Authentifizierung und TLS für Phase 16,
weil beide ohne neue Desktop-Version die Clients der Fassung 1.9.1 brechen.

### 🐛 Fixed

#### Backup-Dateinamen trugen UTC statt Ortszeit — nachts den Vortag
**Was:** `createBackup()` bildete den Dateinamen über `new Date().toISOString()`. Die
Backup-Liste in der App zeigt denselben Zeitpunkt über `toLocaleString('de-DE')` in
Ortszeit. Dasselbe Backup trug dadurch zwei verschiedene Zeiten — in der Sommerzeit zwei
Stunden auseinander — und ein Backup zwischen 00:00 und 02:00 Ortszeit bekam den **Vortag**
in den Namen. Genau in diesem Fenster feuert der nächtliche Cron um 02:00.

**Warum das auffiel:** Der Anwender lud am 03.09.2026 ein Backup herunter und fand
`database-backup-2026-09-02T21-33-37-052Z.db` im Download-Ordner — die Datei war am
02.09. um 23:33 Uhr Ortszeit entstanden.

**Jetzt:** `formatDate(date, 'yyyy-MM-dd_HH-mm-ss')` wie überall sonst im Projekt —
`database-backup-2026-09-03_08-14-22.db`. `toISOString()` zur Datumsbildung ist in
`.claude/CLAUDE.md` ausdrücklich verboten; diese Stelle war übersehen worden. Der Name
bezeichnet weiterhin den **Erstellzeitpunkt**, nicht den Downloadzeitpunkt — sonst hieße
ein vier Tage alter Stand nach dem Herunterladen „heute" und würde im Ernstfall für
aktuell gehalten.

**Mitgezogen:** Der Zeitstempel löst nur noch auf Sekunden auf, deshalb hängt
`uniqueBackupPath()` bei Kollision `-2`, `-3`, … an. Cronlauf und ein gleichzeitiger Klick
auf „Jetzt Backup erstellen" hätten sonst denselben Namen bekommen und `copyFileSync`
hätte das erste stillschweigend überschrieben.

#### Doppelte Zeitzonen-Konvertierung in `getTodayString()` und Geschwistern
**Was:** `getTodayString()`, `getCurrentMonth()` und `getCurrentISOWeek()` riefen
`formatDate(getCurrentDate(), …)`. Beide Funktionen wenden `toZonedTime` an — das Datum
wurde also zweimal nach Europe/Berlin verschoben.

**Auswirkung im Betrieb: keine.** `TZ=Europe/Berlin` ist im Produktionsprozess gesetzt
(nachgeprüft am 04.09.2026 über `/proc/<pid>/environ` und `pm2 env`), und dort ist die
zweite Verschiebung ein No-Op. Der Fehler war ausschließlich latent.

**Warum trotzdem behoben:** Fehlt `TZ` — etwa nach einem `pm2 restart` ohne
`--update-env` —, läuft der Prozess in der Systemzeitzone des Servers, und die ist
`Etc/UTC`. Dann lieferte `getTodayString()` ab 22:00 Ortszeit (Sommerzeit; 23:00 in der
Winterzeit) den **Folgetag**. Bei 58 Aufrufstellen quer durch Überstunden-, Urlaubs- und
Arbeitszeitmodell-Dienste wäre das ein stiller Datumsfehler gewesen, der genau dann
zuschlägt, wenn ohnehin etwas anderes schiefgelaufen ist.

**Jetzt:** Die drei Funktionen übergeben `new Date()` direkt an `formatDate`, das die
Konvertierung ohnehin vornimmt. `getCurrentYear()` bleibt bewusst unverändert — dort liest
`getFullYear()` die lokalen Felder des verschobenen Datums und ist in beiden Zeitzonen
richtig; ein Kommentar hält das fest, damit es niemand „mitfixt".

**Abgesichert:** neuer Regressionstest `server/src/utils/timezone.test.ts` (14 Fälle rund
um die Tages-, Monats- und Jahresgrenzen, inklusive Winter- und Sommerzeit). Er läuft
grün in `Europe/Berlin`, `UTC` und `America/New_York` — vor dem Fix wäre er in UTC
durchgefallen.

#### Sicherheitskopien vor Restores wurden nie abgeräumt
**Was:** `restoreBackup()` legt vor dem Überschreiben eine Kopie
`database-before-restore-*.db` an. `listBackups()` filtert aber auf das Präfix
`database-backup-`, und `cleanOldBackups()` arbeitete auf dieser Liste — die
Sicherheitskopien fielen also durch den Filter, wurden nie gelistet und nie gelöscht. Das
Backup-Verzeichnis wuchs bei jedem Restore unbegrenzt weiter.

**Jetzt:** `cleanOldBackups()` räumt beide Sorten ab, jede mit eigenem Kontingent — 30
planmäßige Sicherungen, 10 Sicherheitskopien. Getrennt gezählt, damit eine Kette von
Restore-Versuchen nicht die regulären Sicherungen aus dem Kontingent verdrängt.
`listBackups()` liefert weiterhin nur die planmäßigen: Sicherheitskopien gehören nicht in
die Auswahlliste der Oberfläche, sonst könnte man sie als Wiederherstellungsziel anklicken.

#### Der Rollback in `restoreBackup()` bestand nur aus Kommentaren
**Was:** Der `catch`-Block enthielt `console.log('⏪ Attempting rollback...')` und zwei
Kommentarzeilen — sonst nichts. Scheiterte das Ersetzen der Datenbankdatei zwischen
`db.close()` und `reconnectDatabase()`, blieb der Server auf einer möglicherweise halb
überschriebenen Datei ohne offene Verbindung sitzen, während das Log einen Rollback
ankündigte, den es nicht gab.

**Jetzt:** Der Rollback spielt die Sicherheitskopie zurück und baut die Verbindung neu auf.
Er greift nur, wenn die Datenbankdatei überhaupt schon angefasst wurde — scheitert der
Vorgang vorher (unbekannter Dateiname, defektes Backup), ist nichts passiert und ein
Dateitausch wäre nur zusätzliches Risiko. Scheitert auch der Rollback, nennt die
Fehlermeldung den vollständigen `cp`-Befehl mit beiden Pfaden, statt den Suchenden im
Ernstfall im Blindflug zu lassen.

#### Pfad-Traversal in allen drei Backup-Routen
**Was:** `getBackupPath()` verkettete `req.params.filename` ungeprüft mit dem
Backup-Verzeichnis; Download, Restore und Delete reichten den Parameter ungefiltert durch.
`GET /api/backup/download/..%2f..%2fdatabases%2fproduction.db` hätte die
Produktionsdatenbank ausgeliefert, `DELETE` steht unmittelbar vor einem `fs.unlinkSync`.
Die als „Security check" kommentierte Zeile prüfte nur Existenz, nicht Lage. Abgeschirmt
war das allein durch `requireAuth` + `requireAdmin`.

**Jetzt:** `resolveBackupPath()` prüft, dass der Name sein eigener Basename ist, auf `.db`
endet und unterhalb des Backup-Verzeichnisses liegt. Abgelehnte Namen antworten 400 statt
500, damit ein Traversal-Versuch im Log nicht wie ein Ausfall der Anwendung aussieht.
Gegen 17 Fälle geprüft (Traversal mit `/` und `\`, absolute Pfade, `.db-shm`/`.db-wal`,
leerer Name).

**Vorbestehend, nicht neu** — gefunden bei der Untersuchung des Dateinamen-Fehlers.

#### Backup-Cron ohne Zeitzonenangabe
**Was:** `startBackupScheduler()` war der einzige der drei Zeitpläne ohne `timezone` und
lief damit in der Zeitzone des Prozesses. Solange `TZ=Europe/Berlin` gesetzt ist, stimmt
die Zeit; fällt die Variable weg, feuert das Backup um 04:00 statt 02:00 Ortszeit.
**Jetzt:** `timezone: 'Europe/Berlin'` wie bei Jahreswechsel- und Überstunden-Nachtlauf.

#### `split('/')` auf einem Windows-Pfad
`POST /api/backup` bildete den Rückgabe-Dateinamen mit `backupPath.split('/').pop()` — auf
Windows-Pfaden mit Backslashes ergab das den kompletten Pfad statt des Dateinamens. Jetzt
`path.basename()`. Auf dem Linux-Server war das folgenlos.

**Kein Fehler, zur Klarstellung:** Die `.db-shm`/`.db-wal`-Dateien, die dem Anwender im
Download-Ordner auffielen, stammen nicht aus dem Download. Die Desktop-App hat keinen
SQLite-Codepfad (kein `rusqlite`, kein SQL-Plugin); die Dateien entstehen, wenn eine
bereits heruntergeladene `.db` später als SQLite-Datenbank geöffnet wird — hier durch die
Integritätsprüfungen vom 27.08. und die Gegenprüfung vom 02.09.2026. Vollständiger Beleg
in `.planning/debug/backup-download-name-format.md`.

### 🛠️ Changed

#### Aufgeräumt: totes Backup-Skript, toter Cronjob, Doku auf den Ist-Stand
Beim Untersuchen des Dateinamen-Fehlers fielen drei Dinge auf, die alle dasselbe Muster
haben — sie beschreiben oder planen etwas, das nicht stattfindet:

**1. `scripts/database/backup.sh` entfernt.** Das Skript versprach GFS-Rotation und rief
`sqlite3 "$DB_PATH" ".backup"` auf — also genau der Fremdprozess-Zugriff, der zweimal die
WAL abgehängt hat. Es stand in keinem crontab und keinem systemd-Timer, lief also nie; sein
`DB_PATH` zeigte zudem auf `server/database.db`, den unmigrierten Altbestand von April 2026.
Gefährlich wäre es erst geworden, wenn jemand es „reaktiviert" hätte.

**2. Toter Cronjob auf dem Server entfernt.** `0 2 * * 0 sync-prod-to-staging.sh` scheiterte
bei jedem Lauf mit `Permission denied` — die Datei ist nicht ausführbar. Ihr Quellpfad
`/home/ubuntu/database-production.db` existiert überdies gar nicht (die Datenbank liegt
unter `/home/ubuntu/databases/production.db`), das Skript hätte also auch mit Ausführrecht
nur einen Fehler erzeugt. Der crontab des Servers ist jetzt leer; Sicherung des vorherigen
Stands unter `/home/ubuntu/crontab.backup-20260903.txt`.

**3. Backup-Dokumentation an vier Stellen berichtigt.** `ARCHITECTURE.md` 7.6,
`PROJECT_SPEC.md` 9.4 und NFR-REL-003, `scripts/README.md` und `PROJECT_STATUS.md`
beschrieben eine GFS-Staffelung mit `daily/`-, `weekly/`- und `monthly/`-Unterordnern und
Namen wie `database_daily_20260115_020000.db`. Tatsächlich ist das Verzeichnis flach, die
Dateien heißen `database-backup-*.db`, und die Rotation behält schlicht die letzten 30.
Ebenfalls berichtigt: `PRAGMA integrity_check` läuft **vor einem Restore**, nicht nach
jedem Backup.

**Am wichtigsten:** Die Recovery-Anleitung in `PROJECT_SPEC.md` 9.4 kopierte das Backup
nach `server/database.db` — nicht die Arbeitsdatenbank, sondern der Altbestand von April.
Wer im Ernstfall dieser Anleitung gefolgt wäre, hätte ins Leere wiederhergestellt und den
Ausfall dabei für behoben gehalten. Die Anleitung nennt jetzt den Weg über die App
(Hot-Swap, mit Sicherung und Integritätsprüfung) und für den Notfall
`/home/ubuntu/databases/production.db` bei gestopptem Server.

**Mitgezogen:** `ENV.md` listete sechs `BACKUP_*`-Umgebungsvariablen, die keine Codezeile
je gelesen hat — sie gehörten zu `backup.sh`. Der Abschnitt nennt jetzt die tatsächlichen
Fundstellen im Code.

#### Entfernt: toter Schema-Validierungsschritt im Deployment
**Was:** `server/src/scripts/validateSchema.ts` und die zugehörigen Aufrufe in
`deploy-server.yml` und `deploy-staging.yml` sind ersatzlos entfallen.

**Warum:** Das Erwartungsschema des Skripts beschrieb das Datenmodell von vor Februar 2026.
Von 22 Tabellen kannte es 9 gar nicht, bei 12 meldete es Abweichungen, nur `users` war grün —
es endete deshalb bei **jedem** Lauf mit `❌ VALIDATION FAILED`. Im Deployment war der Aufruf
mit `|| true` abgesichert und die unmittelbar folgende Zeile schrieb
`echo "✅ Schema validation completed"`: das Log meldete Erfolg, wo die Prüfung fehlschlug.

**Nachweis, dass das Skript der Defekt war und nicht die Datenbank:** Gegenprobe gegen die
bekannt intakte Sicherung `DB-Backups/production.POST-DATENKORREKTUR_20260818.db`
(`integrity_check: ok`) ergab dieselben Meldungen — identische „fehlende" Spalten in
`absence_requests`, `time_entries`, `notifications`, `vacation_balance`.

**Was den Schutz jetzt leistet:** der blockierende Migrationsschritt darüber
(`npm run migrate:prod`, bricht das Deployment mit `exit 1` ab). Für
Unverändertheitsnachweise steht `server/src/scripts/protectedTablesChecksum.ts` bereit.

**Mitgezogen:** `server/package.json` (Skripteintrag), `ARCHITECTURE.md`,
`DATABASE_MIGRATION_STRATEGY.md`, `.claude/commands/sync-green.md` — letzteres nannte den
Aufruf als Staging-Prüfschritt mit dem Vermerk „Expected: All checks pass ✅", der nie
eintreten konnte.

#### Betriebs-Härtung: Nachtlauf, Nebenläufigkeit und Skripte (Phase 9.1)
**Was:** Die nächtliche Überstunden-Neuberechnung lief bisher als eigener `npx tsx`-Prozess
über einen externen Cronjob (`fix-overtime.ts`, 03:00 Uhr). Dieser Prozess öffnete
`production.db` und schloss seine eigene Verbindung am Ende — genau der Vorgang, der die WAL
vom Dateisystem abhängte, sobald er nachts die exklusive Sperre bekam (siehe
`.planning/debug/wal-abgehaengt-20260827.md`). Ausgeliefert auf Produktion am 29.08.2026,
Server-Commit `e4866a4`:
- Der Nachtlauf läuft jetzt im Serverprozess selbst, über dieselbe Datenbankverbindung wie
  der übrige Betrieb, geplant auf 03:15 Uhr Europe/Berlin, mit Fehlerisolierung je Nutzer und
  einer Bilanzzeile im Protokoll.
- Beide externen crontab-Einträge und die zugehörigen Post-Deploy-Aufrufe sind entfernt; das
  Skript bleibt als gehärtetes Handbetriebs-Werkzeug erhalten.
- `PRAGMA busy_timeout = 5000` ist zentral gesetzt, mit echtem Nebenläufigkeitstest
  abgesichert.
- `server/scripts/` enthält keine TypeScript-Datei mehr; alle aktiven Skripte liegen typisiert
  unter `server/src/scripts/`.
- Tests für den Rebuild-Weg (`handleAbsenceDay()`, `updateOvertimeBalanceForMonth()`) und für
  `ensureOvertimeBalanceEntries()` ergänzt.

**Zur abgehängten WAL — behoben, aber die Beobachtung läuft noch:** Die Produktions-WAL war
vor dieser Auslieferung abgehängt (`(deleted)` an den Dateizeigern des Serverprozesses,
gemessen 27.08.–29.08.2026). Nach dem Deployment sind die Dateizeiger regulär verknüpft, kein
`(deleted)` mehr — der wahrscheinliche Auslöser (externer Nachtlauf) ist entfernt. Dieser
Zustand ist **nicht bereits als endgültig behoben belegt** — der Nachweis über mindestens zwei
Nächte (inklusive des 03:15-Laufs im Serverprozess) ist Gegenstand von Plan 09.1-08
(`09.1-NACHWEIS-BEOBACHTUNG.md`).

*Nachweis:* `.planning/phases/09.1-journal-backfill-und-betriebs-h-rtung/09.1-NACHWEIS-STAGING.md`
(Green) und `09.1-NACHWEIS-PRODUKTION.md` (Blue).

### 🐛 Known Issues (nicht diese Phase)

- Das Deployment vom 29.08.2026 (Lauf `33270724872`, Commit `e4866a4`) ist auf GitHub Actions
  formal als `failure` markiert, obwohl die Auslieferung inhaltlich vollständig und korrekt
  war (Migration, crontab-Bereinigung, PM2-Neustart, Scheduler/Anlauf alle erfolgreich). Der
  Health-Check-Schritt wartete nur 5 Sekunden nach dem PM2-Neustart und lief bei einem
  ungewöhnlich langen `npm install` (ca. 4 Minuten, wegen einer npm-Neuinstallation) auf einen
  Server, der noch initialisierte — `curl` scheiterte mit Exitcode 7. Eigene Nachprüfung
  (19:29:55 UTC) und unabhängige Prüfung durch den Orchestrator (19:31:48 UTC) bestätigen HTTP
  200. Siehe `deferred-items.md`, Plan 09.1-07, Befund 4.

---

## [1.9.10] - 2026-12-16

Desktop und Server (Details oben unter [Unreleased]). Keine Migration, keine Datenänderung.

### 🐛 Fixed
- **Offene Anträge zählen mit:** Beim Beantragen werden offene Anträge desselben Jahres
  abgezogen, beim Genehmigen prüft der Server das Konto erneut.

**Auslieferung belegt (16.12.2026):**
- Server: Deploy-Lauf `49906756588` grün, Server auf `2c55351`, `/api/health` ok, neue PID
  742820, WAL und SHM regulär verknüpft, `getPendingVacationDays` im ausgelieferten `dist/`.
  Vor dem Deployment keine abgehängte WAL (PID 742041).
- CI-Lauf `49906756666` grün.
- Release-Lauf `49906772639` grün, alle vier Jobs im ersten Durchgang (auch macOS).
  `latest.json` meldet 1.9.10 mit 11 signierten Plattformeinträgen; alle URLs HTTP 200.

---

## [1.9.9] - 2026-12-16

Desktop und Server (Details oben unter [Unreleased]). Keine Migration, keine Datenänderung.

### 🐛 Fixed
- **Resttage nicht mehr doppelt verfügbar:** Für das nächste Jahr zählt der Übertrag bei
  neuen Anträgen erst ab dem 01.01. (Server prüft, App zeigt dasselbe).
- **Urlaubskonto im Antrag als Tabelle:** eine Zeile je Jahr mit Verfügbar, Benötigt,
  Danach; Fehlbetrag rot, eine kurze Zeile darunter.

**Auslieferung belegt (16.12.2026):**
- Server: Deploy-Lauf `49894392193` grün (Commit `5c6bff4`), Server steht auf `cbb5098`.
  `/api/health` ok, neue PID 742041, WAL und SHM regulär verknüpft, `availableForNewVacation`
  im ausgelieferten `dist/`. Vor dem Deployment keine abgehängte WAL (PID 738299).
- Release-Lauf `49894421464`: Windows und Linux im ersten Durchgang grün, beide macOS-Jobs
  wieder ohne Schritt abgebrochen („not acquired by Runner … after multiple attempts“, GitHub
  meldet Kapazitätsengpass bei macOS). Repository ist öffentlich, Actions-Minuten sind also
  nicht die Ursache. Erneuter Lauf nur der fehlgeschlagenen Jobs grün.
- `latest.json` meldet 1.9.9 mit 11 signierten Plattformeinträgen; alle URLs liefern HTTP 200.
- CI-Lauf `49894392606` scheiterte wieder nur an „Check for hardcoded localhost URLs“
  (vorbestehend, siehe v1.9.7).
- Funktionstest auf der Produktion (Login, Buchung) nicht durchgeführt: keine Zugangsdaten
  für die Produktion in dieser Sitzung.

---

## [1.9.8] - 2026-12-16

Nur Desktop, kein Server-Deployment, keine Datenänderung (Details oben unter [Unreleased]).

### 🐛 Fixed
- **Fehlbetrag sofort sichtbar:** Der Antragsdialog zeigt je Urlaubskonto verfügbar, benötigt
  und „Danach übrig“ oder rot „Es fehlen N Tage“; „Urlaub beantragen“ ist dann gesperrt.
- Best-Practice-Zeile entfernt, Hinweis zum Jahreswechsel gekürzt.

**Auslieferung belegt (16.12.2026):**
- Release-Lauf `49858275323`: Windows und Linux im ersten Durchgang grün. Beide macOS-Jobs
  wurden ohne einen einzigen Schritt abgebrochen („The job was not acquired by Runner of type
  hosted even after multiple attempts“, GitHub-Kapazität für macOS). Ein erneuter Lauf nur
  der fehlgeschlagenen Jobs war grün.
- Es liegen `.dmg` (x64 und aarch64), `.exe`, `.msi`, `.AppImage`, `.deb` und `.rpm` vor.
- `latest.json` meldet Version 1.9.8 mit 11 signierten Plattformeinträgen; alle URLs liefern
  HTTP 200. Zwischen erstem Lauf und erneutem Lauf fehlten die macOS-Einträge darin.
- Kein Server-Deployment. Der CI-Lauf `49858268557` scheiterte wieder an „Check for
  hardcoded localhost URLs“ (vorbestehend, siehe v1.9.7).

---

## [1.9.7] - 2026-12-16

Nur Desktop, kein Server-Deployment, keine Datenänderung (Details oben unter [Unreleased]).

### 🐛 Fixed
- **Antragsdialog zeigt das Konto des Urlaubsjahres:** „Verfügbar 2027: X Urlaubstage“ bei
  einem Urlaub im Folgejahr statt des Rests des laufenden Jahres; bei Urlaub über Silvester
  beide Konten. Die Vorprüfung misst jedes Jahr am eigenen Konto.

**Auslieferung belegt (16.12.2026):**
- Der Release-Lauf `49784649182` war auf allen Build-Zielen grün.
- Es liegen `.dmg` (x64 und aarch64), `.exe`, `.msi`, `.AppImage`, `.deb` und `.rpm` vor.
- `latest.json` meldet Version 1.9.7 mit 11 signierten Plattformeinträgen; alle URLs liefern
  HTTP 200.
- Kein Server-Deployment (nur `desktop/` geändert). Der CI-Lauf `49784644415` scheiterte wie
  schon bei v1.9.6 an „Check for hardcoded localhost URLs“ wegen
  `desktop/src/lib/tauriHttpClient.test.ts` (vorbestehend, nicht Teil dieser Änderung).

---

## [1.9.6] - 2026-12-16

App-Teil zur Umstellung der Urlaubstage ab Stichtagsjahr. Die Serverseite ist seit `0cf8f2f`
live (Details oben unter [Unreleased]). Keine Datenänderung durch das Release.

### ✨ Added
- **„Neue Urlaubstage gelten ab"** in „Benutzer bearbeiten“, sichtbar sobald sich die
  Urlaubstage ändern. Zur Wahl stehen der 01.01. des nächsten Jahres (empfohlen) und das
  laufende Jahr. Ein Hinweis erklärt jeweils, was mit dem laufenden Urlaubskonto und dem
  Resturlaub passiert.

**Hinweis:** Clients bis v1.9.5 funktionieren weiter. Der Server wendet bei ihnen
automatisch „ab nächstem Jahr“ an; das laufende Konto bleibt unberührt.

**Auslieferung belegt (16.12.2026):**
- Der Release-Lauf `49775384033` war auf allen vier Build-Zielen grün.
- Es liegen `.dmg` (x64 und aarch64), `.exe`, `.msi`, `.AppImage`, `.deb` und `.rpm` vor.
- `latest.json` meldet Version 1.9.6 mit 11 signierten Plattformeinträgen; alle URLs liefern
  HTTP 200.
- Der Server-Deploy `0cf8f2f` lief ohne Migration, die WAL war vor und nach dem Neustart
  verknüpft.

---

## [1.9.5] - 2026-12-14

App-Teil zu Sonderurlaub und zur Abwesenheitsliste. Die Serverseite ist seit `81a3de0` live
(Details oben unter [Unreleased]). Keine Datenänderung durch das Release.

### ✨ Added
- **Sonderurlaub vergeben** (nur Admins): Art „Sonderurlaub (bezahlt)" im Abwesenheitsformular,
  Feld „Bemerkung (optional)", Vorschau der Gutschrift, Knopf „Sonderurlaub eintragen".
- **Anzeige:** eigene Farbe und Symbol in allen Kalenderansichten und Legenden, Typfilter,
  Listeneintrag „Vergeben von … am … · bezahlt, kein Abzug vom Urlaubskonto", eigene Zeile in
  Berichte → Abwesenheiten. Kollegen sehen fremden Sonderurlaub neutral als „Abwesend".
- **Jahresauswahl auf der Abwesenheitsseite:** Admin „Aktuell & kommend", Mitarbeiter
  „Alle Jahre", dazu jedes Jahr einzeln. „Ausstehend" zählt immer alle Jahre; liegen offene
  Anträge außerhalb der Auswahl, erscheint ein Hinweis mit Sprung dorthin.

### 🐛 Fixed
- **Kalender:** `useCalendarAbsences` fragte pro Jahr mit `limit=100` an — jetzt ohne Obergrenze.
- **Wochenansicht:** unbekannte Arten bekamen die Farbe von „unbezahlt" — jetzt neutral.
- Debug-Ausgaben, `any` und eine fehlerhafte Hook-Reihenfolge auf der Abwesenheitsseite entfernt.

**Auslieferung:** Release-Lauf 49302570505. Windows und Linux im ersten Versuch; beide
macOS-Jobs bekamen von GitHub zweimal keinen Rechner („not acquired by Runner … capacity
constraints", kein Schritt ausgeführt) — nur die abgebrochenen Jobs neu gestartet, Apple Silicon
im 3., Intel im 4. Versuch erfolgreich. `latest.json` (über `releases/latest` abgerufen):
Version 1.9.5, 11 Einträge — Windows (exe/msi), Linux (AppImage/deb/rpm), macOS aarch64 und
x86_64, alle signiert und auf `/download/v1.9.5/`.

**Hinweis:** Clients bis v1.9.4 zeigen fremden Sonderurlaub („absent") mit Rückfallfarbe —
Sonderurlaub deshalb erst vergeben, wenn die Kollegen aktualisiert haben (Auto-Update).

---

## [1.9.4] - 2026-12-07

Reine Anzeige. Keine Serveränderung, keine Datenänderung.

### 🐛 Fixed

#### Dashboard zeigt den Überstunden-Übertrag aus dem Vorjahr
**Was:** `BalanceSummaryWidget.tsx` setzte den Übertrag fest auf `0` („We don't have this data
from the new endpoint") — obwohl `GET /api/overtime/balance/:userId/year/:year` ihn als
`carryoverFromPreviousYear` liefert. Zusätzlich zeigte „Saldo {Jahr}" denselben Wert wie der
Gesamtsaldo. Folge ab dem 01.01.2027: Wer mit +40 h aus 2026 kam, sah „Saldo 2027: +40 h"
ohne Übertragszeile — als hätte er das im neuen Jahr erarbeitet. Der Gesamtsaldo war immer
richtig.
**Jetzt:** `useOvertimeReport` reicht `carryoverFromPreviousYear` durch; das Widget zeigt
„Übertrag aus {Vorjahr}", „Erarbeitet {Jahr}" (= Gesamt − Übertrag) und den unveränderten
Gesamtsaldo. Nachgerechnet auf der Sicherung vom 07.12.2026: alle 15 aktiven Konten heute mit
Übertrag 0 (Einstellung 2026) — Anzeige heute unverändert; ab Januar z. B. Übertrag
+264,50 h / Erarbeitet 0,00 h / Gesamt +264,50 h.

#### Veralteter Hinweis „max. 5 Tage" in der Urlaubs-Massenanlage
Text in `BulkInitializeModal.tsx` an die Regel ab 2027 angepasst (1:1, auch im Minus).

---

## [1.9.3] - 2026-12-07

Desktop-Nachzug zu Punkt 7 oben (Urlaubsübertrag 1:1 auch im Minus). Keine Datenänderung.

### 🐛 Fixed

#### Admin-Formular „Urlaubskonto bearbeiten" lässt negativen und halben Übertrag zu
**Was:** Das Formular wies jeden negativen Übertrag ab („Übertrag darf nicht negativ sein")
und schnitt Nachkommastellen mit `parseInt` ab. Mit dem Minus-Übertrag ab 2027 hätte ein
Admin ein solches Konto nicht mehr speichern können (auch nicht, um nur den Anspruch zu
ändern), und ein Übertrag von 2,5 Tagen wäre beim Speichern still zu 2 geworden.
**Jetzt:** `parseFloat`, `step="any"`, kein `min`; den zulässigen Bereich prüft der Server.
`npx tsc --noEmit` sauber.

---

## [1.9.2] - 2026-12-07

Desktop-Nachzug zu Punkt 6 oben (Urlaub über den Jahreswechsel). Keine Serveränderung, keine
Datenbankmigration, keine Änderung an Bestandsdaten.

### 🐛 Fixed

#### Urlaubsantrag über den Jahreswechsel wurde im Formular blockiert
**Was:** Das Antragsformular verglich die **Gesamttage** eines Urlaubs mit dem Rest des
**laufenden** Jahres (`AbsenceRequestForm.tsx`, `useBalances.ts:28`). Ein Urlaub
28.12.2026–08.01.2027 (8 Tage) wurde bei 6 Tagen Rest mit „Du hast nur noch 6 Urlaubstage
verfügbar" abgewiesen, obwohl der Server ihn in 4 Tage 2026 + 4 Tage 2027 aufteilt und annimmt.
Ein Urlaub ganz im Folgejahr wurde ebenfalls am Rest des laufenden Jahres gemessen.

**Jetzt:** Prüfung je Kalenderjahr wie auf dem Server (`utils/vacationYearSplit.ts`). Geprüft
wird nur, was das Formular sicher kennt — den Rest des laufenden Jahres; alle anderen Jahre
prüft der Server verbindlich. Die Vorschau zeigt bei Jahreswechsel „davon 2026: 4 Tage · 2027:
4 Tage", und nach dem Absenden meldet die App, welche Teilanträge angelegt wurden.

**Nachweis:** `npx tsx src/utils/vacationYearSplit.test.ts` (10 Fälle, u. a. Praxisfall
28.12.–08.01. mit Feiertagen = 4 + 4 Tage), `timeUtils.periods.test.ts` unverändert grün,
`npx tsc --noEmit` sauber.

---

## [1.9.1] - 2026-08-28

Fehlerbehebung. Zwei Defekte aus dem Vorfall vom 27.08.2026, beide mit Regressionstests
abgesichert. Keine fachlichen Änderungen, keine Datenbankmigration.

### 🐛 Fixed

#### Heruntergeladene Datenbank-Sicherungen sind wieder brauchbar
**Was:** Sicherungen, die über „Datenbank Backups" → „Herunterladen" geholt wurden, ließen sich
nicht öffnen. Sie kamen um 8–10 % zu groß und mit zerstörtem Inhalt an. Betroffen war
ausschließlich dieser eine Weg — die Sicherungen **auf dem Server waren zu jeder Zeit
einwandfrei**, und die Funktion, die sie anlegt, war nie fehlerhaft.

**Ursache:** Der HTTP-Client der Desktop-App las jede Serverantwort als Text (`response.text()`)
und baute sie danach neu auf. Bei Textinhalten ist das folgenlos; bei einer Binärdatei wird jedes
Byte, das keine gültige UTF-8-Sequenz bildet, durch ein Ersatzzeichen ersetzt und ist
unwiederbringlich verloren. Der Körper wird jetzt immer unverändert als Bytes durchgereicht; der
Content-Type entscheidet nur noch darüber, was ins Protokoll geschrieben wird.

**Nicht betroffen:** CSV- und DATEV-Exporte. Beide Routen senden `text/csv; charset=utf-8`, und
UTF-8-Text übersteht den alten Weg verlustfrei.

*Abgesichert durch `desktop/src/lib/tauriHttpClient.test.ts` (6 Fälle). Gegenprobe gegen den
alten Code: 3 Fälle schlagen fehl, die Binärdaten kommen mit 66 statt 36 Bytes an — exakt das
Schadensbild.*

#### Der Server setzt beim Beenden einen Prüfpunkt
**Was:** Beim Herunterfahren schrieb der Server sein Schreibprotokoll (WAL) nicht in die
Hauptdatei zurück und schloss die Datenbankverbindung nicht. Im Regelfall war das folgenlos —
die WAL bleibt liegen und wird beim nächsten Start eingelesen. Gefährlich wurde es, wenn die
WAL-Datei zuvor durch einen Fremdzugriff aus dem Dateisystem gelöst worden war: dann hing sie
allein am offenen Dateizeiger des Prozesses und wäre mit ihm verschwunden.

**Jetzt:** `SIGTERM` und `SIGINT` lösen `wal_checkpoint(TRUNCATE)` und `close()` aus, bevor der
Prozess endet. Der Prüfpunkt läuft sofort und nicht im Rückruf des Servers, weil PM2 nach
1600 ms mit `SIGKILL` nachsetzt und offene WebSocket-Verbindungen das Schließen beliebig lange
hinhalten können. Während des Herunterfahrens verweigert die Verbindungsschicht den
automatischen Wiederaufbau, damit ein noch feuernder Cron-Lauf nicht kurz vor Schluss eine
frische WAL anlegt.

*Abgesichert durch `server/src/database/connection.shutdown.test.ts` (3 Fälle) auf einer eigenen
Temp-Datenbank.*

*Vorfall und Untersuchung: `.planning/debug/wal-abgehaengt-20260827.md`*

---

## [1.9.0] - 2026-08-26

**Milestone v3.0 — Historisierte Arbeitszeitmodelle.** Eine Änderung der Wochenstunden gilt ab
einem Stichtag, statt rückwirkend die gesamte Vergangenheit neu zu rechnen.

### ✨ Added

#### Arbeitszeitmodelle mit Stichtag statt einem einzigen Stammdatensatz
**Was:** Bisher trug ein Mitarbeiter genau einen Satz Wochenstunden. Wurde er geändert, rechnete
das System die komplette Vergangenheit mit den neuen Stunden nach — ein Wechsel von 40 auf 20
Stunden verschob rückwirkend jeden Monat. Ab dieser Fassung führt das System für jeden
Mitarbeiter eine Kette von Zeiträumen mit jeweils eigenen Wochenstunden und eigenem Wochenplan.
Die Sollstunden eines Tages kommen aus dem Zeitraum, der an diesem Tag galt. Was vor dem
Stichtag gerechnet wurde, bleibt unangetastet.

**Für den Bestand:** Jeder vorhandene Mitarbeiter erhält beim Update automatisch einen ersten
Zeitraum ab seinem Eintrittsdatum mit genau den Werten, die bisher hinterlegt waren. Die Salden
ändern sich dadurch nicht.

#### Stundenwechsel ab Datum — mit Vorschau vor dem Speichern
**Was:** Neuer Dialog „Stundenwechsel" in der Mitarbeiterbearbeitung. Der Stichtag darf in der
Zukunft **oder** in der Vergangenheit liegen — ein Vertrag, der seit dem 01.07. gilt, aber erst
im September eingetragen wird, rechnet ab dem 01.07. neu und lässt alles davor stehen.

Vor dem Speichern zeigt eine Vorschau, was der Wechsel bewirkt: Sollstunden vorher und nachher
sowie die Saldoänderung, die sich daraus ergibt. Der Wert der Vorschau ist derselbe, der danach
im Konto steht — beide kommen aus derselben Rechnung, nicht aus einer Schätzung.

#### Die Differenz erscheint als eigene Buchung im Kontoauszug
**Was:** Der bestehende Überstundensaldo wird bei einem Wechsel **nicht** umgerechnet — Stunden
bleiben Stunden. Die durch den neuen Maßstab entstehende Differenz wird stattdessen als eigene,
nachvollziehbare Zeile im Überstunden-Kontoauszug gebucht, mit Begründung und Bezug auf den
Zeitraum. Wer nachvollziehen will, warum sich der Saldo bewegt hat, findet die Zeile statt einer
stillen Verschiebung.

#### „Stammdaten korrigieren" als getrennte Aktion mit Pflichtbegründung
**Was:** Für den Fall, dass die hinterlegten Stunden von jeher falsch waren, gibt es einen
eigenen Weg mit eigener Warnung. Er ist bewusst vom Stundenwechsel getrennt: Der Wechsel bildet
eine tatsächliche Änderung ab, die Korrektur einen Eingabefehler. Eine Korrektur ohne Begründung
wird abgewiesen.

#### Zeiträume bearbeiten und löschen — mit Storno statt Löschung
**Was:** Ein versehentlich eingetragener Wechsel lässt sich löschen; danach entsprechen die
Überstunden exakt dem Stand davor, und die entstandene Lücke in der Zeitraum-Kette wird
geschlossen. Die zugehörigen Buchungen werden dabei **storniert, nicht gelöscht** — der
Kontoauszug zeigt Buchung und Gegenbuchung als zusammengehöriges Paar mit gemeinsamer
Belegnummer, nicht eine bereinigte Lücke. Vor dem Löschen zeigt eine Bestätigung, welche
Buchungen storniert werden und wie sich der Saldo ändert.

#### Erweiterter Überstunden-Kontoauszug
**Was:** Der Auszug weist stornierte und stornierende Buchungen als solche aus, verlinkt zwischen
beiden und zählt die Gegenbuchung nicht doppelt in den Saldo.

### 🔄 Changed

#### Wochenstunden lassen sich nicht mehr an der Historie vorbei ändern
**Was:** Die allgemeine Mitarbeiterbearbeitung nimmt keine Änderung der Wochenstunden oder des
Wochenplans mehr entgegen — dieser Weg hätte die Zeitraum-Kette umgangen und die Vergangenheit
wieder rückwirkend verschoben. Stunden ändert man ab jetzt ausschließlich über „Stundenwechsel"
(für eine echte Änderung ab einem Stichtag) oder „Stammdaten korrigieren" (für einen
Eingabefehler). Alle übrigen Felder der Mitarbeiterbearbeitung verhalten sich unverändert.

#### Ein einziger Rechenweg für die Sollstunden
**Was:** Vor dem Umbau ermittelten mehrere Stellen die Soll-Arbeitszeit unabhängig voneinander,
was zu abweichenden Überstundenwerten zwischen Dashboard und Berichten führen konnte. Alle
Stellen laufen jetzt über dieselbe Auflösung. Für denselben Mitarbeiter und Monat zeigen
Dashboard und Berichte denselben Wert.

### 🐛 Fixed

#### Der Saldo über dem Kontoauszug rechnete in die Zukunft, die Liste darunter nicht
**Issue:** Die Kopfzeile summierte bis zum Monatsende, die Buchungsliste darunter nur bis heute.
Beide Zahlen widersprachen sich, und in einem gemessenen Fall wurde der Saldo um 8:00 h zu
niedrig angezeigt.
**Fix:** Beide Wege decken jetzt einheitlich auf den heutigen Tag.

#### Ein noch nicht begonnener Monat wies Überstunden aus
**Issue:** Ein Monat in der Zukunft zeigte einen Minussaldo über die noch gar nicht geleisteten
Sollstunden. Über alle aktiven Mitarbeiter gemessen: 41 von 62 Monatswerten betroffen, danach 0.
**Fix:** Die Deckelung auf den heutigen Tag greift jetzt auch an dieser Stelle.

#### Eine Krankmeldung wurde nicht gutgeschrieben
**Issue:** Beim Eintragen einer Krankmeldung unterblieb die Neuberechnung der betroffenen Monate;
die Gutschrift entstand nur durch einen nächtlichen Nachlauf. Solange dieser ausgesetzt war,
blieb eine neu eingetragene Krankmeldung ohne Wirkung auf den Saldo.
**Fix:** Der Krankmeldungs-Weg führt dieselbe Neuberechnung aus wie der reguläre
Genehmigungsweg.

#### Nach dem Löschen einer genehmigten Abwesenheit wurde nicht neu gerechnet
**Issue:** Ein Programmierfehler in der Neuberechnungsroutine wurde von einer Fehlerbehandlung
verschluckt — die Neuberechnung lief nie, ohne dass es auffiel.
**Fix:** Behoben; die Neuberechnung läuft.

#### Der Historien-Export enthielt abgelehnte Anträge und stillgelegte Konten
**Issue:** Der Export filterte weder den Antragsstatus noch gelöschte Mitarbeiter. Im Bestand
betraf das 15 abgelehnte Anträge und 5 stillgelegte Konten.
**Fix:** Der Export filtert jetzt beides — wie der DATEV-Export es bereits tat.

#### Ein deaktivierter Mitarbeiter ließ sich nicht wieder aktivieren
**Issue:** Die Reaktivierung antwortete mit „nicht gefunden"; zudem waren deaktivierte
Mitarbeiter in der Liste weder sichtbar noch bearbeitbar. Wer jemanden deaktiviert hatte, kam
nicht mehr zurück.
**Fix:** Reaktivierung funktioniert, deaktivierte Mitarbeiter sind über den Statusfilter
erreichbar und tragen die Schaltflächen „Bearbeiten" und „Reaktivieren".

#### Die Mitarbeiterliste zeigte die alten Stammdaten statt der gültigen Wochenstunden
**Issue:** Die Anzeige nannte die Wochenstunden aus den Stammdaten (40 h), während der gültige
Zeitraum 30 h trug und die Rechnung dem Zeitraum folgte. Das Datum kam aus dem Zeitraum, die
Zahl aus den Stammdaten.
**Fix:** Anzeige und Rechnung folgen beide dem heute gültigen Zeitraum.

#### Ein Fehler beim DATEV-Export erschien als roher Programmtext
**Issue:** Die Fehlermeldung landete unverarbeitet als JSON im Hinweisfenster — sie erschien,
lesbar war sie nicht.
**Fix:** Fünf mögliche Antwortformen geprüft, alle ergeben jetzt einen deutschen Satz.

#### „Stornieren" meldete „abgelehnt"
**Issue:** Der Bedienweg hieß „Stornieren", die Erfolgsmeldung danach „Abwesenheitsantrag
abgelehnt" — drei verschiedene Wörter für einen Vorgang.
**Fix:** Schaltfläche und Meldung sprechen jetzt einheitlich von Stornierung. (Intern speichert
die Datenbank den Vorgang weiterhin als Ablehnung; das bleibt für eine spätere Fassung offen.)

#### Der Hinweis auf einen kollidierenden Zeitraum war nie sichtbar
**Issue:** Die Markierung lag vollständig unter dem Wechsel-Dialog und wurde beim Schließen
gelöscht — sie erreichte den Anwender nie.
**Fix:** Der Hinweis erscheint im Dialog selbst, und die Markierung überlebt dessen Schließen.

#### Sechs Stellen mit zu schwachem Kontrast, zwei zu kleine Schaltflächen
**Issue:** Über hellen und dunklen Modus hinweg unterschritten sechs Textstellen den
Kontrastmindestwert — die schwerste davon die Saldoänderung im Vorschaupanel, also genau die
Zahl, auf die es beim Stundenwechsel ankommt. Die Schaltflächen „Korrigieren" und „Löschen" in
der Zeitraum-Liste waren zudem kleiner als die empfohlene Mindestfläche.
**Fix:** Alle sechs Kontraste angehoben, beide Schaltflächen auf mindestens 32 × 32 px.

---

## [1.8.0] - 2026-08-20

### ✨ Added

#### Urlaubs-Kontoauszug für Mitarbeiter und Admin
**Was:** Neuer Endpunkt `GET /api/vacation-transactions` liefert das Urlaubs-Journal (jede
Buchung: Anspruch, Übertrag, Antrag, Storno, Korrektur, Verfall) inklusive laufendem Saldo — mit
serverseitiger Rollenprüfung: Mitarbeiter sehen ausschließlich ihr eigenes Konto, Admins jedes
Konto nach Jahr gefiltert. Auf der Abwesenheiten-Seite zeigt ein neuer Kontoauszug das eigene
Konto mit Jahreswahl; in der Urlaubskonto-Verwaltung öffnet ein Button „Auszug" je
Mitarbeiterzeile denselben Auszug für das dort gewählte Jahr. Jede Antragsbuchung verlinkt auf
den auslösenden Abwesenheitsantrag (Zeitraum, Typ, Status, Tage). Admin-Korrekturbuchungen
verlangen jetzt eine Pflichtbegründung (min. 5 Zeichen), die im Auszug als Beschreibung
erscheint.

### 🐛 Fixed

#### `GET /api/vacation-balances/:userId` gab fremde Urlaubskonten heraus
**Issue:** Jeder angemeldete Nutzer konnte über diesen Endpunkt das Urlaubskonto eines beliebigen
anderen Mitarbeiters abrufen (IDOR).
**Fix:** Eigentümerprüfung ergänzt — Nicht-Admins erhalten für fremde `userId` jetzt `403` statt
der Kontodaten.

#### Saldo-Kette im Kontoauszug riss bei rückdatierten Buchungen
**Issue:** Der Auszug sortierte nach fachlichem Datum, zeigte aber den in Erzeugungsreihenfolge
fortgeschriebenen Saldo — bei rückdatierten (rückwirkend erzeugten) Buchungen widersprach die
Saldo-Spalte der Kopfzeile.
**Fix:** Anzeige-Sortierung auf `createdAt DESC` umgestellt; die fachliche Chronologie des
Konsistenzprüfers (`date ASC`) bleibt unverändert.

---

## [1.7.3] - 2026-08-18

### 🐛 Fixed

#### Urlaubstage gingen beim Ablehnen eines bereits genehmigten Antrags verloren
**Issue:** Wurde ein genehmigter Urlaubsantrag nachträglich abgelehnt (Stornierung), blieben die
Tage vom Urlaubskonto abgezogen. Betroffen in Produktion: Carmen Rothemund (6 Tage, Resturlaub
stand auf −1), Benedikt Jochem (10 Tage aus zwei Anträgen).

**Root Cause:**
- `rejectAbsenceRequest()` berechnete im Zweig `wasApproved` nur die Überstunden neu
- Die Gegenbuchung auf `vacation_balance.taken` fehlte vollständig
- `deleteAbsenceRequest()` machte es korrekt — nur der Ablehnungspfad buchte ohne Gegenbuchung
- Kein späterer Code-Pfad heilte den Zustand, auch das Löschen des Antrags nicht

**Fix:**
- `revertBalancesAfterDeletion()` wird beim Ablehnen genehmigter Anträge aufgerufen
- Behebt zugleich eine Doppelbuchung: `pending → approved → rejected → approved` ergab bisher
  `taken = 2 × Tage`

#### Mitarbeiter mit 0 Urlaubstagen erhielten ein Konto über 30 Tage
**Issue:** Wurde ein Mitarbeiter bewusst mit 0 Urlaubstagen angelegt, speicherte das System den
Stammsatz korrekt mit 0, legte aber ein Urlaubskonto über 30 Tage an. Betroffen: 6 Konten mit
zusammen 175,5 nie gewährten Tagen.

**Root Cause:**
- `routes/users.ts` nutzte `data.vacationDaysPerYear || 30` — in JavaScript ergibt `0 || 30` den
  Wert 30, die eingegebene Null wurde verschluckt
- Bei unterjährigem Eintritt floss die 30 zusätzlich in die Pro-rata-Berechnung
  (Beispiel: Eintritt 27.02. → `308/365 × 30` = 25,5 statt 0)
- `VacationBalanceEditModal.tsx` hatte denselben Fehler: Ein Konto mit 0 Tagen öffnen und
  speichern schrieb 30 zurück

**Fix:**
- `??` statt `||` an allen betroffenen Stellen — 0 ist ein gültiger Wert
- Der Konto-Dialog schlägt bei neuen Konten den Jahresanspruch des Mitarbeiters vor statt einer
  festen 30 (`defaultEntitlement`)

#### Urlaubsanspruch wurde rückwirkend für abgeschlossene Jahre überschrieben
**Issue:** Änderte ein Admin den Jahresurlaub, wurde der Anspruch **aller** Jahre überschrieben —
auch abgeschlossener. Beispiel: Eine Anhebung von 12 auf 13 Tage im Februar 2026 änderte
nachträglich auch den Anspruch für 2025.

**Fix:** `updateVacationEntitlementForUser()` passt nur noch das laufende und künftige Jahre an.

#### Genehmigen/Ablehnen ohne Transaktionsklammer
**Issue:** Statuswechsel und Kontobuchung liefen ohne gemeinsame DB-Transaktion. Schlug ein
späterer Schritt fehl, war der Status bereits festgeschrieben.

**Fix:** Statuswechsel und Gegenbuchung laufen in einer `db.transaction()`.

#### Einmalige Überstundenbuchungen wurden beim Monats-Rebuild gelöscht
**Issue:** `rebuildTransactionsForMonth()` löschte **alle** Transaktionen des Monats ohne
Typfilter, erzeugte aber nur die abgeleiteten neu. Einmalig gebuchte Sätze — `compensation`
(Überstunden-Ausgleich), `correction` (manuelle Admin-Korrekturen), `carry_over`, `payout` —
verschwanden dauerhaft. In Produktion: 0 `compensation`-Buchungen bei 3 genehmigten Anträgen.

**Fix:** Nur noch rekonstruierbare Typen werden gelöscht; einmalige Buchungen bleiben erhalten.

**Hinweis:** Dass der Überstunden-Ausgleich den Saldo gar nicht erst erreicht, ist ein separater
Defekt des Dual Calculation Systems und in diesem Durchgang **nicht** behoben.

**Analyse:** `.planning/debug/urlaubstage-bei-ablehnung-verloren.md`

### 🔧 Datenkorrektur Produktion

Die durch die obigen Fehler entstandenen Falschbestände wurden korrigiert (Backup vorher,
Sollwerte unabhängig nachgerechnet, in einer DB-Transaktion):

| Mitarbeiter | Änderung | Resturlaub |
|---|---|---|
| Carmen Rothemund | `taken` 21 → 15 | −1 → **5** |
| Benedikt Jochem | `taken` 23 → 13 | 5 → **15** |
| 6 Mitarbeiter mit 0 Urlaubstagen laut Stammdaten | `entitlement` 2026+2027 → 0 | **0** |

Gesamt verbleibender Urlaub 2026: 257,5 → **98 Tage**. Anspruch stimmt jetzt bei allen 16
aktiven Mitarbeitern mit den Stammdaten überein, der Abgleich der genommenen Tage gegen die
genehmigten Anträge ergibt keine Abweichung mehr.

### 🛠️ Infrastruktur

#### Produktionsdatenbank war nicht mehr neustartfähig
Zwei verwaiste WAL-Dateien (vom 09.02. und 06.05.) führten dazu, dass jeder **neue**
Verbindungsaufbau zur Produktionsdatenbank mit `SQLITE_CORRUPT` scheiterte. Der laufende
Server funktionierte nur weiter, weil sein Prozess seit April gelöschte Dateihandles offen
hielt — ein Neustart, Reboot oder Deployment hätte das System lahmgelegt.

**Ursache:** Der nächtliche Cronjob `fix-overtime.ts` öffnete dieselbe Datenbank über den
Symlink `server/database.db` ohne gesetztes `DATABASE_PATH`. SQLite legt die WAL-Datei neben
dem geöffneten Pfad an — zwei Prozesse arbeiteten damit mit getrennten WAL/SHM-Dateien auf
einer Datenbank.

**Behoben:** Verwaiste WAL/SHM in Quarantäne, `REINDEX` gegen zwei defekte Indizes
(`integrity_check: ok`), Cronjob deaktiviert. Kein Datensatz verloren.

**Details:** `.planning/debug/db-stabilisierung-20260818.md`

---

## [1.7.2] - 2026-04-02

### 🐛 Fixed

#### Notiz-Feld beim Anlegen einer Zeiterfassung wurde nicht gespeichert
**Issue:** Das Feld "Beschreibung" im Dialog "Zeit erfassen" wurde nicht in der Datenbank gespeichert und erschien nicht im Listing unter "Notiz".

**Root Cause:**
- `TimeEntryForm.tsx` sendete das Feld als `description` an die API
- Der Server-Endpoint erwartet jedoch `notes` (konsistent mit DB-Schema und Bearbeiten-Dialog)
- Der Wert wurde vom Server ignoriert und nie gespeichert

**Fix:**
- API-Feldname von `description` auf `notes` korrigiert
- Label von "Beschreibung" auf "Notiz" vereinheitlicht (konsistent mit Bearbeiten-Dialog und Listing-Spalte)

---

## [1.7.1] - 2026-03-06

### 🐛 Fixed

#### White Screen Bug beim Suchen in Mitarbeiter-Tab
**Issue:** Tippen im Suchfeld des Mitarbeiter-Tabs führte zu White Screen (App Crash)

**Root Cause:**
- Filter-Logik in `UserManagementPage.tsx:84` versuchte `.toLowerCase()` auf `null` `email` Field auszuführen
- Keine Null-Checks für optionales `email` Feld
- TypeError: `null is not an object (evaluating 'u.email.toLowerCase')`

**Fix:**
```typescript
// Vorher (❌ Crash):
u.email.toLowerCase().includes(query) ||

// Nachher (✅ Safe):
(u.email?.toLowerCase() ?? '').includes(query) ||
```

**File Changed:**
- `desktop/src/pages/UserManagementPage.tsx` - Optional chaining & nullish coalescing für email search filter

**Benefits:**
- ✅ Suche funktioniert auch für User ohne Email
- ✅ Kein App Crash mehr beim Tippen
- ✅ TypeScript Strict Mode konform

**Location:** desktop/src/pages/UserManagementPage.tsx:84

---

## [1.7.0] - 2026-03-01

### 🚀 Added (2026-02-14)

#### Backup Download Feature
**Feature:** Admins können Backup-Dateien lokal herunterladen

**Implementation:**
- **Backend:** Neue Download-Route `GET /api/backup/download/:filename`
  - Security: `requireAuth` + `requireAdmin` (nur Admins haben Zugriff)
  - Nutzt Express `res.download()` für File-Transfer
  - Validation: File existence check, nur Dateien aus BACKUP_DIR
  - Helper-Funktion `getBackupPath()` in backupService.ts

- **Frontend:** Download-Button in BackupPage
  - Nutzt `universalFetch()` für Tauri-Kompatibilität (Session Cookies)
  - Download via `downloadBlob()` utility (Browser-kompatibel)
  - Toast Notifications für Success/Error
  - Loading State während Download
  - Grüner Button mit Download-Icon neben Restore/Delete

**Benefits:**
- ✅ Lokale Sicherheitskopien für Admins
- ✅ Archivierung außerhalb des Servers
- ✅ Migration zu anderen Systemen möglich
- ✅ Folgt bestehendem Export-Pattern (CSV-Downloads)

**Files Changed:**
- `server/src/routes/backup.ts` - Download-Route hinzugefügt
- `server/src/services/backupService.ts` - `getBackupPath()` Helper-Funktion
- `desktop/src/pages/BackupPage.tsx` - Download-Button & Mutation

**Commit:** fbe2f14

---

### ✅ Fixed (2026-03-01)

#### Timezone-Safe Date Formatting Across Frontend
**Issue:** `toISOString().split('T')[0]` caused UTC timezone conversion bugs
- "Today" entries not showing correctly (UTC shift)
- Calendar queries loading wrong date ranges
- Export filenames showing wrong dates
- Overtime calculations referencing wrong dates

**Root Cause:** `Date.toISOString()` converts to UTC, which causes date shifts:
```typescript
// Example: User in CET (UTC+1) at 2026-03-01 00:30
const date = new Date(); // 2026-03-01 00:30 CET
date.toISOString().split('T')[0] // "2026-02-28" ❌ (UTC conversion!)
```

**Fix Applied:** Replaced ALL occurrences with timezone-safe local formatting:
```typescript
// New helper function (used in 6 files):
function formatDateLocal(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
```

**Files Changed:**
- `desktop/src/components/corrections/OvertimeCorrectionModal.tsx` - getTodayLocal() helper
- `desktop/src/components/dashboard/EmployeeDashboard.tsx` - Export filename
- `desktop/src/components/worktime/DailyOvertimeDetails.tsx` - "Heute" badge
- `desktop/src/hooks/useTimeEntries.ts` - formatDateLocal() for all queries
- `desktop/src/hooks/useWorkTimeAccounts.ts` - toDate calculation
- `desktop/src/pages/CalendarPage.tsx` - Calendar date range queries

**Benefits:**
- ✅ "Heute" entries now show correctly (no UTC shift)
- ✅ Calendar loads correct date ranges
- ✅ Export filenames use correct local date
- ✅ Overtime transactions query correct date ranges
- ✅ Consistent behavior across all timezones

**Related:** This completes the timezone bug fixes started in Phase 1 (server-side) - now frontend is also timezone-safe!

**Commit:** 17c5e05

---

### ✅ Fixed (2026-02-24)

#### Remove Duplicate Work Schedule Display from Settings
**Issue:** Work schedule information was displayed in both Employee Dashboard and Settings page

**Analysis:**
- **Dashboard:** Compact mode in grid + detailed mode in modal (with "Details anzeigen" button)
- **Settings:** Detailed mode directly in Profile tab → Duplication!

**Fix Applied:**
Removed `WorkScheduleDisplay` from Settings page (desktop/src/pages/SettingsPage.tsx):
- Removed import of `WorkScheduleDisplay` component
- Removed Work Schedule Section from Profile tab (Lines 178-183)
- Work schedule remains accessible in Dashboard (compact + detailed modes)

**Benefits:**
- ✅ No UI duplication - Single source of truth in Dashboard
- ✅ Better UX - Settings focused on account configuration only
- ✅ Consistent user experience - All work time info in one place

**Files Changed:**
- `desktop/src/pages/SettingsPage.tsx` - Removed WorkScheduleDisplay section

**Commit:** [Not committed - removed duplicate UI section]

---

## [1.6.9] - 2026-02-14

### ✅ Fixed (2026-02-10)

#### Absence Management - incrementVacationPending / decrementVacationPending Bugs (CRITICAL)
**Issue:** 500 errors when creating or deleting vacation requests despite data being saved to database

**User Observation:** "ich bekomme die fehlermeldung. doch wenn ich reloade sehe ich den urlaub doch als pending. also gehts doch durch zur db."

**Timeline:**
1. User creates/deletes vacation request via Desktop App
2. DB INSERT/DELETE succeeds in `absence_requests` table
3. Server calls `incrementVacationPending()` or `decrementVacationPending()`
4. SQL Error: "no such column: pending"
5. Server returns 500 error to frontend
6. Frontend shows error message
7. BUT: Data is actually in database (visible after page reload)

**Root Cause:**
Both functions tried to UPDATE non-existent `pending` column in `vacation_balance` table:
```sql
UPDATE vacation_balance
SET pending = pending + ?  -- ❌ Column doesn't exist!
WHERE userId = ? AND year = ?
```

**Database Schema:**
- `vacation_balance` only has: entitlement, carryover, taken, remaining (VIRTUAL)
- NO `pending` column exists
- Pending requests are stored in `absence_requests` with `status='pending'`
- Only APPROVED requests update `vacation_balance.taken` column

**Fix Applied:**
Converted both functions to no-ops with comprehensive documentation:
- `incrementVacationPending()` (Line 1341-1356): Pending requests don't affect vacation_balance
- `decrementVacationPending()` (Line 1274-1289): Same pattern (already fixed earlier)
- Only approval operations via `updateVacationTaken()` modify the balance

**Files Changed:**
- `server/src/services/absenceService.ts` (Lines 1274-1289, 1341-1356)

**Result:**
- ✅ Absence creation returns 201 success (no error message)
- ✅ Absence deletion returns 204 success (no error message)
- ✅ Data immediately visible in UI (no reload needed)
- ✅ User confirmed: "jetzt funktioniert es"

**Commit:** f1f37bb

**Pattern Recognition:** Copy-paste bug from similar function led to identical issue in both increment/decrement operations.

---

### ✅ Fixed (2026-02-09)

#### Overtime Transaction Type Validation Error (20:25 CET)
**Issue:** `SqliteError: CHECK constraint failed` when creating time entries
**Cause:** Overtime transaction logging used invalid transaction types not in database CHECK constraint:
- `'earned'` (invalid) → Changed to `'time_entry'` (valid)
- `'unpaid_adjustment'` (invalid) → Changed to `'unpaid_deduction'` (valid)

**Impact:** Time entries were being saved correctly, but overtime transaction logging failed with 500 error in UI

**Fixed in:** `server/src/services/overtimeTransactionRebuildService.ts`
- Line 141: 'earned' → 'time_entry'
- Line 287: 'earned' → 'time_entry'
- Line 321: 'unpaid_adjustment' → 'unpaid_deduction'
- Line 365: Fallback 'earned' → 'time_entry'

**Resolution:**
1. Applied hotfix on production server (sed replacement in compiled JS)
2. Fixed source code in TypeScript
3. Committed and deployed via GitHub Actions
4. Time entries now save AND overtime transactions log successfully

#### Production Blue-Green Database Fix - EXECUTED & COMPLETED
**Execution Time:** 19:28 - 19:59 CET (31 minutes)
**Status:** ✅ ALL PHASES SUCCESSFULLY COMPLETED

**What was fixed:**
1. **Phase 1 (19:28-19:30):** Missing `position` column on GREEN server
   - Backups created for both BLUE and GREEN databases
   - Migrations executed successfully on both servers
   - Server restart with health checks passed

2. **Phase 2 (19:33-19:34):** Shared Database Implementation
   - Created `/home/ubuntu/database-shared.db` (460KB, 14 users)
   - Symlinks created: Both servers point to shared database
   - Old databases backed up as `.OLD` files for rollback
   - Zero data loss - all 14 users preserved

3. **CORS Fix (19:34-19:59):** Desktop App connectivity
   - **Issue:** PM2 doesn't load `.env` files automatically
   - **Solution:** Hardcoded production CORS origins in `server.ts`
   - **Additional Fix:** Replaced `database/development.db` with symlinks to shared DB
   - Now works regardless of NODE_ENV setting

**Server Configuration:**
- Production origins now include: `tauri://localhost`, `https://tauri.localhost`, `http://localhost:1420`, `http://127.0.0.1:1420`
- Both BLUE (Port 3000) and GREEN (Port 3001) servers use shared database
- All database paths (production and development) point to shared database

**Benefits Achieved:**
- ✅ Single source of truth for data
- ✅ No more sync issues between BLUE/GREEN
- ✅ Migrations only need to run once
- ✅ Desktop App can connect to production server
- ✅ All 14 users and their data intact
- ✅ Multiple backups created for safety

**Documentation Updated:**
- `FINAL_EXECUTION_REPORT.md` - Complete execution report with all details
- `CHANGELOG.md` - This entry
- `PROJECT_STATUS.md` - Updated deployment status

### 🚀 Added (2026-02-09)

#### Blue-Green Database Fix Plan - Complete Implementation
- **Comprehensive 3-Phase Fix Plan for Production Database Issues**
  - Phase 1: Sofort-Fix Script (15 Min) - `scripts/production/fix-green-db-phase1.sh`
  - Phase 2: Shared Database Setup (30 Min) - `scripts/production/fix-green-db-phase2.sh`
  - Phase 3: Continuous Monitoring - `scripts/production/monitor-db-schema.sh`

**Problem Solved:**
- GREEN Production DB missing `position` column → 500 Internal Server Error
- Separate BLUE and GREEN databases causing sync issues
- Cannot upgrade to latest version due to schema mismatch

**Solution Details:**
- Created executable bash scripts for all phases (no manual commands needed)
- Automated backup creation at every step (timestamp-based)
- Complete rollback capability (`scripts/production/rollback-phase2.sh`)
- Industry best practice: Shared Database approach (AWS RDS pattern)
- Comprehensive documentation:
  - `BLUE_GREEN_FIX_PLAN.md` - Complete guide (~700 lines)
  - `QUICK_START_BLUE_GREEN_FIX.md` - Copy-paste commands
  - `DATABASE_MIGRATION_STRATEGY.md` - Updated strategy
  - `PROJECT_STATUS.md` - Current status

**Benefits:**
- ✅ Immediate fix for 500 errors (Phase 1)
- ✅ Eliminates sync problems permanently (Phase 2)
- ✅ Migrations only run once instead of twice
- ✅ Zero data loss with automated backups
- ✅ Complete rollback if issues occur
- ✅ Continuous schema monitoring option

**Files Added:**
- `server/database/migrations/20260208_add_position_column.sql`
- `scripts/production/fix-green-db-phase1.sh`
- `scripts/production/fix-green-db-phase2.sh`
- `scripts/production/rollback-phase2.sh`
- `scripts/production/monitor-db-schema.sh`
- `scripts/production/setup-monitoring-cron.sh`
- `BLUE_GREEN_FIX_PLAN.md`
- `QUICK_START_BLUE_GREEN_FIX.md`

**Status:** ✅ COMPLETE - Both Phase 1 & 2 successfully executed on Production (2026-02-09)

**Execution Summary (2026-02-09 19:30-19:35):**
- **Phase 1** (15 Min): ✅ Complete
  - BLUE Server (Port 3000): Migration applied, Health Check passed
  - GREEN Server (Port 3001): Migration applied, Health Check passed
  - Backups created: Timestamp 20260209_192817, 20260209_192936

- **Phase 2** (30 Min): ✅ Complete
  - Shared Database created: `/home/ubuntu/database-shared.db`
  - Source: GREEN DB (14 active users, 460K)
  - Symlinks: Both BLUE and GREEN now use Shared DB
  - Old DBs preserved as .OLD for rollback
  - Both servers restarted successfully
  - Health Checks: ✅ Port 3000, ✅ Port 3001

- **CORS Fix**: ✅ Complete
  - Added ALLOWED_ORIGINS to .env
  - Desktop App (localhost:1420) can now connect
  - Server restarted with --update-env

**Benefits Achieved:**
- ✅ Single database for both environments (no more sync issues)
- ✅ Migrations run once instead of twice
- ✅ Zero data loss (all 14 users, all data intact)
- ✅ Complete rollback capability (.OLD files + timestamped backups)
- ✅ Desktop App connectivity restored

### 🔧 Fixed (2026-02-08)

#### Database Migration System Improvements
- **Fixed missing `position` column on production server**
  - Root cause: Migration in schema.ts had try/catch that silently ignored errors
  - Created proper SQL migration: `database/migrations/20260208_add_position_column.sql`
  - Removed error-hiding try/catch blocks from schema.ts
  - Added schema validation script (`validateSchema.ts`) for deployment verification
  - Updated deployment workflow to validate schema after migrations

#### Client API Configuration
- **Fixed API endpoint routing issues**
  - Added automatic `/api` prefix handling in client.ts
  - Ensures compatibility with both `VITE_API_URL=http://server:3000` and `http://server:3000/api`

### ✅ COMPLETED

#### Phase 5: Type Safety & Code Quality (2026-02-06)
**Status:** ✅ COMPLETE
**Commit:** `df71496` - "feat(phase-5): Complete type safety improvements - 0 TypeScript errors"

**Changes:**
- Fixed all 18 TypeScript compilation errors (40 → 0)
- Improved logger type safety (Pino compatibility: 6 errors fixed)
- Removed unused variables (7 errors fixed)
- Fixed type mismatches in UserPublic interface (4 errors fixed)
- Added missing Database namespace import (1 error fixed)
- Exported DayName type for module reuse

**Detailed Fixes:**
1. **Logger Type Safety (6 errors)**
   - migrationRunner.ts, recalculateOvertimeBalances.ts, absenceService.ts, websocket/server.ts
   - Changed: `logger.error(message, error)` → `logger.error({ error }, message)` (Pino format)

2. **Unused Variables (7 errors)**
   - Removed unused imports, prefixed params with underscore, exported deprecated functions

3. **Type Mismatches (4 errors)**
   - Fixed UserPublic interface usage (departmentId → department)
   - Fixed paginated response type assertions
   - Changed null → undefined for optional parameters

4. **Database Namespace (1 error)**
   - Added `import Database from 'better-sqlite3'`

**Benefits:**
- 🚀 Zero TypeScript compilation errors (npx tsc --noEmit)
- 🔒 Improved type safety (better IDE autocomplete, fewer runtime errors)
- 📊 Enhanced code maintainability

**Tests:** 89/89 tests passing (no regressions)

---

#### Phase 4: Database Balance Tracking (2026-02-06)
**Status:** ✅ COMPLETE
**Commit:** `e7c2342` - "feat: Phase 4 - Add balance tracking to overtime transactions"

**Changes:**
- Added `balanceBefore` and `balanceAfter` columns to `overtime_transactions`
- Implemented `getBalanceBeforeDate()` helper for cumulative balance calculation
- Updated `recordOvertimeEarned()` and `recordOvertimeCorrection()` to track balance
- Created `backfillOvertimeBalances.ts` script (idempotent, 100% success rate)
- Backfilled 186 transactions: 40 updated, 146 skipped (already correct)

**Benefits:**
- 🚀 Improved query performance (no SUM() needed)
- 🔒 Data integrity (balance stored, not calculated)
- 📊 Audit trail (exact balance at each point in time)

**Tests:** 7/7 balance tracking tests passing (balanceTracking.test.ts)

---

#### Phase 3: Transaction Centralization (2026-02-05)
**Status:** ✅ COMPLETE
**Commit:** `a2c1d25` - "feat: Centralize overtime transaction creation (Phase 3)"

**Changes:**
- Centralized ALL transaction creation in `overtimeTransactionService.ts`
- Implemented idempotent transaction creation (prevents duplicates)
- Added unique index: `idx_overtime_transactions_unique`
- Created centralization tests (4/4 passing)

**Impact:**
- ✅ Eliminated "Triple Transaction Creation" problem
- ✅ Zero duplicate transactions in test runs
- ✅ Complete audit trail

**Tests:** 4/4 centralization tests passing (overtimeTransactionCentralization.test.ts)

---

#### Phase 2: Unified Overtime Service (2026-02-05)
**Status:** ✅ COMPLETE
**Commits:** `938518e` - "feat: Implement UnifiedOvertimeService as Single Source of Truth"

**Changes:**
- Implemented `UnifiedOvertimeService` class (Single Source of Truth)
- All services now delegate to unified service
- Guaranteed calculation consistency across all components
- Created comprehensive test suite (8/8 tests passing)

**Impact:**
- ✅ Zero calculation discrepancies
- ✅ Performance unchanged (no degradation)
- ✅ All services use same calculation logic

**Tests:** 8/8 unified service tests passing (unifiedOvertimeService.test.ts)

---

#### Phase 1: Timezone Bug Resolution (2026-02-05)
**Status:** ✅ COMPLETE
**Commit:** `d02f405` - "fix: Phase 1 - Replace all timezone-unsafe date operations with formatDate()"

**Changes:**
- Replaced ALL `toISOString().split('T')[0]` with `formatDate(date, 'yyyy-MM-dd')`
- Fixed 17 affected files (reportService.ts, overtimeLiveCalculationService.ts, etc.)
- Eliminated timezone conversion errors (Dec 31 → Dec 30 bug)

**Impact:**
- ✅ No date shift issues
- ✅ Correct overtime calculations
- ✅ All tests passing

**Tests:** All existing tests passing (89/89)

---

### 🐛 Fixed

#### Live Overtime Calculation - Missing Weekend/Holiday Hours (2026-02-04)
**Issue:** `overtimeLiveCalculationService.ts` (used by "Überstunden-Transaktionen" in Reports page) was not counting hours worked on weekends and non-working days defined in `workSchedule`.

**Root Cause:**
Line 386 checked only `if (isHoliday && actualHours > 0)`, which:
- ✅ Counted work on public holidays (e.g., Neujahr, Heilige Drei Könige)
- ❌ **Ignored work on weekends** (Saturday/Sunday with workSchedule hours = 0)
- ❌ **Ignored work on custom days off** (workSchedule defines specific non-working days)

**Example Impact (User 5):**
- `workSchedule`: Monday-Friday 2h/day, Saturday/Sunday 0h
- **03.01.2026 (Saturday)**: 8.5h worked → ❌ **Not counted** (missing from balance!)
- Result: Balance showed incorrect -12.5h instead of 0h

**Fix:**
Changed condition from `if (isHoliday && actualHours > 0)` to `if (actualHours > 0)` to count **ALL** work on non-working days (holidays, weekends, custom days off).

**Files Changed:**
- `server/src/services/overtimeLiveCalculationService.ts` (Lines 375-403)

**Validation:** ✅ User 5 balance now correct (0h), ✅ Weekend hours now counted, ✅ All test users pass

---

### 🚀 Changed

#### Performance: Legacy Overtime System Cleanup (2026-01-27)
**Motivation:** Remove deprecated daily/weekly aggregation tables, simplify codebase, improve performance

**Changes Implemented:**
1. ✅ **Runtime Optimization** (~50% reduction in DB writes per time entry)
   - Removed `updateDailyOvertime()` and `updateWeeklyOvertime()` from update chain
   - Kept only `updateMonthlyOvertime()` (fills `overtime_balance` - Single Source of Truth)

2. ✅ **Code Cleanup** (~590 lines removed)
   - Deleted 8 deprecated functions from `overtimeService.ts`
   - Removed 6 deprecated API endpoints from `routes/overtime.ts`
   - Cleaned up unused imports (`date-fns` helpers)

3. ✅ **Bug Fixes**
   - Fixed async/await issue: converted `getYearEndOvertimeBalance()` to sync
   - Fixed import error: `getOvertimeBalance` now imported from correct module
   - Removed unused helper functions (`getISOWeek`, `getWeekDateRange`)

**Architecture Impact:**
- **KEPT:** `overtime_balance` table (monthly aggregation - SSOT for reports)
- **KEPT:** `overtime_transactions` table (immutable audit trail)
- **DEPRECATED:** `overtime_daily`, `overtime_weekly` tables (no longer used by application)
  - Tables remain in schema for backward compatibility
  - Can be safely removed via migration in future update

**Performance Gains:**
- Before: 3 table updates per time entry (daily + weekly + monthly)
- After: 1 table update per time entry (monthly only)
- Result: ~66% fewer database writes, faster time entry operations

**Files Changed:**
- `server/src/services/overtimeService.ts` (removed 8 functions, ~173 lines)
- `server/src/routes/overtime.ts` (removed 6 endpoints, ~370 lines)
- `server/src/services/userService.ts` (fixed imports, removed legacy DELETE statements)

**Testing:** ✅ TypeScript compiles, ✅ Server starts successfully, ✅ All migrations pass

---

### 🔧 Fixed

#### CRITICAL: Overtime Balance Calculation Fix (2026-01-25)
**Issue:** "Zeitkonto-Saldo" showed -20:30h while "Monatliche Entwicklung" showed -14:30h

**Root Cause:**
- `getOvertimeBalance()` in `overtimeTransactionService.ts` summed ALL transactions: `SUM(hours) FROM overtime_transactions` = -20.5h
- This was WRONG because `overtime_balance` table is the authoritative source: `SUM(actualHours - targetHours)` = -14.5h
- Transaction sum doesn't include unpaid leave reduction (which reduces target hours, not transactions)

**Fix Implemented:**
1. ✅ Fixed `getOvertimeBalance()` to read from `overtime_balance` table instead of summing transactions
2. ✅ Query changed: `SUM(hours) FROM overtime_transactions` → `SUM(actualHours - targetHours) FROM overtime_balance`
3. ✅ Removed outdated info banner in `OvertimeTransactions.tsx` component
4. ✅ Clarified architecture: `overtime_balance` = aggregated balance (Single Source of Truth for display)
5. ✅ Clarified architecture: `overtime_transactions` = immutable audit trail (not for balance calculation!)

**Result:**
- ✅ Both widgets now show SAME balance: -14:30h
- ✅ Professional standard: Aggregated balance table (SAP, Personio, DATEV)
- ✅ Consistent user experience (no more confusion)

**Files Changed:**
- `server/src/services/overtimeTransactionService.ts` (Line 363-374)
- `desktop/src/components/worktime/OvertimeTransactions.tsx` (removed info banner)

---

#### CRITICAL: Berichte-Tab Diskrepanz (2026-01-24)
**Issue:** "Zeitkonto-Saldo" (+57:30h) vs "Aktueller Saldo" (-14:30h) - Different data sources!

**Root Cause:**
- `OvertimeTransactions` component used `overtime_transactions` table (✅ correct)
- `WorkTimeAccountHistory` component used `overtime_balance` table via `reportService` (❌ wrong - outdated!)
- Two different calculation methods led to massive discrepancies

**Fix Implemented:**
1. ✅ Created new backend endpoint: `/api/overtime/transactions/monthly-summary`
   - Groups transactions by month (earned, compensation, correction, carryover)
   - Calculates cumulative balance (like bank account)
   - Single Source of Truth: `overtime_transactions`

2. ✅ New service function: `getMonthlyTransactionSummary()` in `overtimeTransactionService.ts`
   - Professional standard (SAP SuccessFactors, Personio, DATEV)
   - Full transaction breakdown visibility

3. ✅ New frontend hook: `useOvertimeHistoryFromTransactions()`
   - Replaces `useOvertimeHistory()` (deprecated)
   - Returns same interface (backward compatible)

4. ✅ Updated `WorkTimeAccountHistory` component:
   - Now uses transaction-based data (matches "Zeitkonto-Saldo")
   - Added "Korrektur" column (shows manual corrections)
   - Enhanced summary section with correction totals
   - Color-coding for earned (green/red), compensation (orange), correction (purple)

**Result:**
- ✅ Both components now show SAME balance (Single Source of Truth)
- ✅ Full transparency: earned/compensation/correction breakdown visible
- ✅ No more user confusion
- ✅ Professional standard achieved

---

### ✅ Previous Bug FIXED (2026-01-24)
**Status:** RESOLVED - Complete frontend migration to Single Source of Truth

**Previous Bug:** Two parallel overtime calculation systems producing inconsistent results
- Frontend was recalculating overtime on every request
- Backend writes to `overtime_balance` table (authoritative source)
- This caused timing issues and inconsistencies

**Fix Implemented:**
1. ✅ Created new professional API endpoints `/api/overtime/balance/*`
2. ✅ Migrated all frontend hooks to use new endpoints
3. ✅ Updated TypeScript types (made `breakdown` optional)
4. ✅ Added deprecation warnings to old endpoints
5. ✅ 100% validation test pass (Target: 156h, Actual: 149h, OT: -7h)

**Performance Improvement:**
- 10-100x faster (direct DB read, no recalculation)
- Guaranteed consistency (Single Source of Truth pattern)
- Professional architecture (SAP/Personio/DATEV standard)

**Migration Details:**
- **New Endpoints:** `/api/overtime/balance/:userId/:month`, `/api/overtime/balance/:userId/year/:year`
- **Deprecated:** `/api/reports/overtime/user/:userId` (still works, marked deprecated)
- **Hooks Updated:** `useOvertimeReport()`, `useAllUsersOvertimeReports()`
- **Components:** All 9 components now use new endpoints (no code changes needed - interface compatible)

---

### Added
- **Year-End Carryover Support** - Jahresübertrag wird korrekt in Überstunden-Berechnungen berücksichtigt
  - Liest `carryoverFromPreviousYear` aus `overtime_balance` für Januar
  - Wird automatisch zur Jahres-Überstundensumme addiert
- **Carryover Column in History** - Bedingte UI-Spalte für Jahresübertrag
  - Zeigt sich nur wenn mindestens ein Monat Carryover hat
  - Sparkles-Icon für visuelle Hervorhebung
  - Separate Zusammenfassung im Summary-Bereich
- **Unpaid Leave Support** - Unbezahlter Urlaub reduziert korrekt Soll-Stunden
  - Setzt target hours = 0 für Tage mit unbezahltem Urlaub
  - Keine Ist-Stunden-Gutschrift (wie professionelle HR-Systeme)
- ARCHITECTURE.md - Complete software architecture documentation (~850 lines)
- PROJECT_STATUS.md - Living status dashboard for project health tracking
- CHANGELOG.md - Comprehensive version history (this file)
- Documentation structure improvements for AI development context
- Fallback function `getOvertimeHistoryFromBalance()` for legacy users
- Validation script `/validate-overtime` - Detailliertes Debugging-Tool für Überstunden
  - Day-by-day breakdown mit Target/Actual/Overtime
  - Holidays und Absences Visualisierung
  - Database Comparison mit Diskrepanz-Highlighting

### Fixed
- **CRITICAL:** Overtime calculation fixes for reporting accuracy
  - Added absence credits to `calculateDailyBreakdown()` calculation (vacation, sick, overtime_comp, special)
  - Added overtime corrections to daily breakdown (manual adjustments)
  - Fixed `useOvertimeTransactions` query running with invalid userId (`enabled: !!userId`)
  - Fixed "Aktuell" badge showing oldest month instead of newest month
  - Added fallback to `overtime_balance` table for legacy users without transactions
- **Frontend UI Fixes:**
  - "Aktuell" badge now correctly highlights newest month (was: first/oldest month)
  - "Aktueller Saldo" now uses last entry instead of first entry
  - Conditional carryover column (only shown when needed)
- Affected files:
  - `server/src/services/reportService.ts` - Lines 85-115 (year-end carryover logic)
  - `server/src/services/reportService.ts` - Lines 167-211 (absence credits, corrections, unpaid leave)
  - `server/src/services/reportService.ts` - Lines 243-424 (fallback logic for legacy users)
  - `desktop/src/hooks/useWorkTimeAccounts.ts` - Line 239 (enabled check)
  - `desktop/src/components/worktime/WorkTimeAccountHistory.tsx` - Lines 71, 94-98, 113, 131-145, 174, 191-202 (carryover column + Aktuell badge fix)

### Changed
- Refactored PROJECT_SPEC.md - Separated architecture into dedicated document
- Improved documentation navigation and cross-references
- Overtime calculation now follows professional standards (SAP SuccessFactors, Personio)
  - Absence credits work on target hours (DATEV-compliant)
  - Manual corrections work ALWAYS regardless of date (Personio standard)
  - Unpaid leave reduces target, not actual hours
- Enhanced WorkTimeAccountHistory component with dynamic columns
- Debug logging added to overtime report generation

---

## [1.5.1] - 2026-01-15

### Fixed
- Email deletion functionality not working correctly
- Notifications loading issues resolved
- Database query optimization for notification retrieval

### Changed
- Version bump to v1.5.1 for patch release

---

## [1.5.0] - 2026-01-14

### Added
- **Strict Absence Validation** - Prevents time entry creation during pending or approved absences
- Error messages for time entry conflicts with absence periods
- Data integrity checks to prevent payroll conflicts

### Security
- Prevents data conflicts between time entries and absences
- Improved validation logic for absence periods

### Fixed
- Issue where users could create time entries while on approved vacation
- Data inconsistencies between time tracking and absence management

---

## [1.4.0] - 2026-01-10

### Added
- Missing `position` column added to database schema
- Support for employee position/title tracking

### Changed
- Database schema version 1.4.0
- Migration script for existing databases

---

## [1.3.0] - 2025-12-20

### Fixed
- **Critical Bug:** Weekend bug in overtime calculations (Benedikt Jochem case)
- Weekends were incorrectly counted as workdays for standard employees
- `getDailyTargetHours()` function in `workingDays.ts` corrected

### Changed
- Overtime calculation now correctly excludes weekends
- Working days calculation improved for accuracy

### Example
- **Before Bug Fix:** Benedikt showed +13:30h overtime (wrong - weekends counted)
- **After Bug Fix:** Benedikt shows +37:30h overtime (correct - weekends excluded)

---

## [1.2.0] - 2025-12-16

### Added
- Comprehensive input validation utilities (`src/utils/validation.ts`)
- Rate limiting on absence creation endpoint (DoS protection)
- Overnight shift overlap detection (22:00-02:00 shifts now detected correctly)
- Vacation carryover validation (max 5 days from previous year)
- Weekly hours validation (1-80 hours range)

### Fixed
- Issue #6: SQL injection prevention via date string validation
- Issue #7: Hire date validation order (fail fast optimization)
- Issue #8: Rate limiting on absence creation (30 requests/hour)
- Issue #9: Overnight shift overlap detection
- Issue #10: Vacation carryover validation against previous year
- Issue #11: Simplified absence overlap logic (standard interval formula)
- Issue #13: Weekly hours validation (prevent extreme values)

### Security
- Input sanitization for all date/time strings
- XSS prevention via `sanitizeString()` utility
- DoS protection via rate limiting

### Performance
- Validation optimization - cheap checks before expensive operations

### Changed
- Absence overlap detection simplified using standard interval formula
- Validation moved to centralized utilities

### Verified
- Issue #12: DST handling already correct (no changes needed)

### Documentation
- HIGH_PRIORITY_FIXES.md created with comprehensive issue tracking
- All fixes documented with commit hashes and impact analysis

---

## [1.1.0] - 2025-12-01

### Added
- **Auto-Update System** - Cryptographically signed updates via minisign
- Desktop notifications for absence status changes
- **Dark Mode** support with auto-detection and manual toggle
- **Keyboard Shortcuts** for power users (Ctrl+N, Ctrl+K, etc.)
- System tray integration for desktop apps

### Changed
- Improved UI/UX across all pages
- Enhanced calendar views with better visual indicators

### Security
- Ed25519 signature verification for auto-updates
- Public key embedded in app binary for security

---

## [1.0.0] - 2025-11-15

### Added
- Initial production release
- Multi-user time tracking system
- Desktop applications for Windows, macOS, and Linux (Tauri 2.x)
- Cloud-based backend (Oracle Cloud Frankfurt)
- User authentication & authorization (Admin/Employee roles)
- Time entry management (manual tracking with start/end/break times)
- Absence management system (vacation, sick leave, overtime compensation)
- Overtime calculation engine (German labor law compliant)
- Vacation balance tracking with carryover logic
- Calendar views (Month, Week, Year, Team)
- German public holidays support
- CSV export for payroll systems (DATEV format)
- Real-time synchronization via WebSocket
- SQLite database with WAL mode (multi-user support)
- Automated backup system (GFS rotation)
- DSGVO compliance (data stored in Frankfurt, Germany)
- GitHub Actions CI/CD pipeline
- Zero-downtime deployments via PM2

### Technology Stack
- **Frontend:** Tauri 2.x, React 18, TypeScript, TanStack Query, Zustand, Tailwind CSS
- **Backend:** Node.js 20, Express, SQLite, bcrypt, WebSocket
- **DevOps:** GitHub Actions, PM2, Oracle Cloud Free Tier

### Security
- bcrypt password hashing (cost factor 10)
- HttpOnly session cookies (24h expiry)
- HTTPS communication (Let's Encrypt)
- SQL injection prevention (prepared statements)
- XSS prevention (React auto-escaping)
- CSRF protection (SameSite=Strict cookies)
- Audit log for all critical operations

### Compliance
- DSGVO (German GDPR) compliant
- Arbeitszeitgesetz (ArbZG) - German Working Hours Act
- Bundesurlaubsgesetz (BUrlG) - German Federal Vacation Act

---

## Categories

This changelog uses the following categories:

- **Added** - New features
- **Changed** - Changes to existing functionality
- **Deprecated** - Soon-to-be removed features
- **Removed** - Removed features
- **Fixed** - Bug fixes
- **Security** - Security fixes and improvements
- **Performance** - Performance improvements
- **Documentation** - Documentation updates

---

## Version Numbering

**Semantic Versioning:** `MAJOR.MINOR.PATCH`

- **MAJOR** version: Incompatible API changes or major feature overhaul
- **MINOR** version: New features (backward compatible)
- **PATCH** version: Bug fixes (backward compatible)

**Examples:**
- `1.5.1` → `1.5.2` = Bug fixes only
- `1.5.0` → `1.6.0` = New features added
- `1.0.0` → `2.0.0` = Breaking changes

---

## Links

- **GitHub Repository:** https://github.com/Maxwellbadger-1/TimeTracking-Clean
- **Latest Release:** https://github.com/Maxwellbadger-1/TimeTracking-Clean/releases/latest
- **Issue Tracker:** https://github.com/Maxwellbadger-1/TimeTracking-Clean/issues
- **Project Specification:** [PROJECT_SPEC.md](PROJECT_SPEC.md)
- **Architecture Documentation:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Project Status:** [PROJECT_STATUS.md](PROJECT_STATUS.md)

---

## Changelog History

| Version | Date | Type | Highlights |
|---------|------|------|-----------|
| [1.5.1](#151---2026-01-15) | 2026-01-15 | Patch | Email & notification fixes |
| [1.5.0](#150---2026-01-14) | 2026-01-14 | Minor | Strict absence validation |
| [1.4.0](#140---2026-01-10) | 2026-01-10 | Minor | Position column added |
| [1.3.0](#130---2025-12-20) | 2025-12-20 | Minor | Weekend bug fix (critical) |
| [1.2.0](#120---2025-12-16) | 2025-12-16 | Minor | Security & validation updates |
| [1.1.0](#110---2025-12-01) | 2025-12-01 | Minor | Auto-update, dark mode |
| [1.0.0](#100---2025-11-15) | 2025-11-15 | Major | Initial production release |

---

**Last Updated:** 2026-01-15
**Format:** Keep a Changelog v1.1.0
**Versioning:** Semantic Versioning 2.0.0
