---
quick_id: 260905-ext
slug: vuln-1-3-und-9-sicherheitsfix-stufe-1
date: 2026-09-05
status: complete
scope: Stufe A (Quelltext, Workflows, Dokumentation) — nicht ausgeliefert
commits: [c45f0a5, 8ad2a29, 32b5813, 2194d4c]
---

# Stufe 1 der Sicherheitsprüfung vom 05.09.2026 — Vuln 1, 3, 9 + `DATABASE_PATH`

**Umfang dieses Durchlaufs:** Stufe A auf ausdrückliche Wahl des Anwenders — Quelltext,
Workflows und Dokumentation, vier Commits auf `main`. **Kein Push, kein Deployment.**
Green bleibt gestoppt, Port 3001 bleibt zu.

---

## 1. Was behoben ist

### Vuln 1 — `JWT_SECRET` (`c45f0a5`)

`server/src/utils/jwt.ts:11` trug `process.env.JWT_SECRET ||
'dev-jwt-secret-change-in-production'`. Die Modulkonstante ist durch `resolveJwtSecret()`
ersetzt (Muster wortgleich zu `services/workTimeChangeToken.ts:94`); ohne Secret wirft sie.
Dazu ein Startriegel in `server.ts` neben dem SESSION_SECRET-Riegel und die Erzeugung mit
**Persistenz** in beiden Deploy-Workflows.

**Die Entwurfsentscheidung, auf die es ankam:** Der Riegel prüft **nicht**
`NODE_ENV === 'production'` wie das ältere SESSION_SECRET-Muster. Genau das war die Lücke —
Green läuft mit `NODE_ENV=staging` und wäre weiterhin offen geblieben. Stattdessen eine
Positivliste in `server/src/utils/environment.ts` (neu): Ersatzwerte gelten bei `NODE_ENV`
**nicht gesetzt**, `development` oder `test`; jeder andere Wert, auch jeder künftige,
verlangt echte Secrets.

Der ungesetzte Fall **musste** erlaubt bleiben: Der Server lädt kein `dotenv` (keine
Fundstelle in `server/src/`), `server/.env.development` wird also nie eingelesen, und
`npm run dev` startet `tsx` ohne Präfix. Eine Liste aus nur `development|test` hätte die
lokale Entwicklung stillgelegt.

**Getrennte Secrets ergeben sich von selbst:** Die beiden `.env` liegen in getrennten
Verzeichnissen; jeder Workflow erzeugt und persistiert seinen eigenen Schlüssel. Das ist in
beiden Workflows als Kommentar festgehalten, damit sie niemand später über ein gemeinsames
GitHub-Secret vereinheitlicht — das stellte die Kette wieder her.

### `DATABASE_PATH` in `deploy-staging.yml` (`c45f0a5`, mit Vuln 1 zusammen)

Vorher `grep -c DATABASE_PATH` = **0**. Jetzt `/home/ubuntu/database-staging.db`, exportiert
und an `start_server()` **und** `migrate:prod` durchgereicht.

Ausdrücklich **nicht** `production.db`, obwohl `ENV.md:134` das behauptete: Beide Instanzen
teilen sich eine Maschine, und zwei Prozesse auf einer SQLite-Datei sind der Mechanismus aus
`db-stabilisierung-20260818.md` und `wal-abgehaengt-20260827.md`.

Beide Hälften sitzen in **einem** Commit, weil sie eine Kette sind — getrennte Secrets ohne
getrennte Datenbank ließen den Seed-Admin auf Green stehen, getrennte Datenbank ohne
getrennte Secrets den gemeinsamen Schlüssel. Das weicht vom Plan ab, der fünf Commits
vorsah; die Trennung wäre künstlich gewesen.

### Vuln 3 — Feiertags-Routen (`8ad2a29`)

`POST /api/holidays` und `DELETE /api/holidays/:id` liegen hinter `requireAuth,
requireAdmin`. Nicht kosmetisch: Ein Feiertag setzt das Tagessoll auf 0 h und überschreibt
alles andere — ein erfundener oder gelöschter Feiertag verschiebt die Überstunden aller
Mitarbeiter.

**Nebenbefund mitkorrigiert:** `/coverage`, `/sync/:year` und `/sync` trugen **nur**
`requireAdmin`. Das liest ausschließlich `req.session?.user` (`middleware/auth.ts:70`) und
kennt kein Token; gespiegelt wird das JWT erst von `requireAuth`. Für die Desktop-App
antworteten diese drei Routen also 401 — derselbe Fehler in die andere Richtung.

`GET /api/holidays` bleibt bewusst offen (deutsche Feiertage, kein Personendatum) und ist
im Dateikopf als solche benannt.

### Vuln 9 — Seed-Härtung (`32b5813`)

Außerhalb von Entwicklung und Test ist `SEED_ADMIN_PASSWORD` Pflicht; fehlt sie und ist kein
Administrator vorhanden, wirft der Seed und der Server startet nicht. Dieselbe Positivliste
wie beim JWT-Riegel, also auch für `staging` scharf. Die Zeile
`logger.info('   Password: admin123')` ist ersatzlos entfallen.

**Abbruch statt Überspringen**, weil ein System ohne Zugang, das dabei gesund aussieht, die
schlechtere Falle ist: Health-Check 200, Deployment-Log grün, und erst der erste
Anmeldeversuch schlägt fehl.

### Dokumentation (`2194d4c`)

`ENV.md` (Staging-Pfad korrigiert, `JWT_SECRET` aufgenommen, Warnblock),
`ecosystem.production.config.js` (der Notfallweg startet ohne `JWT_SECRET` nicht mehr —
das genau im Notfall zu entdecken wäre die schlechteste Zeit dafür; nebenbei dasselbe
`cut -d= -f2` wie in WR-14 auf `-f2-` korrigiert), `.claude/CLAUDE.md` (Umgebungsblock),
`CHANGELOG.md` (zwei Einträge unter `[Unreleased]` in der Sprache des Anwenders).

---

## 2. Nachweise — gemessen, nicht angenommen

| Prüfung | Ergebnis |
|---|---|
| `npx tsc --noEmit` (server) | sauber, nach jedem Commit |
| `npx vitest run` | **613 grün / 5 rot** |
| Sind die 5 Fehlschläge meine? | **Nein.** Gegenprobe per `git stash -u` auf den unveränderten Stand `3987cd1`: dort **604 grün / 5 rot**, dieselben vier Dateien. Die fünf sind vorbestehend. 613 − 604 = 9 = meine neuen Fälle |
| `server/src/utils/jwt.test.ts` (neu) | 9/9 grün |
| `bash -n` über die extrahierten `script`-Blöcke | beide sauber (275 bzw. 255 Zeilen) |
| `node -e "require('./ecosystem.production.config.js')"` | lädt sauber |
| Alter Fallback noch wirksam? | Nein — `dev-jwt-secret-change-in-production` steht nur noch in Kommentaren und als Negativprobe in `jwt.test.ts:142` |

### Verhaltensproben am laufenden Prozess

Nicht nur Unit-Tests — der Server wurde dreimal wirklich gestartet, gegen eine
Wegwerfdatenbank im Ablageverzeichnis. **Die Produktionsdatenbank wurde zu keinem Zeitpunkt
geöffnet.**

| Probe | Aufbau | Ergebnis |
|---|---|---|
| A | `NODE_ENV=staging`, **ohne** `JWT_SECRET` | `❌ JWT_SECRET environment variable must be set (NODE_ENV=staging)`, **Exitcode 1**, kein `Listening`. Genau der Fall, den ein `production`-Riegel durchgelassen hätte |
| B | leere DB, `staging`, mit `JWT_SECRET`, **ohne** `SEED_ADMIN_PASSWORD` | Seed bricht ab: „Kein Administrator vorhanden und SEED_ADMIN_PASSWORD nicht gesetzt (NODE_ENV=staging)", **Exitcode 1** |
| C | wie B, **mit** `SEED_ADMIN_PASSWORD` | `✅ Admin user created`, Log zeigt `Passwort: aus SEED_ADMIN_PASSWORD` — **kein Klartext-Passwort mehr** |

### Regressionsrisiko geprüft, nicht vermutet

- **Feiertags-Routen:** Das Frontend ruft ausschließlich `GET /holidays` auf
  (`desktop/src/hooks/useHolidays.ts:43,80` über `apiClient`). Im gesamten `desktop/src`
  gibt es **keinen** POST- oder DELETE-Aufruf auf diese Routen — die beiden geschlossenen
  Routen hatten keinen Nutzer, nur eine offene Tür. Die drei JWT-tauglich gemachten Routen
  können ab jetzt überhaupt erst vom Client bedient werden (`desktop/src/api/client.ts:88`,
  `desktop/src/lib/tauriHttpClient.ts:36` setzen die Kopfzeile durchgehend).
- **Bestehende Datenbanken:** `seedDatabase()` kehrt früh zurück, sobald `admin` oder
  `admin@timetracking.local` existiert (`seed.ts:21-24`). Auf `production.db` und
  `database-staging.db` ist das der Fall — die neue Prüfung wird dort nie erreicht.
- **Lokale Entwicklung:** unverändert, weil `NODE_ENV` lokal nicht gesetzt ist (Probe: die
  jwt-Tests decken den ungesetzten Fall ausdrücklich ab).

### Lesende Bestandsaufnahme auf dem Server (05.09.2026, kein Datenbankzugriff)

`ls`, `cut -d= -f1` und `pm2 list` — kein `sqlite3`, kein eigener Prozess auf einer
Datenbankdatei:

- Beide `.env` tragen `SESSION_SECRET`, **kein** `JWT_SECRET` — der Befund ist am Zielsystem
  bestätigt, nicht nur im Quelltext.
- `/home/ubuntu/database-staging.db` existiert (503.808 B, mtime 12.02.2026).
- Produktion: PID 39243, 14 h Laufzeit, 0 Neustarts, **`production.db-wal` = 0 Bytes**.
- `timetracking-staging`: `stopped` — Stufe 0 hält.

---

## 3. Was bewusst offen bleibt

- **Auslieferung (Stufe B) und Green-Neustart (Stufe C)** — auf Wahl des Anwenders nicht
  Teil dieses Durchlaufs. Ablauf steht in `PLAN.md`, Abschnitte „Stufe B" und „Stufe C".
- **Kein Testfall für die Seed-Härtung selbst** — er bräuchte eine Datenbank-Fixture, die es
  im Projekt bislang nicht gibt. Die Umgebungsregel dahinter ist über `jwt.test.ts` in neun
  Fällen belegt, das Verhalten über die Proben B und C.
- **`SESSION_SECRET` behält seinen `production`-Riegel.** Formal besteht dieselbe Lücke,
  praktisch folgenlos, weil beide Workflows die Variable ohnehin setzen und persistieren.
  Umbau ohne Auftrag.
- **`GET /api/holidays`** bleibt offen.
- **Vuln 4, 6, 7, 8** — Stufe 2, Phase 15. **Vuln 2, 5** — Stufe 3, Phase 16.
- **Falsche Zusicherungen** in `PROJECT_SPEC.md:2048` und `PROJECT_STATUS.md:621`
  („HTTPS + TLS 1.3", „Data Encryption 🟢 Active") — gehören zu Stufe 3.
- **Der Build läuft weiter auf der Produktionsmaschine** — eigener Vorgang, in `STATE.md`
  bereits notiert.

---

## 4. Vor der Auslieferung zu beachten

1. **Ankündigung:** Die Schlüsselrotation macht alle bestehenden Tokens ungültig — **alle
   Nutzer werden einmalig abgemeldet.** Beabsichtigt, aber vorher anzukündigen.
2. **Backup-Ritual:** Backup **über die App**, dann WAL auf 0 Bytes, Dateizeiger ohne
   `(deleted)`, md5 gegen die Zweitkopie. Der Anwender löst das Backup selbst aus; die
   Nachkontrolle erfolgt lesend.
3. **Restrisiko beim Deploy:** `npm install` (449 Pakete) plus voller `tsc` laufen auf der
   Produktionsmaschine (956 MB RAM, seit 30.08. 2 GB Swap). Das war der Ausfall vom
   30.08.2026. Der Swap verwandelt Stillstand in Zähigkeit, beseitigt die Ursache nicht.
4. **Reihenfolge:** Produktion zuerst, Green erst danach — und Green nur mit gesetztem
   `DATABASE_PATH` und weiterhin geschlossenem Port 3001.
