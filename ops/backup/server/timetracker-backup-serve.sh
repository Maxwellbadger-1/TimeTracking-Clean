#!/bin/bash
# Erzwungener SSH-Befehl für den Benutzer ttbackup (Abholung durch den Mac mini).
# In /var/lib/ttbackup/.ssh/authorized_keys:
#   restrict,command="/usr/local/sbin/timetracker-backup-serve" ssh-ed25519 AAAA... timetracker-backup-macmini
#
# Erlaubt nur:
#   list         -> "sha256  dateiname" je verschlüsselter Sicherung
#   get <datei>  -> Inhalt einer verschlüsselten Sicherung
#   ack <datei>  -> meldet, dass <datei> sicher in iCloud Drive liegt
# Unverschlüsselte Daten sind für diesen Benutzer nicht lesbar.
set -euo pipefail

EXTERN=${TT_EXTERN:-/var/backups/timetracker/extern}
ABHOLUNG=${TT_ABHOLUNG:-/var/lib/ttbackup/letzte_abholung}
MUSTER='^timetracker_[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}\.tar\.gpg$'

read -r befehl datei rest <<< "${SSH_ORIGINAL_COMMAND:-}" || true

pruefe_name() {
    if [ -n "${rest:-}" ] || ! [[ "${datei:-}" =~ $MUSTER ]] || [ ! -f "$EXTERN/$datei" ]; then
        echo "Unbekannte Datei" >&2
        exit 2
    fi
}

case "${befehl:-}" in
    list)
        [ -z "${datei:-}" ] || { echo "list erwartet keine Argumente" >&2; exit 2; }
        find "$EXTERN" -maxdepth 1 -name 'timetracker_*.tar.gpg.sha256' -exec cat {} + | sort -k2
        ;;
    get)
        pruefe_name
        logger -t timetracker-backup-serve "Abholung: $datei" || true
        exec cat -- "$EXTERN/$datei"
        ;;
    ack)
        pruefe_name
        printf '%s\t%s\n' "$(date -u +%FT%TZ)" "$datei" > "$ABHOLUNG"
        logger -t timetracker-backup-serve "Bestätigt in iCloud Drive: $datei" || true
        ;;
    *)
        echo "Erlaubt sind nur: list, get <datei>, ack <datei>" >&2
        exit 2
        ;;
esac
