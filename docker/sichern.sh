#!/bin/sh
# Sichert die Datenbank einmal am Tag nach /backups. Läuft im Container "backup" (siehe docker-compose.yml).
#   Sofort sichern:  docker compose exec backup sichern
#   Zurückspielen:   docker compose stop app
#                    docker compose exec backup sichern zurueck kalender-2027-01-13_03-00-00.dump
#                    docker compose start app
set -u
umask 077
ordner=${BACKUP_DIR:-/backups}
behalten=${BACKUP_KEEP:-14}

sichern() {
  datei=$ordner/kalender-$(date +%Y-%m-%d_%H-%M-%S).dump
  if pg_dump --format=custom --file="$datei.teil" && mv "$datei.teil" "$datei"; then
    echo "Gesichert: $datei"
    # Aufräumen erst nach einer gelungenen Sicherung, sonst verschwinden die alten ersatzlos
    ls -1r "$ordner"/kalender-*.dump | tail -n +$((behalten + 1)) | while read -r alt; do rm -f "$alt"; done
  else
    rm -f "$datei.teil"
    echo "Sicherung fehlgeschlagen, nächster Versuch in einer Stunde" >&2
    return 1
  fi
}

# Spielt erst alles in eine neue Datenbank ein und tauscht dann. Ist die Datei beschädigt, bleibt alles, wie es ist.
zurueck() {
  datei=$ordner/$(basename "$1")
  if [ ! -f "$datei" ]; then
    echo "Welche Sicherung? Vorhanden sind:" >&2
    ls -1 "$ordner" >&2
    return 1
  fi
  dropdb --if-exists "${PGDATABASE}_neu" 2>/dev/null
  if ! createdb "${PGDATABASE}_neu" || ! pg_restore --exit-on-error --no-owner --dbname="${PGDATABASE}_neu" "$datei"; then
    dropdb --if-exists "${PGDATABASE}_neu"
    echo "Nicht zurückgespielt. Die jetzigen Daten sind unverändert." >&2
    return 1
  fi
  # Die bisherigen Daten bleiben bis zum nächsten Zurückspielen als eigene Datenbank liegen
  dropdb --if-exists "${PGDATABASE}_vorher" 2>/dev/null
  if ! psql --quiet --dbname=postgres --set=ON_ERROR_STOP=1 --single-transaction \
    --command="ALTER DATABASE \"$PGDATABASE\" RENAME TO \"${PGDATABASE}_vorher\"" \
    --command="ALTER DATABASE \"${PGDATABASE}_neu\" RENAME TO \"$PGDATABASE\""; then
    dropdb --if-exists "${PGDATABASE}_neu"
    echo "Nicht zurückgespielt. Bitte zuerst die App anhalten: docker compose stop app" >&2
    return 1
  fi
  echo "Zurückgespielt: $datei. Die Daten davor liegen noch in der Datenbank ${PGDATABASE}_vorher."
}

case ${1:-} in
  taeglich) ;;
  "") sichern; exit ;;
  zurueck) zurueck "${2:-}"; exit ;;
  *) echo "Aufruf: sichern   oder   sichern zurueck <Datei>" >&2; exit 1 ;;
esac

trap 'exit 0' TERM INT
rm -f "$ordner"/kalender-*.teil
while :; do
  # Nur, wenn die letzte fast einen Tag alt ist. So verdrängen häufige Neustarts keine älteren Sicherungen.
  [ -n "$(find "$ordner" -name 'kalender-*.dump' -mmin -1410)" ] || sichern || true
  sleep 3600 &
  wait $!
done
