#!/usr/bin/env bash
# Safe online SQLite backup to a timestamped file; keeps the newest 48.
# Cron every 30 minutes on event day:  */30 * * * * /opt/scoreboard/deploy/backup.sh
set -euo pipefail
DB=${DB_FILE:-/var/lib/scoreboard/scoreboard.db}
DIR=${BACKUP_DIR:-/var/lib/scoreboard/backups}
mkdir -p "$DIR"
STAMP=$(date -u +%Y%m%d-%H%M%S)
sqlite3 "$DB" ".backup '$DIR/scoreboard-$STAMP.db'"
tar -czf "$DIR/uploads-$STAMP.tgz" -C "$(dirname "$DB")" uploads 2>/dev/null || true
ls -1t "$DIR"/scoreboard-*.db | tail -n +49 | xargs -r rm --
ls -1t "$DIR"/uploads-*.tgz | tail -n +49 | xargs -r rm --
echo "backup ok: $DIR/scoreboard-$STAMP.db"
