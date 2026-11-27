#!/usr/bin/env bash
# Nightly backup of the Tamarind database and uploaded ID photos.
#
# Run as the tamarind user from the server folder:  bash scripts/backup.sh
# Settings (optional) in server/.env:
#   BACKUP_DIR=/var/backups/tamarind     where backups are kept on this server
#   BACKUP_KEEP_DAYS=14                  older backups here are deleted
#   BACKUP_REMOTE=tamarind-crypt:        rclone remote to also copy each backup to (off this server)
#
# Restore (stop the app first: sudo systemctl stop tamarind):
#   pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" tamarind-db-YYYY-MM-DD_HHMM.dump
#   tar -xzf tamarind-uploads-YYYY-MM-DD_HHMM.tar.gz -C "$UPLOAD_DIR"
set -euo pipefail
cd "$(dirname "$0")/.."

env_value() { grep -E "^$1=" .env 2>/dev/null | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true; }

DATABASE_URL="$(env_value DATABASE_URL)"
UPLOAD_DIR="$(env_value UPLOAD_DIR)"; UPLOAD_DIR="${UPLOAD_DIR:-$PWD/uploads}"
BACKUP_DIR="$(env_value BACKUP_DIR)"; BACKUP_DIR="${BACKUP_DIR:-/var/backups/tamarind}"
KEEP="$(env_value BACKUP_KEEP_DAYS)"; KEEP="${KEEP:-14}"
REMOTE="$(env_value BACKUP_REMOTE)"

[ -n "$DATABASE_URL" ] || { echo "DATABASE_URL is not set in .env" >&2; exit 1; }
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
umask 077
stamp="$(TZ=America/Grenada date +%Y-%m-%d_%H%M)"
db="$BACKUP_DIR/tamarind-db-$stamp.dump"
files="$BACKUP_DIR/tamarind-uploads-$stamp.tar.gz"

trap 'rm -f "$db.part" "$files.part"' EXIT
pg_dump --format=custom --no-owner --file="$db.part" "$DATABASE_URL"
mv "$db.part" "$db"
if [ -d "$UPLOAD_DIR" ]; then
  tar -czf "$files.part" -C "$UPLOAD_DIR" .
  mv "$files.part" "$files"
fi
echo "Saved $(du -h "$db" | cut -f1) database backup: $db"
[ -f "$files" ] && echo "Saved $(du -h "$files" | cut -f1) photos backup: $files"

# Keep the last $KEEP days here.
find "$BACKUP_DIR" -maxdepth 1 -name 'tamarind-*' -type f -mtime +"$KEEP" -delete

# Copy off this server, so a dead server doesn't take the backups with it.
if [ -n "$REMOTE" ]; then
  if command -v rclone >/dev/null; then
    rclone copy "$db" "$REMOTE" && { [ ! -f "$files" ] || rclone copy "$files" "$REMOTE"; }
    rclone delete --min-age "$((KEEP * 2))d" "$REMOTE" || true
    echo "Copied to $REMOTE"
  else
    echo "BACKUP_REMOTE is set but rclone is not installed" >&2
    exit 1
  fi
fi
