#!/bin/bash
# Täglicher Wachhund: meldet per Push, wenn die letzte erfolgreiche Sicherung oder
# die letzte bestätigte iCloud-Ablage durch den Mac mini zu alt ist.
# Sonntags kommt zusätzlich eine kurze "alles in Ordnung"-Meldung.
#
# Installiert als /usr/local/sbin/timetracker-backup-watchdog, gestartet von
# timetracker-backup-watchdog.timer. TT_*-Variablen nur für Tests.
set -euo pipefail

STATUS=${TT_STATUS:-/var/backups/timetracker/status/letzte_sicherung}
ABHOLUNG=${TT_ABHOLUNG:-/var/lib/ttbackup/letzte_abholung}
CONF=${TT_CONF:-/etc/timetracker-backup/backup.conf}
MAX_SICHERUNG_STD=26
MAX_ABHOLUNG_STD=50

# shellcheck source=/dev/null
source "$CONF"
: "${NTFY_URL:?}"

notify() { curl -fsS -m 20 -H "Title: $1" -H "Priority: $2" -H "Tags: $3" -d "$4" "$NTFY_URL" >/dev/null; }

alter_std() { # ISO-Zeit -> Stunden bis jetzt
    echo $(( ( $(date +%s) - $(date -d "$1" +%s) ) / 3600 ))
}

probleme=()

if [ -f "$STATUS" ]; then
    s_zeit=$(sed -n 's/^zeit=//p' "$STATUS")
    s_name=$(sed -n 's/^name=//p' "$STATUS")
    s_alter=$(alter_std "$s_zeit")
    (( s_alter > MAX_SICHERUNG_STD )) && probleme+=("Letzte erfolgreiche Sicherung ist $s_alter Stunden alt ($s_name). Log: journalctl -u timetracker-backup -n 100")
else
    s_alter="-"; s_name="keine"
    probleme+=("Es gibt noch keine erfolgreiche Sicherung.")
fi

if [ -f "$ABHOLUNG" ]; then
    a_zeit=$(cut -f1 "$ABHOLUNG")
    a_name=$(cut -f2 "$ABHOLUNG")
    a_alter=$(alter_std "$a_zeit")
    (( a_alter > MAX_ABHOLUNG_STD )) && probleme+=("Der Mac mini hat seit $a_alter Stunden keine Sicherung mehr in iCloud Drive bestätigt (zuletzt $a_name). Log auf dem Mac: ~/.timetracker-backup/abholung.log")
else
    a_alter="-"; a_name="keine"
    probleme+=("Der Mac mini hat noch nie eine Sicherung in iCloud Drive bestätigt.")
fi

if (( ${#probleme[@]} > 0 )); then
    notify "TimeTracker Sicherung: Handlungsbedarf" high warning "$(printf '%s\n' "${probleme[@]}")"
    printf '%s\n' "${probleme[@]}" >&2
    exit 1
fi

if [ "$(date +%u)" = 7 ]; then
    notify "TimeTracker Sicherung: alles in Ordnung" low white_check_mark \
        "Server: $s_name (vor $s_alter Std., Test-Wiederherstellung ok). iCloud: $a_name (vor $a_alter Std.)."
fi
echo "ok: Sicherung $s_name, iCloud $a_name"
