#!/bin/sh
# Yedeği BOŞ bir veri klasörüne açar. Dolu klasörün üstüne asla yazmaz.
#   restore.sh                          son WAL'a kadar
#   restore.sh '2026-12-28 14:05:00+03' verilen ana kadar
set -eu
if [ -n "$(ls -A "$PGDATA" 2>/dev/null)" ]; then
  echo "Veri klasörü boş değil; geri yükleme durduruldu: $PGDATA" >&2
  exit 1
fi
if [ $# -gt 0 ]; then
  exec pgbackrest restore --type=time --target="$1" --target-action=promote
fi
exec pgbackrest restore
