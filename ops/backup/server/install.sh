#!/bin/bash
# Richtet die Sicherung auf dem TimeTracker-Server ein bzw. aktualisiert sie. Idempotent.
# Aufruf (als root, im Ordner mit den Dateien): sudo bash install.sh
#
# Fasst die Live-Datenbank nicht an. Legt an: Benutzer ttbackup (nur Abholung per
# eingeschränktem SSH-Schlüssel), Skripte in /usr/local/sbin, systemd-Units,
# /etc/timetracker-backup/{passphrase,backup.conf}. Passphrase und ntfy-Topic werden nur
# beim ersten Mal erzeugt und danach nie überschrieben.
set -euo pipefail
cd "$(dirname "$0")"

# Prüfwerkzeug für die Test-Wiederherstellung (arbeitet nur auf Kopien)
if ! command -v sqlite3 >/dev/null; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y -q sqlite3
fi

# Abholbenutzer ohne Passwort; Zugang nur per eingeschränktem SSH-Schlüssel
if ! id ttbackup >/dev/null 2>&1; then
    useradd --system --home-dir /var/lib/ttbackup --create-home --shell /bin/bash ttbackup
fi
# "*" statt "!": kein gültiges Passwort, aber kein gesperrtes Konto, das sshd abweisen könnte
usermod -p '*' ttbackup
install -d -m 700 -o ttbackup -g ttbackup /var/lib/ttbackup /var/lib/ttbackup/.ssh
touch /var/lib/ttbackup/.ssh/authorized_keys
chown ttbackup:ttbackup /var/lib/ttbackup/.ssh/authorized_keys
chmod 600 /var/lib/ttbackup/.ssh/authorized_keys

install -m 755 timetracker-backup.sh          /usr/local/sbin/timetracker-backup
install -m 755 timetracker-backup-serve.sh    /usr/local/sbin/timetracker-backup-serve
install -m 755 timetracker-backup-watchdog.sh /usr/local/sbin/timetracker-backup-watchdog
install -m 644 timetracker-backup.service timetracker-backup.timer \
               timetracker-backup-watchdog.service timetracker-backup-watchdog.timer /etc/systemd/system/

install -d -m 700 /etc/timetracker-backup
if [ ! -f /etc/timetracker-backup/passphrase ]; then
    ( umask 077; openssl rand -base64 33 | tr -d '\n' > /etc/timetracker-backup/passphrase )
    echo "Neue Passphrase erzeugt: /etc/timetracker-backup/passphrase (in den Passwort-Manager übernehmen!)"
fi
NEUES_TOPIC=0
if [ ! -f /etc/timetracker-backup/backup.conf ]; then
    # Topics auf ntfy.sh sind nur durch ihren Namen geschützt — daher der Zufallsanteil
    ( umask 077; printf 'NTFY_URL=https://ntfy.sh/timetracker-backup-%s\n' "$(openssl rand -hex 12)" \
        > /etc/timetracker-backup/backup.conf )
    NEUES_TOPIC=1
fi
# shellcheck source=/dev/null
source /etc/timetracker-backup/backup.conf

systemctl daemon-reload
systemctl enable --now timetracker-backup.timer timetracker-backup-watchdog.timer
systemctl list-timers --no-pager 'timetracker-*'

if [ "$NEUES_TOPIC" = 1 ]; then
    curl -fsS -m 20 -H "Title: TimeTracker Sicherung eingerichtet" -H "Tags: floppy_disk" \
        -d "Diese Benachrichtigungen kommen vom TimeTracker-Server (129.159.8.19)." "$NTFY_URL" >/dev/null \
        && echo "Testnachricht gesendet."
fi
echo "ntfy-Adresse zum Abonnieren: $NTFY_URL"
