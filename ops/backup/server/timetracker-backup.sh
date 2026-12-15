#!/bin/bash
# Nächtliche Prüfung und Verschlüsselung der TimeTracker-Sicherung.
#
# WICHTIG — anders als die DPolG-Vorlage (pg_dump) erzeugt dieses Skript KEINE Sicherung
# und öffnet NIE die Live-Datenbank /home/ubuntu/databases/production.db. Ein fremder
# Prozess auf dieser Datei hat zweimal die WAL des Servers abgehängt
# (.claude/CLAUDE.md, "Produktionsdatenbank"). Die Sicherung schreibt der Serverprozess
# selbst um 02:00 (server/src/services/backupService.ts) samt Begleitdatei (.manifest) mit
# Prüfsumme, Migrationsstand und Zeilenzahl jeder Tabelle — gezählt über seine eigene
# Verbindung im selben Augenblick wie die Kopie.
#
# Ablauf: neueste Sicherung mit Begleitdatei wählen -> in Arbeitsordner kopieren ->
# Prüfsumme gegen Begleitdatei -> Test-Wiederherstellung (VACUUM INTO in eine
# Wegwerf-Datei) mit integrity_check, foreign_key_check, exaktem Zeilen- und
# Migrationsvergleich -> verschlüsselte Kopie (AES-256, gpg) mit Entschlüsselungsprobe ->
# Ablage lokal und zur Abholung (Mac mini -> iCloud Drive) -> Aufräumen -> Statusdatei.
# Jeder Fehler bricht ab und löst einen Push-Alarm aus.
#
# Installiert als /usr/local/sbin/timetracker-backup, gestartet von timetracker-backup.timer.
# Die TT_*-Variablen dienen nur Tests in einem Sandbox-Ordner; die Units setzen keine.
set -Eeuo pipefail
umask 077
export LC_ALL=C

QUELLE=${TT_QUELLE:-/home/ubuntu/TimeTracking-Clean/backups}
BASE=${TT_BASE:-/var/backups/timetracker}
PASSFILE=${TT_PASSFILE:-/etc/timetracker-backup/passphrase}
CONF=${TT_CONF:-/etc/timetracker-backup/backup.conf}
ABHOLGRUPPE=${TT_ABHOLGRUPPE:-ttbackup}
MAX_ALTER_STD=${TT_MAX_ALTER_STD:-26}
LOKAL=$BASE/lokal
EXTERN=$BASE/extern
STATUS=$BASE/status
# Hier liegt die Live-Datenbank. Nichts in diesem Skript darf dort lesen.
SPERRBEREICH=/home/ubuntu/databases

# Aufbewahrung
KEEP_DAILY=14      # lokal auf dem Server: die letzten 14 Sicherungen ...
KEEP_MONTHLY=12    # ... plus die erste Sicherung jedes Monats für 12 Monate
KEEP_EXTERN=7      # verschlüsselte Abholkopien (der Mac hält das Langzeitarchiv)

# shellcheck source=/dev/null
source "$CONF"     # setzt NTFY_URL
: "${NTFY_URL:?NTFY_URL fehlt in $CONF}"

SCHRITT="Start"
STAMP=$(date -u +%Y-%m-%d_%H%M)
NAME="timetracker_${STAMP}"
WORK=""

log() { echo "[$SCHRITT] $*"; }

notify() { # Titel Priorität Tags Text
    curl -fsS -m 20 -H "Title: $1" -H "Priority: $2" -H "Tags: $3" -d "$4" "$NTFY_URL" >/dev/null \
        || echo "ntfy-Benachrichtigung fehlgeschlagen" >&2
}

on_exit() {
    local rc=$?
    [ -n "$WORK" ] && rm -rf "$WORK"
    if [ "$rc" -ne 0 ]; then
        echo "FEHLER im Schritt: $SCHRITT (Exit $rc)" >&2
        # Darf den Alarm darunter nie verhindern, auch wenn der Status-Ordner fehlt
        printf '%s\t%s\n' "$(date -u +%FT%TZ)" "$SCHRITT" > "$STATUS/letzter_fehler" 2>/dev/null || true
        notify "TimeTracker Sicherung FEHLGESCHLAGEN" urgent rotating_light \
            "Schritt: $SCHRITT (Exit $rc). Details auf dem Server: journalctl -u timetracker-backup -n 100"
    fi
}
trap on_exit EXIT

# Bricht ab, wenn ein Pfad (nach Auflösung von Links) im Bereich der Live-Datenbank liegt.
nicht_live() {
    local echt
    echt=$(realpath -m -- "$1")
    case "$echt/" in
        "$SPERRBEREICH"/*)
            log "Abbruch: $1 liegt im Bereich der Live-Datenbank ($echt)"
            exit 1
            ;;
    esac
}

manifest_wert() { sed -n "s/^$2=//p" "$1" | head -1; }

# "tabelle <name> <anzahl>" je Tabelle der Datei $1, sortiert
zeilen() {
    local db=$1 t q
    sqlite3 -batch "$db" "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;" \
        | while IFS= read -r t; do
            q=${t//\"/\"\"}
            printf 'tabelle %s %s\n' "$t" "$(sqlite3 -batch "$db" "SELECT COUNT(*) FROM \"$q\";")"
        done | sort
}

letzte_migration() {
    local db=$1
    if [ "$(sqlite3 -batch "$db" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='migrations';")" = 1 ]; then
        local m
        m=$(sqlite3 -batch "$db" "SELECT name FROM migrations ORDER BY id DESC LIMIT 1;")
        echo "${m:-keine}"
    else
        echo keine
    fi
}

# Behält die neuesten $3 Dateien mit Endung $2 in $1 plus die jeweils erste Datei
# der neuesten $4 Monate; löscht den Rest samt gleichnamiger Begleitdateien.
# (Übernommen aus DPolG; Monatsteil ab Stelle 12, weil "timetracker_" 12 Zeichen hat.)
aufraeumen() {
    local dir=$1 endung=$2 tage=$3 monate=$4
    local -a alle
    local -A behalten=() erster=()
    local f m i=0
    mapfile -t alle < <(find "$dir" -maxdepth 1 -name "timetracker_*$endung" -printf '%f\n' | sort -r)
    for f in "${alle[@]}"; do
        (( i < tage )) && behalten[$f]=1
        i=$((i + 1))
    done
    for f in "${alle[@]}"; do            # absteigend: der letzte Treffer je Monat ist der älteste
        m=${f:12:7}
        erster[$m]=$f
    done
    if (( monate > 0 )); then
        while read -r m; do
            [ -n "$m" ] && behalten[${erster[$m]}]=1
        done < <(printf '%s\n' "${!erster[@]}" | sort -r | head -n "$monate")
    fi
    for f in "${alle[@]}"; do
        if [ -z "${behalten[$f]:-}" ]; then
            rm -f -- "$dir/${f%"$endung"}".*
            log "gelöscht: ${f%"$endung"}"
        fi
    done
}

SCHRITT="Vorbereitung"
nicht_live "$QUELLE"
nicht_live "$BASE"
command -v sqlite3 >/dev/null || { log "sqlite3 fehlt (apt-get install sqlite3)"; exit 1; }
# Basis nur durchquerbar (711), damit ttbackup an extern/ kommt, aber nichts auflisten kann
install -d -m 711 "$BASE"
install -d -m 700 "$LOKAL" "$STATUS"
install -d -m 750 -g "$ABHOLGRUPPE" "$EXTERN"
[ -r "$PASSFILE" ] || { log "Passphrase-Datei fehlt"; exit 1; }

SCHRITT="Quelle wählen"
# Die Begleitdatei entsteht per rename NACH der Kopie — die neueste Begleitdatei zeigt also
# immer auf eine vollständig geschriebene Sicherung.
MANIFEST_QUELLE=$(find "$QUELLE" -maxdepth 1 -type f -name 'database-backup-*.manifest' -printf '%T@\t%p\n' \
    | sort -rn | head -1 | cut -f2-)
[ -n "$MANIFEST_QUELLE" ] || { log "Keine Sicherung mit Begleitdatei in $QUELLE"; exit 1; }
DB_QUELLE="${MANIFEST_QUELLE%.manifest}.db"
nicht_live "$DB_QUELLE"
[ -f "$DB_QUELLE" ] || { log "Begleitdatei ohne Sicherung: $MANIFEST_QUELLE"; exit 1; }
[ "$(manifest_wert "$MANIFEST_QUELLE" format)" = 1 ] || { log "Unbekanntes Begleitdatei-Format"; exit 1; }
[ "$(manifest_wert "$MANIFEST_QUELLE" datei)" = "$(basename "$DB_QUELLE")" ] \
    || { log "Begleitdatei gehört nicht zu $(basename "$DB_QUELLE")"; exit 1; }
ERSTELLT=$(manifest_wert "$MANIFEST_QUELLE" erstellt_unix)
ALTER_STD=$(( ( $(date +%s) - ERSTELLT ) / 3600 ))
if (( ALTER_STD >= MAX_ALTER_STD )); then
    log "Neueste Sicherung ist $ALTER_STD Stunden alt ($(basename "$DB_QUELLE")) — die Sicherung des Servers um 02:00 ist ausgefallen"
    exit 1
fi
QUELL_SHA=$(manifest_wert "$MANIFEST_QUELLE" sha256)
# Wiedererkennung am Dateinamen, NICHT an der Prüfsumme: Ändert sich zwischen zwei Nächten
# nichts, können zwei Sicherungen bitgleich sein — sie wären sonst als "keine neue
# Sicherung" fehlgedeutet worden (im Sandbox-Test am 15.12.2026 aufgefallen).
# Der Server vergibt jeden Namen nur einmal (uniqueBackupPath).
if [ -f "$STATUS/letzte_quelle" ] && [ "$(cut -f1 "$STATUS/letzte_quelle")" = "$(basename "$DB_QUELLE")" ]; then
    log "Keine neue Sicherung seit dem letzten Lauf ($(basename "$DB_QUELLE")) — die Sicherung des Servers um 02:00 ist ausgefallen"
    exit 1
fi
QUELL_BYTES=$(stat -c %s "$DB_QUELLE")
FREI_BYTES=$(( $(df --output=avail -B1 "$BASE" | tail -1) ))
if (( FREI_BYTES < QUELL_BYTES * 6 )); then
    log "Zu wenig Platz: frei $FREI_BYTES Bytes, Sicherung $QUELL_BYTES Bytes"
    exit 1
fi
log "gewählt: $(basename "$DB_QUELLE") ($ALTER_STD h alt, $QUELL_BYTES Bytes)"

SCHRITT="Kopieren"
WORK=$(mktemp -d "$BASE/arbeit.XXXXXX")
install -d -m 700 "$WORK/inhalt" "$WORK/probe"
cp -- "$DB_QUELLE" "$WORK/inhalt/$NAME.db"
cp -- "$MANIFEST_QUELLE" "$WORK/inhalt/$NAME.manifest"
# Ab hier wird ausschließlich mit den Kopien im Arbeitsordner gearbeitet.

SCHRITT="Prüfsumme"
KOPIE_SHA=$(sha256sum < "$WORK/inhalt/$NAME.db" | cut -d' ' -f1)
if [ "$KOPIE_SHA" != "$QUELL_SHA" ]; then
    log "Prüfsumme der Sicherung weicht von der Begleitdatei ab (Datei verändert oder beschädigt)"
    exit 1
fi

SCHRITT="Test-Wiederherstellung"
# Die Originalkopie bleibt unangetastet (sie wird verschlüsselt); geprüft wird eine zweite
# Kopie, aus der VACUUM INTO eine frische Datenbank Seite für Seite neu aufbaut.
cp -- "$WORK/inhalt/$NAME.db" "$WORK/probe/arbeit.db"
sqlite3 -batch "$WORK/probe/arbeit.db" "VACUUM INTO '$WORK/probe/wiederhergestellt.db';"
TEST_DB="$WORK/probe/wiederhergestellt.db"
INTEGRITAET=$(sqlite3 -batch "$TEST_DB" "PRAGMA integrity_check;")
[ "$INTEGRITAET" = ok ] || { log "integrity_check: $INTEGRITAET"; exit 1; }
FK=$(sqlite3 -batch "$TEST_DB" "PRAGMA foreign_key_check;")
[ -z "$FK" ] || { log "foreign_key_check meldet Verstöße: $FK"; exit 1; }

SCHRITT="Zeilenvergleich"
grep '^tabelle ' "$WORK/inhalt/$NAME.manifest" | sort > "$WORK/zeilen_erwartet"
zeilen "$TEST_DB" > "$WORK/zeilen_test"
if ! diff "$WORK/zeilen_erwartet" "$WORK/zeilen_test" >&2; then
    log "Wiederhergestellte Zeilenzahlen weichen von der Begleitdatei ab (siehe diff oben)"
    exit 1
fi
MIGRATION_ERWARTET=$(manifest_wert "$WORK/inhalt/$NAME.manifest" letzte_migration)
MIGRATION_TEST=$(letzte_migration "$TEST_DB")
if [ "$MIGRATION_TEST" != "$MIGRATION_ERWARTET" ]; then
    log "Migrationsstand weicht ab: Begleitdatei $MIGRATION_ERWARTET, Wiederherstellung $MIGRATION_TEST"
    exit 1
fi
TABELLEN=$(wc -l < "$WORK/zeilen_test")
ZEILEN_GESAMT=$(awk '{s += $3} END {print s + 0}' "$WORK/zeilen_test")
(( TABELLEN > 0 )) || { log "Wiederherstellung enthält keine Tabellen"; exit 1; }
log "Test-Wiederherstellung ok: $TABELLEN Tabellen, $ZEILEN_GESAMT Zeilen, Migration $MIGRATION_TEST, exakt"

SCHRITT="Verschlüsseln"
tar -C "$WORK/inhalt" -cf "$WORK/$NAME.tar" "$NAME.db" "$NAME.manifest"
export GNUPGHOME="$WORK/gnupg"
install -d -m 700 "$GNUPGHOME"
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSFILE" \
    --symmetric --cipher-algo AES256 --compress-algo none \
    -o "$WORK/$NAME.tar.gpg" "$WORK/$NAME.tar"
KLAR_SHA=$(sha256sum < "$WORK/$NAME.tar" | cut -d' ' -f1)
PROBE_SHA=$(gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSFILE" \
    --decrypt "$WORK/$NAME.tar.gpg" | sha256sum | cut -d' ' -f1)
if [ "$KLAR_SHA" != "$PROBE_SHA" ]; then
    log "Entschlüsselungsprobe stimmt nicht mit dem Original überein"
    exit 1
fi

SCHRITT="Ablegen"
install -m 600 "$WORK/inhalt/$NAME.db" "$WORK/inhalt/$NAME.manifest" "$LOKAL/"
(cd "$WORK" && sha256sum "$NAME.tar.gpg") > "$WORK/$NAME.tar.gpg.sha256"
install -m 640 -g "$ABHOLGRUPPE" "$WORK/$NAME.tar.gpg" "$WORK/$NAME.tar.gpg.sha256" "$EXTERN/"

SCHRITT="Aufräumen"
aufraeumen "$LOKAL" .db "$KEEP_DAILY" "$KEEP_MONTHLY"
aufraeumen "$EXTERN" .tar.gpg "$KEEP_EXTERN" 0

SCHRITT="Status"
GROESSE=$(stat -c %s "$EXTERN/$NAME.tar.gpg")
{
    printf 'zeit=%s\n' "$(date -u +%FT%TZ)"
    printf 'name=%s\n' "$NAME"
    printf 'quelle=%s\n' "$(basename "$DB_QUELLE")"
    printf 'groesse_bytes=%s\n' "$GROESSE"
    printf 'tabellen=%s\n' "$TABELLEN"
    printf 'zeilen=%s\n' "$ZEILEN_GESAMT"
    printf 'migration=%s\n' "$MIGRATION_TEST"
} > "$STATUS/letzte_sicherung"
printf '%s\t%s\n' "$(basename "$DB_QUELLE")" "$QUELL_SHA" > "$STATUS/letzte_quelle"
rm -f "$STATUS/letzter_fehler"
log "fertig: $NAME ($GROESSE Bytes verschlüsselt, Quelle $(basename "$DB_QUELLE"))"
