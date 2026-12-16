# Datensicherung

Stand: 2026-12-16. Skripte unter [`ops/backup/`](../ops/backup/). Plan und Begründungen:
[`.planning/quick/261215-bak-automatische-datensicherung/PLAN.md`](../.planning/quick/261215-bak-automatische-datensicherung/PLAN.md).
Muster übernommen aus dem DPolG-Buchungssystem (`DPolG Booking/docs/BACKUP.md`), angepasst an SQLite.

## Überblick

```
02:00  Server (Node-Prozess)  Sicherung über die eigene Verbindung: Prüfpunkt, Kopie,
                              Begleitdatei (.manifest: SHA-256, Migration, Zeilen je Tabelle)
02:30  Server (systemd)       Prüfsumme gegen Begleitdatei -> Test-Wiederherstellung
                              (VACUUM INTO in Wegwerf-Datei, integrity_check,
                              foreign_key_check, Zeilen + Migration exakt) -> AES-256 (gpg)
                              mit Entschlüsselungsprobe -> Ablage lokal + zur Abholung
05:45  Mac mini (launchd)     holt die verschlüsselte Kopie per SSH (Benutzer ttbackup,
                              nur list/get/ack) -> iCloud Drive/Backups/TimeTracker
                              + lokale Kopie am Mac -> bestätigt beim Server
09:45  Server (systemd)       Wachhund: Push (ntfy), wenn Sicherung > 26 h oder
                              iCloud-Bestätigung > 50 h alt; sonntags "alles in Ordnung"
```

**Die Live-Datenbank öffnet nur der Serverprozess.** Der systemd-Dienst arbeitet
ausschließlich auf der fertigen Sicherungsdatei und bricht ab, sobald ein Pfad unter
`/home/ubuntu/databases/` liegt (Grund: `.claude/CLAUDE.md`, „Produktionsdatenbank").

| Ort | Inhalt | Aufbewahrung |
|-----|--------|--------------|
| Server `/home/ubuntu/TimeTracking-Clean/backups/` | `database-backup-*.db` + `.manifest` (App, Wiederherstellen über die Oberfläche) | letzte 30 |
| Server `/var/backups/timetracker/lokal/` | `timetracker_*.db` + `.manifest`, geprüft, unverschlüsselt, nur root | 14 + Monatserste 12 Monate |
| Server `/var/backups/timetracker/extern/` | `timetracker_*.tar.gpg` + `.sha256` zur Abholung | 7 |
| iCloud Drive `Backups/TimeTracker/` (auch auf jedem anderen mit iCloud verbundenen Rechner) | `timetracker_*.tar.gpg` | 30 + Monatserste 24 Monate |
| Mac `~/TimeTracker-Backups/` | `timetracker_*.tar.gpg` | 14 |
| Server `/home/ubuntu/databases/backups/` | `production.stopped_*` (bei jedem Deployment, Server gestoppt) | siehe `deploy-server.yml` |

Eine Sicherung ist rund 2 MB groß (Stand Dez. 2026). Dateinamen tragen die **UTC**-Zeit des
Prüflaufs (`timetracker_2026-12-16_0130` = 02:30 Uhr deutscher Winterzeit).

**Passphrase:** `/etc/timetracker-backup/passphrase` (nur root) **und im Passwort-Manager**.
Ohne sie sind die Kopien in iCloud Drive wertlos.
**ntfy-Adresse:** `/etc/timetracker-backup/backup.conf` (in der ntfy-App abonnieren).

## Prüfen

```bash
ssh -i .ssh/oracle_server.key ubuntu@129.159.8.19
sudo cat /var/backups/timetracker/status/letzte_sicherung   # letzte erfolgreiche Prüfung
sudo cat /var/backups/timetracker/status/letzter_fehler     # nur vorhanden nach Fehler
sudo cat /var/lib/ttbackup/letzte_abholung                  # letzte iCloud-Bestätigung
journalctl -u timetracker-backup -n 50                      # Log der letzten Läufe
systemctl list-timers 'timetracker-*'
```

Mac mini: `tail -n 30 ~/.timetracker-backup/abholung.log`

`sudo systemctl start timetracker-backup` startet die Prüfung sofort — sie verarbeitet aber
nur eine **neue** Sicherung. Ist die neueste schon verarbeitet, meldet sie „Keine neue
Sicherung" und schlägt Alarm. Vorher in der App „Backup erstellen" klicken.

## Wiederherstellen

**Jede Wiederherstellung ersetzt den kompletten Datenbestand** — alles nach dem Zeitpunkt
der Sicherung ist danach weg. Deshalb zuerst den aktuellen Stand sichern (App → „Datenbank
Backups" → „Backup erstellen"), sofern der Server noch läuft.

### 1. Über die App (Server läuft)

App → „Datenbank Backups" → Sicherung → „Wiederherstellen". Der Server legt vorher selbst eine
Sicherheitskopie `database-before-restore-*.db` an (nicht in der App-Liste; zurückholen über
Weg 2 mit dieser Datei aus `/home/ubuntu/TimeTracking-Clean/backups/`). Migrationen holt er
nach dem Einspielen selbst nach (seit 15.12.2026); scheitert eine, spielt er den Stand davor
zurück. Kein Neustart nötig.

### 2. Aus einer Sicherung auf dem Server

```bash
ssh -i .ssh/oracle_server.key ubuntu@129.159.8.19
# WAL-Prüfung (CLAUDE.md): steht "(deleted)" dabei -> STOPP, zuerst "Backup erstellen" in der App
PID=$(pm2 pid timetracking-server | tr -d '[:space:]'); ls -l /proc/$PID/fd | grep production.db

sudo ls -la /var/backups/timetracker/lokal/              # Sicherung auswählen
pm2 stop timetracking-server                              # NICHT delete: Umgebung (JWT_SECRET usw.) bleibt gespeichert
cd /home/ubuntu/databases
STAMP=$(date +%Y%m%d_%H%M%S)
mv production.db production.db.VOR-RESTORE_$STAMP         # umbenennen, nicht löschen
[ -f production.db-wal ] && mv production.db-wal production.db-wal.VOR-RESTORE_$STAMP
[ -f production.db-shm ] && mv production.db-shm production.db-shm.VOR-RESTORE_$STAMP
sudo install -m 600 -o ubuntu -g ubuntu /var/backups/timetracker/lokal/timetracker_JJJJ-MM-TT_HHMM.db production.db
pm2 start timetracking-server                             # holt fehlende Migrationen beim Start nach
curl -s http://localhost:3000/api/health
```

Danach Funktionstest in der App (Anmeldung, Zeitbuchung, Überstunden).

### 3. Aus iCloud Drive (Server verloren)

1. Datei entschlüsseln (Mac: `brew install gnupg`; Windows: Git Bash bringt gpg mit):
   ```bash
   gpg --decrypt -o sicherung.tar timetracker_JJJJ-MM-TT_HHMM.tar.gpg   # fragt nach der Passphrase
   tar -xf sicherung.tar          # -> timetracker_….db + timetracker_….manifest
   sha256sum timetracker_JJJJ-MM-TT_HHMM.db; grep sha256 timetracker_JJJJ-MM-TT_HHMM.manifest   # müssen gleich sein
   ```
2. Optional lokal probestarten (Repo ausgecheckt, `npm install` gelaufen):
   ```bash
   DATABASE_PATH="$PWD/timetracker_JJJJ-MM-TT_HHMM.db" PORT=3999 npx tsx server/src/server.ts
   curl -s http://localhost:3999/api/health
   ```
   Auf einer **Kopie** starten — der Server schreibt beim Start (Migrationen, Neuberechnung).
3. Neuen Server nach `ENV.md` aufsetzen, die Datei als `/home/ubuntu/databases/production.db`
   ablegen (Besitzer `ubuntu`, Rechte 600), dann Deployment (`deploy-server.yml`,
   `workflow_dispatch`). `SESSION_SECRET`/`JWT_SECRET` entstehen dabei neu — alle Nutzer
   melden sich einmal neu an.
4. Sicherung neu einrichten (unten); der Host-Schlüssel in `ops/backup/mac/install.sh` muss
   dann auf den neuen Server angepasst werden.

## Einrichtung

**Server** (idempotent, Passphrase und ntfy-Topic werden nur beim ersten Mal erzeugt):
```bash
scp -i .ssh/oracle_server.key -r ops/backup/server ubuntu@129.159.8.19:/tmp/timetracker-backup-install
ssh -i .ssh/oracle_server.key ubuntu@129.159.8.19 'sudo bash /tmp/timetracker-backup-install/install.sh'
```

**Mac mini** (bash 3.2 genügt; unabhängig von der DPolG-Abholung `de.dpolg.backup-abholung`).
Übergabe wie bei DPolG über iCloud Drive, Ordner `Backups/_Einrichtung/TimeTracker/`
(Skripte, `ANLEITUNG.txt`, `CLAUDE.md`, `mac-schluessel.pub`). Die Sicherungen liegen in
`Backups/TimeTracker/`, die Übersicht beider Systeme in `Backups/LIESMICH.txt`.
`ops/backup/mac/` im Repo und `Backups/_Einrichtung/TimeTracker/` sind seit 16.12.2026 gleich.
`install.sh` legt die Sicherungen standardmäßig in `Backups/TimeTracker` ab. Nach einer
Änderung im Repo die Skripte in den iCloud-Ordner kopieren, damit eine Neueinrichtung am Mac
die aktuelle Fassung nimmt. Der Mac selbst liest seinen Ablageort aus
`~/.timetracker-backup/ziel`; eine Änderung der Skripte wirkt dort erst nach erneutem
`install.sh`. Die alten Ordner `TimeTracker-Backup-Mac/` und `TimeTracker-Backups/` (in iCloud)
nicht neu anlegen.
```bash
bash ~/Library/Mobile\ Documents/com~apple~CloudDocs/Backups/_Einrichtung/TimeTracker/install.sh
```
Eingerichtet am 15.12.2026, Mac-Schlüssel `SHA256:Pvz0q/K/ynmGh4xPLgHQMDNtMOhuQHbk/AM1pkqSl40`.
Die erste automatische Abholung lief am 16.12.2026 um 05:45 und wurde bestätigt.
Das Skript legt den öffentlichen Schlüssel als `mac-schluessel.pub` in diesen iCloud-Ordner und
gibt außerdem die fertige Zeile `restrict,command="/usr/local/sbin/timetracker-backup-serve" ssh-ed25519 …`
aus. Sie gehört auf dem Server nach `/var/lib/ttbackup/.ssh/authorized_keys`:
```bash
echo 'restrict,command="/usr/local/sbin/timetracker-backup-serve" ssh-ed25519 AAAA… timetracker-backup-macmini' \
    | sudo tee -a /var/lib/ttbackup/.ssh/authorized_keys
```
Danach: `launchctl kickstart -k gui/$(id -u)/de.timetracker.backup-abholung; sleep 60; tail ~/.timetracker-backup/abholung.log`

**Abschalten:** Server `sudo systemctl disable --now timetracker-backup.timer timetracker-backup-watchdog.timer`;
Mac `launchctl bootout gui/$(id -u)/de.timetracker.backup-abholung`.
