#!/usr/bin/env bash
# Makes a dated backup of the CampusOps database.
# Usage:  DATABASE_URL="postgres://user:pass@host/dbname" ./scripts/backup.sh [output-folder]
# Needs the PostgreSQL client tools (pg_dump). Restore with:  psql "$DATABASE_URL" < backup-file.sql
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to your database connection string first}"
OUT="${1:-./backups}"
mkdir -p "$OUT"
FILE="$OUT/campusops-$(date +%Y-%m-%d-%H%M).sql"
pg_dump --no-owner --no-privileges "$DATABASE_URL" > "$FILE"
echo "Backup written to $FILE ($(du -h "$FILE" | cut -f1))"
# Keep the 30 newest backups
ls -1t "$OUT"/campusops-*.sql 2>/dev/null | tail -n +31 | xargs -r rm --
