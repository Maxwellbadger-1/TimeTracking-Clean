---
quick_id: 260905-ext
slug: vuln-1-3-und-9-sicherheitsfix-stufe-1
date: 2026-09-05
status: geplant
---

# Stufe 1 der Sicherheitsprüfung vom 05.09.2026: Vuln 1, 3, 9 + DATABASE_PATH

Quelle: `.planning/STATE.md`, Abschnitt „Ungeplante Eingriffe (Produktion)", Eintrag
2026-09-05, Block „Offen — Stufe 1". Stufe 0 (ufw 3001 zu, Green gestoppt) ist erledigt.

---

## 0. Befundlage — gemessen, nicht angenommen

| Nr. | Befund | Beleg |
|---|---|---|
| 1 | JWT-Fallback hartkodiert | `server/src/utils/jwt.ts:11` — `process.env.JWT_SECRET \|\| 'dev-jwt-secret-change-in-production'` |
| 1 | `JWT_SECRET` nirgends gesetzt | Volltextsuche über das Repo: nur `jwt.ts` und `STATE.md`. Nicht in `deploy-server.yml`, nicht in `deploy-staging.yml`, nicht in `ENV.md`, nicht in `ecosystem.production.config.js` |
| 1 | Auf dem Server ebenfalls nicht gesetzt | `cut -d= -f1` über beide `.env` (05.09.2026): Produktion `NODE_ENV,TZ,PORT,SESSION_SECRET`; Green `SESSION_SECRET,NODE_ENV,TZ,PORT`. Kein `JWT_SECRET` |
| 3 | Feiertags-Schreibrouten ohne Auth | `server/src/routes/holidays.ts:61` (`router.post('/')`) und `:106` (`router.delete('/:id')`) — beide im Kommentar als „(Admin only)" bezeichnet, beide ohne Middleware |
| 9 | Seed-Admin mit Standardpasswort | `server/src/database/seed.ts:27` `hashPassword('admin123')`, `:59` schreibt das Passwort im Klartext ins Log |
| 9 | Seed läuft bei **jedem** Serverstart | `server/src/server.ts:263` `await seedDatabase()` innerhalb `startServer()` |
| — | `deploy-staging.yml` ohne `DATABASE_PATH` | `grep -c DATABASE_PATH .github/workflows/deploy-staging.yml` = **0**. Zum Vergleich `deploy-server.yml`: Zeilen 53, 57, 59, 184, 209 |

### Zwei Nebenbefunde, die beim Lesen anfielen

- **N-1: `requireAdmin` allein wirkt für JWT-Clients nicht.** `middleware/auth.ts:70` liest
  ausschließlich `req.session?.user`; das JWT wird erst von `requireAuth` in die Session
  gespiegelt (`auth.ts:24-45`). Der Kopfkommentar sagt es ausdrücklich: „Must be used AFTER
  requireAuth". In `holidays.ts` stehen `/coverage` (`:137`), `/sync/:year` (`:172`) und
  `/sync` (`:202`) mit **nur** `requireAdmin` — für einen Desktop-Client, der bloß den
  Bearer-Token schickt, antworten sie 401. Kanonisches Muster zum Vergleich:
  `routes/absences.ts:478-479` und `:548-549` (`requireAuth, requireAdmin`).
- **N-2: `ENV.md:134` nennt für Green `/home/ubuntu/databases/production.db`.** Das ist
  falsch und gefährlich — es ist exakt der Mechanismus zweier Halter auf einer Datei aus
  `.planning/debug/wal-abgehaengt-20260827.md`. Die übrigen Stellen nennen einheitlich
  `/home/ubuntu/database-staging.db` (`ENV.md:151`, `:166`, `.claude/commands/green.md:129`,
  `.claude/commands/sync-green.md:86`). Die Datei existiert (gemessen 05.09.2026:
  503.808 B, mtime 12.02.2026).

---

## 1. Entwurfsentscheidungen

### E-1: Der Riegel braucht eine Positivliste, keine `production`-Prüfung

Das SESSION_SECRET-Muster (`server.ts:70`) prüft `NODE_ENV === 'production'`. Für JWT
**reicht das nicht** — und das ist die Ursache des Befunds: Green läuft mit
`NODE_ENV=staging` (`deploy-staging.yml:178`), fiele also weiterhin auf den Dev-Schlüssel
zurück und könnte weiter Tokens prägen, die die Produktion annimmt.

Gegenprobe zur naheliegenden Umkehrung: Eine Positivliste `development|test` allein
bricht die lokale Entwicklung, denn **`NODE_ENV` ist lokal gar nicht gesetzt** — der Server
lädt kein `dotenv` (Volltextsuche über `server/src/` und `server/package.json`: null
Treffer), `server/.env.development` wird also nie eingelesen, und `npm run dev` startet
`tsx watch src/server.ts` ohne Präfix.

Gewählt: Fallback erlaubt bei `NODE_ENV` **nicht gesetzt**, `development` oder `test`.
Bei allem anderen — `production`, `staging` und jedem künftigen Wert — ist `JWT_SECRET`
Pflicht. Ein neuer Umgebungsname ist damit von sich aus streng statt von sich aus offen.

### E-2: Riegel an zwei Stellen — Start und Verwendung

- `server.ts`: Startriegel neben dem SESSION_SECRET-Riegel, `process.exit(1)`. Ein
  fehlendes Secret fällt beim Deploy sofort auf, nicht erst beim ersten Login.
- `jwt.ts`: `resolveJwtSecret()` als Funktion statt Modulkonstante, wirft nach derselben
  Regel. Wortgleiches Muster zu `services/workTimeChangeToken.ts:94-106`. Nötig, weil die
  Modulkonstante zur Importzeit einfriert — ein Test, der `process.env.JWT_SECRET` setzt,
  käme sonst zu spät.

### E-3: Seed-Härtung bricht ab, statt still weiterzulaufen

Bei `NODE_ENV` außerhalb der Positivliste und fehlendem `SEED_ADMIN_PASSWORD` wirft
`seedDatabase()`. Der Server startet dann nicht. Die Alternative — Admin überspringen und
weiterlaufen — hinterlässt ein System ohne Zugang und sieht dabei gesund aus; das ist die
schlechtere Falle. Entspricht dem Vorgehen bei SESSION_SECRET (`server.ts:71-72`).

Kein Regressionsrisiko für die laufende Produktion: `seed.ts:21-24` kehrt früh zurück,
sobald ein Nutzer `admin` **oder** die Adresse `admin@timetracking.local` existiert. Auf
`production.db` und auf `database-staging.db` ist das der Fall.

Die Klartextzeile `logger.info('   Password: admin123')` (`seed.ts:59`) entfällt ersatzlos.

### E-4: Staging bekommt `/home/ubuntu/database-staging.db`

Nicht `production.db` (siehe N-2). Zwei Prozesse auf einer SQLite-Datei sind der
dokumentierte Schadensmechanismus.

### E-5: Getrennte Secrets ergeben sich von selbst

Die beiden `.env` liegen in getrennten Verzeichnissen
(`TimeTracking-Clean/server/.env`, `TimeTracking-Green/server/.env`). Jeder Workflow
erzeugt sein eigenes `JWT_SECRET` und schreibt es in seine eigene Datei — die Instanzen
bekommen zwangsläufig verschiedene Schlüssel. Genau das bricht die Kette
Green-Token → Produktion. Wird als Kommentar in beiden Workflows festgehalten, damit
niemand sie später „vereinheitlicht".

### E-6: `GET /api/holidays` bleibt offen

Der Auftrag nennt `:61` und `:106`. Die Leseroute liefert deutsche Feiertage — kein
Personendatum. Sie zu schließen birgt Regressionsrisiko, falls das Frontend Feiertage vor
dem Login lädt. Bleibt unberührt und wird hier benannt statt stillschweigend geändert.

---

## 2. Aufgaben

### Stufe A — Quelltext und Workflows (lokal, kein Push)

| # | Aufgabe | Dateien | Commit |
|---|---|---|---|
| A1 | `resolveJwtSecret()` mit Positivliste; hartkodierter Fallback raus | `server/src/utils/jwt.ts` | 1 |
| A2 | Startriegel `JWT_SECRET` neben dem SESSION_SECRET-Riegel | `server/src/server.ts` | 1 |
| A3 | `JWT_SECRET` erzeugen **und persistieren**, Muster wortgleich zu SESSION_SECRET (`.env` anlegen + `grep`/`cut -d= -f2-` + Nachtrag bei Fehlen); an `start_server()` durchreichen | `.github/workflows/deploy-server.yml`, `.github/workflows/deploy-staging.yml` | 1 |
| A4 | `requireAuth, requireAdmin` auf POST `/` und DELETE `/:id`; `requireAuth` vor den drei bestehenden `requireAdmin`-Routen ergänzen (N-1) | `server/src/routes/holidays.ts` | 2 |
| A5 | Seed-Härtung: `SEED_ADMIN_PASSWORD` Pflicht außerhalb der Positivliste, Klartext-Log raus | `server/src/database/seed.ts` | 3 |
| A6 | `DATABASE_PATH=/home/ubuntu/database-staging.db` exportieren, an `start_server()` und `migrate:prod` durchreichen | `.github/workflows/deploy-staging.yml` | 4 |
| A7 | Doku: `ENV.md` (JWT_SECRET aufnehmen, N-2 korrigieren), `ecosystem.production.config.js` Kopfkommentar, `CHANGELOG.md` unter `[Unreleased]` | drei Dateien | 5 |

**Prüfung nach Stufe A:** `npx tsc --noEmit` in `server/` sauber · `npm test` in `server/`
grün · beide Workflows durch einen YAML-Parser · `bash -n` über die extrahierten
`script`-Blöcke · Volltextsuche `dev-jwt-secret-change-in-production` = 0 Treffer in
`server/src/`.

### Stufe B — Auslieferung Produktion (erst nach ausdrücklicher Freigabe)

1. **Backup-Ritual** (Anweisung des Anwenders):
   - Backup **über die App** („Datenbank Backups" → „Backup erstellen") — `createBackup()`
     (`services/backupService.ts:123`) setzt den `wal_checkpoint(TRUNCATE)` auf der
     *eigenen* Verbindung des Servers. Kein Fremdprozess auf `production.db`.
   - `PID=$(pm2 pid timetracking-server | tr -d '[:space:]')`, Gegenprobe über
     `/proc/$PID/cmdline`, dann `ls -l /proc/$PID/fd | grep production.db` — kein `(deleted)`.
   - `stat -L -c%s` auf den WAL-Dateizeiger muss `0` liefern.
   - `md5sum` der frischen Sicherung gegen eine zweite Kopie.
   - Ausgangslage bereits gemessen (05.09.2026, lesend): `production.db-wal` = **0 B**,
     PID 39243, 14 h Laufzeit, 0 Neustarts.
2. **Ankündigung an die Nutzer:** Die Secret-Rotation macht alle bestehenden JWTs
   ungültig — **einmalige Abmeldung aller Nutzer**. Beabsichtigt, muss aber vorher raus.
3. `git push origin main` → `deploy-server.yml` läuft.
   **Risiko, das dabei bleibt:** Der Build (`npm install` über 449 Pakete + voller `tsc`)
   läuft auf der Produktionsmaschine (956 MB RAM, seit 30.08. 2 GB Swap). Genau das war
   der Ausfall vom 30.08.2026. Der Swap verwandelt Stillstand in Zähigkeit, beseitigt die
   Ursache nicht.
4. Nachkontrolle: `gh run list --limit 1` · `curl .../api/health` · Login, Zeitbuchung,
   Überstunden · `pm2 logs` · Dateizeiger erneut ohne `(deleted)`.

### Stufe C — Green wieder hochfahren (getrennte Freigabe)

Erst wenn Stufe B in Produktion belegt ist. Bedingungen des Anwenders: mit gesetztem
`DATABASE_PATH`, ohne Port 3001 nach außen (`ufw` bleibt zu — Zugriff nur lokal über
SSH-Tunnel). Deploy über `deploy-staging.yml`, danach `pm2 env` gegenprüfen:
`DATABASE_PATH=/home/ubuntu/database-staging.db`, und `JWT_SECRET` **verschieden** vom
Produktionswert (Vergleich der Längen und der ersten 6 Zeichen, nicht der Volltext).

---

## 3. Was dieser Vorgang ausdrücklich **nicht** anfasst

- Vuln 4, 6, 7, 8 — Stufe 2, Phase 15.
- Vuln 2 (WebSocket-Auth), Vuln 5 (TLS) — Stufe 3, Phase 16, brechen v1.9.1-Clients.
- `PROJECT_SPEC.md:2048` / `PROJECT_STATUS.md:621` („HTTPS + TLS 1.3", „Data Encryption
  🟢 Active") — falsche Zusicherungen, gehören zu Stufe 3.
- `SESSION_SECRET`: behält seinen `production`-Riegel. Dieselbe Lücke wie bei JWT besteht
  dort formal auch, ist aber folgenlos, weil beide Workflows `SESSION_SECRET` ohnehin
  setzen und persistieren. Umbau ohne Auftrag wäre hier Nebenwirkung, kein Nutzen.
- `GET /api/holidays` (E-6).
- Der Build auf der Produktionsmaschine (`tsc` in den GitHub-Runner ziehen) — eigener
  Vorgang, in STATE.md bereits als nächster Schritt notiert.
