#!/bin/bash
# Holt die verschlüsselten TimeTracker-Sicherungen vom Server und legt sie in OneDrive ab
# (plus zweite Kopie unter ~/TimeTracker-Backups). Bestätigt die neueste Ablage beim
# Server, dessen Wachhund sonst nach 50 Stunden Alarm schlägt.
#
# Läuft nachts per launchd (de.timetracker.backup-abholung). Muss mit der bash 3.2 von
# macOS laufen: kein mapfile, keine assoziativen Arrays, kein ${x,,}.
# Eigene Namen, Ordner und Schlüssel — unabhängig von der DPolG-Abholung (~/.dpolg-backup).
set -euo pipefail

DIR="${TT_MAC_DIR:-$HOME/.timetracker-backup}"
LOG="$DIR/abholung.log"
SERVER="${TT_MAC_SERVER:-ttbackup@129.159.8.19}"
ZIEL=$(cat "$DIR/ziel")
LOKAL="${TT_MAC_LOKAL:-$HOME/TimeTracker-Backups}"
TMP="$DIR/tmp"
MUSTER='^timetracker_[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}\.tar\.gpg$'

KEEP_ONEDRIVE_TAGE=30      # die letzten 30 Sicherungen ...
KEEP_ONEDRIVE_MONATE=24    # ... plus die erste jedes Monats für 2 Jahre
KEEP_LOKAL_TAGE=14

exec >>"$LOG" 2>&1
echo "=== $(date '+%F %T') Abholung startet"

fehler() {
    local rc=$?
    if [ "$rc" -ne 0 ]; then
        echo "FEHLER (Exit $rc) – siehe Zeilen oben"
        osascript -e 'display notification "Abholung fehlgeschlagen, siehe ~/.timetracker-backup/abholung.log" with title "TimeTracker Sicherung"' >/dev/null 2>&1 || true
    fi
    rm -rf "$TMP"
}
trap fehler EXIT

server() {
    ssh -n -i "$DIR/id_ed25519" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=30 \
        -o ServerAliveInterval=15 -o StrictHostKeyChecking=yes \
        -o UserKnownHostsFile="$DIR/known_hosts" "$SERVER" "$@"
}

sha() { shasum -a 256 "$1" | cut -d' ' -f1; }

# Behält in $1 die neuesten $2 Sicherungen plus die erste der neuesten $3 Monate.
# Monatsteil ab Zeichen 13 (awk zählt ab 1), weil "timetracker_" 12 Zeichen hat.
aufraeumen() {
    local dir=$1 tage=$2 monate=$3
    ls -1 "$dir" | grep -E "$MUSTER" | sort -r > "$TMP/alle" || true
    head -n "$tage" "$TMP/alle" > "$TMP/behalten"
    sort "$TMP/alle" | awk '{ m = substr($0, 13, 7); if (!(m in s)) { s[m] = 1; print } }' \
        | sort -r | head -n "$monate" >> "$TMP/behalten"
    [ -s "$TMP/behalten" ] || return 0
    grep -vxF -f "$TMP/behalten" "$TMP/alle" | while read -r f; do
        rm -f -- "$dir/$f"
        echo "gelöscht: $dir/$f"
    done || true
}

mkdir -p "$ZIEL" "$LOKAL" "$TMP"

server list > "$TMP/liste"
[ -s "$TMP/liste" ] || { echo "Server meldet keine Sicherungen"; exit 1; }

neueste=""
while read -r hash name; do
    name=${name#\*}
    echo "$name" | grep -Eq "$MUSTER" || { echo "Unerwarteter Eintrag: $name"; exit 1; }
    neueste=$name
    if [ -f "$ZIEL/$name" ]; then
        continue
    fi
    echo "hole $name"
    server get "$name" > "$TMP/$name"
    if [ "$(sha "$TMP/$name")" != "$hash" ]; then
        echo "Prüfsumme stimmt nicht: $name"
        exit 1
    fi
    cp "$TMP/$name" "$LOKAL/$name"
    cp "$TMP/$name" "$ZIEL/.$name.teil"
    mv "$ZIEL/.$name.teil" "$ZIEL/$name"
    rm -f "$TMP/$name"
done < "$TMP/liste"

# Nur bestätigen, was nachweislich unverändert in OneDrive liegt
erwartet=$(awk -v n="$neueste" '{ sub(/^\*/, "", $2); if ($2 == n) print $1 }' "$TMP/liste")
if [ "$(sha "$ZIEL/$neueste")" != "$erwartet" ]; then
    echo "Datei in OneDrive weicht ab: $neueste"
    exit 1
fi
server ack "$neueste"
echo "bestätigt: $neueste"

aufraeumen "$ZIEL" "$KEEP_ONEDRIVE_TAGE" "$KEEP_ONEDRIVE_MONATE"
aufraeumen "$LOKAL" "$KEEP_LOKAL_TAGE" 0
echo "=== $(date '+%F %T') fertig"
