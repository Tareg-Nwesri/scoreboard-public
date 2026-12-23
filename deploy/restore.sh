#!/usr/bin/env bash
# Restore a backup: deploy/restore.sh /var/lib/scoreboard/backups/scoreboard-YYYYMMDD-HHMMSS.db
# Also works on the laptop fallback (set DB_FILE to the laptop's path).
set -euo pipefail
SRC=${1:?usage: restore.sh <backup.db> [uploads.tgz]}
DB=${DB_FILE:-/var/lib/scoreboard/scoreboard.db}
pm2 stop scoreboard 2>/dev/null || true
cp "$DB" "$DB.before-restore" 2>/dev/null || true
rm -f "$DB-wal" "$DB-shm"
cp "$SRC" "$DB"
if [ -n "${2:-}" ]; then tar -xzf "$2" -C "$(dirname "$DB")"; fi
pm2 start scoreboard 2>/dev/null || echo "Now start the server (npm start)."
echo "restored $SRC -> $DB"
