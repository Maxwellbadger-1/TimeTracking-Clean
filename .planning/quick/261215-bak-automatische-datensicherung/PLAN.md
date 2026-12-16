# PLAN — Automatische, krisensichere Datensicherung (Muster DPolG)

**Erstellt:** 2026-12-15 · **Status:** abgeschlossen. Teil A und B umgesetzt am 15.12.2026. Mac mini A6.4 belegt am 16.12.2026: Abholung 05:45 bestätigt, `letzte_abholung` = `timetracker_2026-12-16_0130`.
**Nachtrag 16.12.2026:** Der Mac mini hat die Ordner neu geordnet. Sicherungen liegen jetzt in iCloud `Backups/TimeTracker/`, Skripte und Schlüssel in `Backups/_Einrichtung/TimeTracker/`. Siehe `docs/BACKUP.md`.
**Nachtrag 15.12.2026 (Anwender):** Ablageziel auf dem Mac ist **iCloud Drive** statt OneDrive. Wo unten „OneDrive" steht, gilt iCloud Drive (`~/Library/Mobile Documents/com~apple~CloudDocs/TimeTracker-Backups`).
**Anlass:** Prüfung der Sicherungen am 15.12.2026 (Befunde unten in Abschnitt 1).
**Vorlage:** `DPolG Booking/ops/backup/` und `DPolG Booking/docs/BACKUP.md` (vollständig gelesen,
Stand 15.12.2026). Übernommen wird das Muster, nicht der Code 1:1 — DPolG sichert PostgreSQL per
`pg_dump`, der TimeTracker hat eine SQLite-Datei, die nur der Serverprozess öffnen darf.

---

## 1. Ausgangslage (gemessen am 15.12.2026)

| # | Befund | Beleg |
|---|---|---|
| 1 | Alle Sicherungen liegen auf derselben Platte wie die Live-DB (`/dev/sda1`, eine Free-Tier-VM). Kopien außerhalb nur per Hand-Download. | `lsblk`, `ls` auf dem Server |
| 2 | Predeploy-Kopie per `cp` bei laufendem Server ist unvollständig: 1412 statt 1413 `audit_log`-Zeilen gegenüber der `stopped`-Kopie 5 Min. später. | `production.predeploy_20261214_100828.db` vs. `production.stopped_20261214_101342.db` |
| 3 | Restore über die App lässt Migrationen aus: Sicherung vor 016 eingespielt → `special` abgewiesen bis zum Neustart; Oberfläche meldet „Kein Neustart nötig". | Probe auf Kopie; `backupService.ts:260`, `BackupPage.tsx:83` |
| 4 | `14-ROLLBACK-RUNBOOK.md` startet ohne `JWT_SECRET` und öffnet `production.db` per `VACUUM INTO`. | Runbook Abschnitt 1/3 |
| 5 | `scripts/production/backup-db.sh` holt `server/database.db` — auf dem Server eine leere 16-KB-Datei. | `ls` auf dem Server |
| 6 | Fehlgeschlagene Sicherung steht nur im Log, niemand wird benachrichtigt; frische Sicherung wird nicht geprüft. | `cronService.ts:37-42`, `ARCHITECTURE.md` „Backup Verification" |
| 7 | Rückblick ≈ 4 Wochen (30 Dateien, manuelle zählen mit). | `backupService.ts:292` |
| 8 | Vier DB-Dateien im öffentlichen Repo (Testdaten, bcrypt-Hashes, eine E-Mail-Adresse). | `git ls-files` |

Was nachweislich funktioniert: nächtliche Sicherung lückenlos seit 19.11.; alle Server-Sicherungen
`integrity_check: ok`; Server bootet lokal auf der Sicherung vom 15.12. (HTTP 200, Migrationen
aktuell, Neuberechnung 15/0).

**Teil A** dieses Plans schließt 1, 6, 7. **Teil B** schließt 2–5 und 8.

---

## 2. Entscheidungen

| Frage | Entscheidung | Begründung |
|---|---|---|
| Wer erzeugt die Sicherung? | **Weiterhin der Serverprozess** (02:00, eigene Verbindung). Der systemd-Dienst fasst nur die fertige Sicherungsdatei an. | Ein eigener Prozess auf `production.db` hat zweimal die WAL abgehängt (CLAUDE.md, „Produktionsdatenbank"). Ein `pg_dump`-Äquivalent von außen ist hier verboten. |
| Womit wird verglichen? | Der Server schreibt beim Sichern eine **Begleitdatei** (`.manifest`) mit SHA-256 der Kopie, letzter Migration und Zeilenzahl jeder Tabelle — gezählt über dieselbe Verbindung im selben synchronen Block wie die Kopie. | Ersetzt „Zeilenzahlen vorher/nachher" aus DPolG, ohne die Live-DB von außen zu lesen. Weil Node einthreadig ist und nichts anderes schreibt, ist der Vergleich **exakt**. |
| Prüfwerkzeug auf dem Server | `sqlite3`-CLI per apt (3.37.2). Das Skript arbeitet nur in seinem `mktemp`-Arbeitsordner und bricht ab, wenn ein Pfad unter `/home/ubuntu/databases/` liegt. | Unabhängig von `node_modules`, die jedes Deployment neu baut. |
| Test-Wiederherstellung | `VACUUM INTO` aus einer Arbeitskopie in eine frische Wegwerf-Datei, darauf `integrity_check`, `foreign_key_check`, Zeilenzahlen, Migration. | `VACUUM INTO` baut die Datenbank Seite für Seite neu auf — das SQLite-Gegenstück zu `pg_restore`. |
| Häufigkeit | **Nachts, einmal.** | Eine Mittagssicherung läge bis zur nächsten Abholung nur auf demselben Server und schützt nicht vor dessen Verlust. Ausbau später möglich (zweiter Abholtermin). |
| ntfy | **Eigenes Topic** `https://ntfy.sh/timetracker-backup-<24 Hex-Zeichen>`, von `install.sh` erzeugt. Abo in der ntfy-App einmalig. | Klare Trennung von DPolG; Topics auf ntfy.sh sind nur durch ihren Namen geschützt, daher Zufallsanteil. |
| Aufbewahrung | Server lokal (unverschlüsselt, nur root): 14 + Monatserste 12. Server extern (verschlüsselt, Abholung): 7. OneDrive: 30 + Monatserste 24. Mac lokal: 14. App-Ordner: unverändert 30. | Vorgabe + DPolG-Werte für Mac/OneDrive. |
| Uhrzeiten (Europe/Berlin) | Server-Sicherung 02:00 (besteht) → Prüfung/Verschlüsselung **02:30** → Mac-Abholung **05:45** → Wachhund **09:45** | 15 Min. versetzt zu DPolG (05:30/09:30), damit die Protokolle beider Systeme nicht ineinanderlaufen. |
| Namen | Server: Benutzer `ttbackup`, `/usr/local/sbin/timetracker-backup{,-serve,-watchdog}`, Units `timetracker-backup{,-watchdog}.{service,timer}`, `/etc/timetracker-backup/`, `/var/backups/timetracker/{lokal,extern,status}`, `/var/lib/ttbackup/`. Mac: Label `de.timetracker.backup-abholung`, `~/.timetracker-backup/`, `~/TimeTracker-Backups/`, `OneDrive…/TimeTracker-Backups/`, Schlüsselkommentar `timetracker-backup-macmini`. Dateien: `timetracker_JJJJ-MM-TT_HHMM.tar.gpg` (UTC-Stempel wie DPolG). | Keine Überschneidung mit `dpolgbackup`, `~/.dpolg-backup`, `de.dpolg.backup-abholung`. Der Systembenutzer `backup` (uid 34) existiert auf dem Server und wird nicht benutzt. |
| Passphrase | `install.sh` erzeugt sie (`openssl rand -base64 33`) in `/etc/timetracker-backup/passphrase` (0600 root). Du überträgst sie in den Passwort-Manager. | Wie DPolG. Ohne sie sind die OneDrive-Kopien wertlos. |
| Ort im Repo | `ops/backup/server/`, `ops/backup/mac/`, `docs/BACKUP.md` | Wie DPolG. Das Repo ist öffentlich: Es enthält keine Geheimnisse (Passphrase, ntfy-Topic, privater Schlüssel bleiben außerhalb). |

Voraussetzungen auf dem Server, lesend geprüft am 15.12.: Ubuntu 22.04.5, systemd 249 (Zeitzone im
`OnCalendar` unterstützt), gpg 2.2.27, OpenSSL 3.0.2, `/usr/bin/node` v20.19.5, `sudo -n` ok,
`https://ntfy.sh` erreichbar (200), sshd nur mit Schlüssel, kein `AllowUsers`. Host-Schlüssel
ed25519 `SHA256:Xao2FrtSNkcTGMMCc2JYBxiRyf6fY/LyU854NYiAmwU`.

---

## 3. Teil A — Automatische Datensicherung

### A1 · Server-Code: Begleitdatei zur Sicherung (`server/src/services/backupService.ts`)

1. `createBackup()`:
   - Ergebnis von `wal_checkpoint(TRUNCATE)` auswerten; `busy !== 0` → Fehler werfen statt einer
     möglicherweise unvollständigen Kopie (heute verworfen, Zeile 123). Der Prüfpunkt selbst bleibt
     — er ist der Rettungsweg bei abgehängter WAL.
   - Nach `copyFileSync` im **selben synchronen Block**: Tabellenliste aus `sqlite_master`
     (ohne `sqlite_%`), `COUNT(*)` je Tabelle, letzte Zeile aus `migrations`, SHA-256 der Kopie.
   - Schreiben nach `<name>.manifest.tmp`, dann `rename` → `<name>.manifest` (nie halb geschrieben).
     Format (zeilenweise, ohne JSON — auf dem Server gibt es kein `jq`):
     ```
     format=1
     erstellt=2026-12-16T02:00:00+01:00
     datei=database-backup-2026-12-16_02-00-00.db
     sha256=<hex>
     letzte_migration=016_add_special_absence_type
     tabelle absence_requests 76
     tabelle activities 12
     …
     ```
2. `cleanOldBackups()`: zur gelöschten `.db` auch `.manifest` entfernen.
3. Unverändert: Dateiname, Rotation (30), `listBackups()` (filtert weiter auf `.db`),
   `resolveBackupPath()` (verlangt `.db` — eine `.manifest` ist nie Download-/Restore-Ziel).
4. Tests `server/src/services/backupService.test.ts` (neu, vitest, temporäre DB):
   Manifest vorhanden, SHA-256 stimmt mit der Kopie, Zeilenzahlen = tatsächliche Zahlen der Kopie,
   letzte Migration stimmt, Aufräumen nimmt das Manifest mit, `busy`-Fall wirft (Pragma gemockt).
5. Gates: `npx tsc --noEmit`, `npm run test:run` (Ausgangsstand 578 grün / 3 rot — rote Menge darf
   nicht wachsen).

### A2 · Server-Betrieb (`ops/backup/server/`)

| Datei | Inhalt |
|---|---|
| `timetracker-backup.sh` | `set -Eeuo pipefail`, `umask 077`, Schritt-Variable + `trap` → ntfy `urgent` bei jedem Fehler (wie DPolG). Ablauf: **Vorbereitung** (Ordner `711/700/750 root:ttbackup`, Passphrase lesbar, freier Platz ≥ 4 × Sicherungsgröße) → **Quelle wählen**: neueste `database-backup-*.db` mit `.manifest` im App-Ordner `/home/ubuntu/TimeTracking-Clean/backups/`; Abbruch, wenn älter als 26 h oder identisch mit der zuletzt verarbeiteten (`status/letzte_quelle`) — das meldet eine ausgefallene 02:00-Sicherung → **Kopieren** in `mktemp`-Ordner; Pfad-Schranke gegen `/home/ubuntu/databases/` → **Prüfsumme** gegen Manifest → **Test-Wiederherstellung** (`VACUUM INTO` in Wegwerf-Datei; `integrity_check` = ok; `foreign_key_check` leer; Zeilenzahlen und Tabellenmenge exakt = Manifest; letzte Migration = Manifest) → **Verschlüsseln** (`tar` aus `.db` + `.manifest`; gpg `--symmetric --cipher-algo AES256`, eigenes `GNUPGHOME` im Arbeitsordner; Entschlüsselungsprobe per SHA-256 gegen den Klartext-tar) → **Ablegen** (`lokal/` 0600 root; `extern/` 0640 root:ttbackup samt `.sha256`) → **Aufräumen** (Funktion aus DPolG, Monatsteil `${f:12:7}` statt `${f:6:7}`) → **Status** (`status/letzte_sicherung` mit zeit/name/größe/tabellen/zeilen/quelle; `letzter_fehler` entfernen). |
| `timetracker-backup-serve.sh` | Forced Command, nur `list` / `get <datei>` / `ack <datei>`; Muster `^timetracker_[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}\.tar\.gpg$`; Logeintrag per `logger -t timetracker-backup-serve`. Wortgleich zur DPolG-Fassung bis auf Pfade/Muster. |
| `timetracker-backup-watchdog.sh` | Alarm `high`, wenn Sicherung > 26 h oder Mac-Bestätigung > 50 h alt; sonntags `low` „alles in Ordnung". |
| `*.service` / `*.timer` | `OnCalendar=*-*-* 02:30:00 Europe/Berlin` bzw. `09:45:00`, `Persistent=true`; Sicherungsdienst `Nice=10`, `IOSchedulingClass=idle`. |
| `install.sh` | Idempotent: `apt-get install -y sqlite3` (falls fehlend), Benutzer `ttbackup` (system, Home `/var/lib/ttbackup`, Shell `/bin/bash`, kein Passwort), `authorized_keys` 0600, Skripte nach `/usr/local/sbin/`, Units nach `/etc/systemd/system/`, Passphrase und `backup.conf` (neues ntfy-Topic) nur beim ersten Mal, Testpush „Einrichtung abgeschlossen", `systemctl enable --now` beider Timer, `systemctl list-timers 'timetracker-*'`. |

Alle Pfade im Sicherungsskript sind über Umgebungsvariablen überschreibbar (`TT_QUELLE`, `TT_BASE`,
`TT_PASSFILE`, `TT_CONF`) — nur für die Sandbox-Tests in A5; die Units setzen keine.

### A3 · Mac mini (`ops/backup/mac/`, bash 3.2)

| Datei | Inhalt |
|---|---|
| `abholung.sh` | Abgeleitet von DPolG `abholung.sh`: `SERVER="ttbackup@129.159.8.19"`, `DIR=~/.timetracker-backup`, `LOKAL=~/TimeTracker-Backups`, Muster `timetracker_…`, Monatsteil `substr($0, 13, 7)`, Mitteilung „TimeTracker Sicherung". Ablauf unverändert: list → je neue Datei get → SHA-256 prüfen → `~/TimeTracker-Backups` + OneDrive (über `.teil` + `mv`) → neueste in OneDrive nachprüfen → `ack` → aufräumen. Keine bash-4-Mittel (`mapfile`, assoziative Arrays, `${x,,}`). |
| `install.sh` | Label `de.timetracker.backup-abholung`, Start 05:45 + `RunAtLoad`, OneDrive-Ordner wie DPolG (Argument oder Autoerkennung), Host-Schlüssel des TimeTracker-Servers fest eingetragen (Zeile oben), eigener Schlüssel `~/.timetracker-backup/id_ed25519`. Gibt den öffentlichen Schlüssel **im Terminal aus** (kein iCloud-Ordner nötig). |

### A4 · Dokumentation

- `docs/BACKUP.md` (neu): Überblick mit Uhrzeiten, Ablagetabelle, Prüfbefehle, drei
  Wiederherstellungswege:
  1. **App** (Datenbank Backups → Wiederherstellen) — bis B1 erledigt ist: danach Server neu starten.
  2. **Server-Kopie** — WAL-Prüfung nach CLAUDE.md → `pm2 stop timetracking-server` (nicht
     `delete`, damit die gespeicherte Umgebung samt `JWT_SECRET` erhalten bleibt) →
     `production.db`, `-wal`, `-shm` umbenennen → Sicherung an ihre Stelle kopieren →
     `pm2 start timetracking-server` → Health-Check und Funktionstest.
  3. **OneDrive** (Server verloren) — `gpg --decrypt` (Mac: `brew install gnupg`, Windows: Git Bash),
     `tar -xf`, SHA-256 gegen `.manifest`, neuen Server nach `ENV.md` aufsetzen, Datei nach
     `/home/ubuntu/databases/production.db`, Deployment. Neue `SESSION_SECRET`/`JWT_SECRET` entstehen
     automatisch — einmalige Neuanmeldung aller Nutzer.
- `ENV.md` §5, `ARCHITECTURE.md` (Backup-Abschnitt inkl. „Off-Site Backup"), `PROJECT_STATUS.md`
  (Zeile „Backups", falsche Angabe „Encrypted backups" Zeile 631), `.claude/CLAUDE.md` (Verweis in
  „Wo steht was"; Hinweis, dass die `sqlite3`-CLI auf dem Server nur für Kopien da ist),
  `CHANGELOG.md` [Unreleased].

### A5 · Tests — ausschließlich mit Kopien

| Test | Wo | Erwartung |
|---|---|---|
| Unit-Tests A1 | lokal | grün; Gesamtmenge 578+n grün / 3 rot |
| Sicherungsskript, Gutfall | Server, Sandbox `/tmp/tt-backup-probe/` mit **kopierten** App-Sicherungen + selbst erzeugtem Manifest, Test-Passphrase, Test-Topic | Exit 0, `.tar.gpg` entschlüsselbar, Statusdatei korrekt |
| Fehlerfälle | dieselbe Sandbox | je Exit ≠ 0 **und** Push: (a) ein Byte der Kopie verändert → Prüfsumme; (b) Zeilenzahl im Manifest verändert → Vergleich; (c) Manifest fehlt; (d) Quelle > 26 h bzw. bereits verarbeitet; (e) Passphrase fehlt; (f) beschädigte Datei (abgeschnitten) → `integrity_check`; (g) Quellpfad unter `/home/ubuntu/databases/` → Abbruch vor jedem Lesen |
| Aufbewahrung | lokal (Git Bash) mit leeren Platzhalterdateien über 16 Monate | genau 14 neueste + Monatserste der 12 neuesten Monate bleiben |
| Forced Command | Server, Aufruf mit gesetztem `SSH_ORIGINAL_COMMAND` | `list`/`get`/`ack` gehen; `get ../x`, `get a b`, `get x; rm`, `rm`, leer → Exit 2 |
| Wachhund | Sandbox mit zurückdatierten Statusdateien | Push bei > 26 h / > 50 h / fehlend; still sonst |
| Mac-Skript | lokal mit `bash` und Attrappe für `ssh` (Prüfsummen-, Abbruch- und Bestätigungslogik); Schlusstest am Mac mini (bash 3.2) durch dich | Log zeigt „bestätigt: …" |
| **Wiederherstellungsprobe Ende-zu-Ende** | lokal: eine Datei aus OneDrive entschlüsseln, SHA-256 gegen Manifest, Server lokal darauf starten (wie am 15.12.) | HTTP 200, Migrationen aktuell, Neuberechnung 15/0 |

Kein Test öffnet `production.db`. Vor jedem Eingriff auf dem Server die WAL-Prüfung aus CLAUDE.md
(`ls -l /proc/$PID/fd | grep production.db` ohne `(deleted)`).

### A6 · Ausrollen (jeder Schritt auf dem Produktionsserver erst nach deinem Okay)

1. A1 committen → `git push` → Auto-Deploy → Pflichtprüfung nach CLAUDE.md (`gh run list`, Health,
   Funktionstest). Danach in der App „Backup erstellen" → Manifest liegt neben der Datei.
2. Sandbox-Tests A5 auf dem Server (installiert vorher nur `sqlite3` per apt).
3. `sudo bash install.sh` → Passphrase einmal anzeigen lassen, du überträgst sie in den
   Passwort-Manager; ntfy-Topic in der App abonnieren; erster Lauf `systemctl start
   timetracker-backup`, Log `journalctl -u timetracker-backup -n 50`.
4. Mac mini: `ops/backup/mac/` dorthin bringen (`git pull` oder Download), `bash install.sh`;
   ausgegebenen öffentlichen Schlüssel an mich → ich trage ihn mit
   `restrict,command="/usr/local/sbin/timetracker-backup-serve"` ein.
5. Am Folgetag: Statusdatei, `letzte_abholung`, Datei in OneDrive, kein Alarm. Danach die
   Ende-zu-Ende-Wiederherstellungsprobe.
6. Doku A4 committen.

**Rückweg:** `systemctl disable --now timetracker-backup.timer timetracker-backup-watchdog.timer`,
Mac: `launchctl bootout gui/$(id -u)/de.timetracker.backup-abholung`. A1 ist ein additiver Commit
(einzeln revertierbar); die App-Sicherung selbst ändert ihr Verhalten nur beim `busy`-Fall.

### A7 · Optional, nur du in der Oracle-Konsole

Boot-Volume-Sicherung (Always Free enthält 5 Volume-Backups): Block Storage → Boot Volumes →
Backup-Policy. Ergänzt die Dateisicherung um ein Abbild der ganzen VM.

---

## 4. Teil B — Restbefunde (je eigener Commit, nach Teil A)

| # | Änderung | Test |
|---|---|---|
| B1 | `restoreBackup()` führt nach dem Hot-Swap `runMigrations()` aus (Route wird `async`); scheitert eine Migration → Rückfall auf die Sicherheitskopie. Toast-Text und Serverantwort angleichen. | Unit-Test: Sicherung von vor 016 einspielen → danach `016` in `migrations`, `special` erlaubt; Fehlerfall → Stand vor dem Restore. |
| B2 | `deploy-server.yml`: `cp`-Predeploy-Kopie bei laufendem Server entfernen (die `stopped`-Kopie deckt alles ab und entsteht vor jedem Datenbankzugriff); falschen Pfad in der Migrations-Fehlermeldung (Zeile 260) korrigieren; `databases/backups/` auf die letzten 10 `predeploy`/`stopped` begrenzen (benannte `PRE-*`-Sicherungen bleiben). | YAML-Prüfung; nächstes Deployment im Log nachsehen. |
| B3 | `14-ROLLBACK-RUNBOOK.md` oben als überholt kennzeichnen, Verweis auf `docs/BACKUP.md`. | — |
| B4 | `scripts/production/backup-db.sh`, `scripts/database/restore.sh`, `scripts/database/sync-prod.sh` entfernen bzw. auf korrekten Pfad bringen; Verweise in `scripts/README.md`, `ENV.md` nachziehen. Vorher jede Fundstelle per `grep` prüfen (bekannt: Workflows, CHANGELOG, ENV, PROJECT_STATUS, README). | `grep` = 0 tote Verweise. |
| B5 | Die vier DB-Dateien per `git rm` aus dem Repo nehmen (Historie bleibt — Umschreiben nur auf deinen Wunsch). Prüfen, dass das Produktions-Admin-Passwort nicht dem dieser Testdaten entspricht. | `git ls-files '*.db*'` leer. |
| B6 | Lokal: die beschädigten Downloads vom 20.08. und 27.08. löschen (machst du selbst oder ich auf Zuruf). | — |
| B7 | `PROJECT_STATUS.md`/`CLAUDE.md`: Aussage zum wöchentlichen Staging-Sync im Crontab korrigieren (Crontab ist leer). | — |

---

## 5. Was du beitragen musst

1. Freigabe dieses Plans (ganz oder teilweise).
2. ntfy-Topic in der App abonnieren (Adresse liefert `install.sh`).
3. Passphrase in den Passwort-Manager übernehmen.
4. `install.sh` am Mac mini ausführen und den angezeigten Schlüssel weitergeben.
5. Optional A7 in der Oracle-Konsole.
