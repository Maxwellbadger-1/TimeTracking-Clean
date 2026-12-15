#!/bin/bash
# Richtet auf dem Mac mini die nächtliche Abholung der TimeTracker-Sicherungen ein.
# Idempotent. Unabhängig von der DPolG-Abholung (eigenes Label, eigener Ordner, eigener
# Schlüssel, eigener Server-Benutzer).
#
# Aufruf im Terminal (optional mit dem OneDrive-Ordner als Argument):
#   bash install.sh
#   bash install.sh "$HOME/Library/CloudStorage/OneDrive-Persönlich"
set -euo pipefail

QUELLE=$(cd "$(dirname "$0")" && pwd)
DIR="$HOME/.timetracker-backup"
LABEL=de.timetracker.backup-abholung
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SERVER=ttbackup@129.159.8.19
# Öffentlicher Host-Schlüssel des TimeTracker-Servers
# (SHA256:Xao2FrtSNkcTGMMCc2JYBxiRyf6fY/LyU854NYiAmwU, gelesen am 15.12.2026)
HOSTKEY='129.159.8.19 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINmYEeJORXPzg4tlpb7P9b0dmA9lM1Iaq9dPw8wUU5dW'

# 1. OneDrive-Ordner finden
LISTE="$(mktemp -t timetracker-onedrive)"
if [ $# -ge 1 ]; then
    ONEDRIVE=$1
else
    ls -d "$HOME"/Library/CloudStorage/OneDrive* 2>/dev/null > "$LISTE" || true
    anzahl=$(grep -c . "$LISTE" || true)
    if [ "$anzahl" -eq 1 ]; then
        ONEDRIVE=$(cat "$LISTE")
    elif [ "$anzahl" -gt 1 ] && grep -iqE 'personal|pers' "$LISTE"; then
        ONEDRIVE=$(grep -iE 'personal|pers' "$LISTE" | head -1)
    else
        echo "OneDrive-Ordner nicht eindeutig gefunden. Gefunden:"
        cat "$LISTE"
        echo "Bitte OneDrive installieren/anmelden oder den Ordner als Argument angeben."
        rm -f "$LISTE"
        exit 1
    fi
fi
rm -f "$LISTE"
[ -d "$ONEDRIVE" ] || { echo "Ordner gibt es nicht: $ONEDRIVE"; exit 1; }
ZIEL="$ONEDRIVE/TimeTracker-Backups"
echo "OneDrive-Ziel: $ZIEL"

# 2. Dateien einrichten
mkdir -p "$DIR" "$HOME/TimeTracker-Backups" "$HOME/Library/LaunchAgents"
chmod 700 "$DIR"
mkdir -p "$ZIEL"
install -m 700 "$QUELLE/abholung.sh" "$DIR/abholung.sh"
printf '%s\n' "$ZIEL" > "$DIR/ziel"
printf '%s\n' "$HOSTKEY" > "$DIR/known_hosts"
if [ ! -f "$DIR/id_ed25519" ]; then
    ssh-keygen -q -t ed25519 -N "" -C "timetracker-backup-macmini" -f "$DIR/id_ed25519"
    echo "Neuer Abhol-Schlüssel erzeugt."
fi
# Öffentlichen Teil (nie den privaten) neben das Skript legen. Liegt das Skript im
# iCloud-Ordner "TimeTracker-Backup-Mac", kommt er so auf dem Windows-PC an und wird dort
# auf dem Server freigeschaltet — wie bei der DPolG-Abholung.
cp "$DIR/id_ed25519.pub" "$QUELLE/mac-schluessel.pub" 2>/dev/null || true

# 3. Nachtlauf um 05:45 (15 Min. nach der DPolG-Abholung) und nach jedem Start/Anmelden
cat > "$PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>$LABEL</string>
    <key>ProgramArguments</key>
    <array><string>/bin/bash</string><string>$DIR/abholung.sh</string></array>
    <key>StartCalendarInterval</key>
    <dict><key>Hour</key><integer>5</integer><key>Minute</key><integer>45</integer></dict>
    <key>RunAtLoad</key><true/>
    <key>StandardOutPath</key><string>$DIR/launchd.log</string>
    <key>StandardErrorPath</key><string>$DIR/launchd.log</string>
</dict>
</plist>
PLIST_EOF
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Nachtlauf eingerichtet (05:45)."

# 4. Verbindung testen
if ssh -n -i "$DIR/id_ed25519" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=20 \
       -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$DIR/known_hosts" \
       "$SERVER" list >/dev/null 2>&1; then
    echo "Server erreichbar, starte ersten Lauf ..."
    launchctl kickstart -k "gui/$(id -u)/$LABEL"
    sleep 60
    tail -n 15 "$DIR/abholung.log"
else
    echo
    echo "Der Schlüssel ist auf dem Server noch nicht freigeschaltet."
    echo "Diese EINE Zeile an Claude bzw. auf dem Server eintragen lassen:"
    echo
    echo "  restrict,command=\"/usr/local/sbin/timetracker-backup-serve\" $(cat "$DIR/id_ed25519.pub")"
    echo
    echo "Sobald sie eingetragen ist, läuft alles automatisch. Sofort-Test:"
    echo "  launchctl kickstart -k gui/\$(id -u)/$LABEL; sleep 60; tail ~/.timetracker-backup/abholung.log"
fi
