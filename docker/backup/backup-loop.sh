#!/bin/sh
# Günlük yedek: pazar tam, diğer günler fark. Aradaki değişiklikler WAL arşivindedir (PITR).
set -eu
STAMP=/tmp/last-backup

until pg_isready -q -h /var/run/postgresql; do sleep 2; done
pgbackrest stanza-create
pgbackrest check

run() {
  if pgbackrest backup --type="$1"; then touch "$STAMP"; else echo "YEDEK BAŞARISIZ ($1)" >&2; fi
}
# İlk kurulumda ertesi günü beklemeden bir tam yedek alınır.
pgbackrest info --output=json | grep -q '"backup":\[{' && touch "$STAMP" || run full

while true; do
  now=$(date +%s)
  next=$(date -d "$(date +%Y-%m-%d) ${BACKUP_HOUR:-02}:00:00" +%s)
  [ "$next" -gt "$now" ] || next=$((next + 86400))
  sleep $((next - now))
  if [ "$(date +%u)" = 7 ]; then run full; else run diff; fi
done
