#!/bin/sh
set -eu
FRONTEND_DIR="/usr/share/frontend"
BACKUP_DIR="/usr/data/nebula_stock_frontend_backup"
LOCK="$FRONTEND_DIR/.nebula-switch"
mkdir "$LOCK" || { echo "Switch pending. Inspect .nebula-switch before retrying." >&2; exit 1; }
pending=""
release() {
  status=$?
  trap - EXIT INT TERM
  for item in $pending; do
    if [ -e "$LOCK/old/$item" ] || [ -L "$LOCK/old/$item" ]; then
      if [ -e "$FRONTEND_DIR/$item" ] || [ -L "$FRONTEND_DIR/$item" ]; then
        mv "$FRONTEND_DIR/$item" "$LOCK/new/$item" || exit 1
      fi
      mv "$LOCK/old/$item" "$FRONTEND_DIR/$item" || exit 1
    elif [ -f "$LOCK/absent-$item" ] && [ -e "$FRONTEND_DIR/$item" ]; then
      mv "$FRONTEND_DIR/$item" "$LOCK/new/$item" || exit 1
    fi
  done
  rm -rf "$LOCK"
  exit "$status"
}
trap release EXIT
trap 'exit 1' INT TERM
mkdir "$LOCK/new" "$LOCK/old"
verify_stock() {
  [ -s "$1/index.html" ] && [ -d "$1/static" ] && [ -s "$1/MD5SUMS.txt" ] || return 1
  # Legacy printer backups record the original absolute paths.
  sed 's|  /usr/share/frontend/|  ./|' "$1/MD5SUMS.txt" > "$LOCK/checks" || return 1
  grep -Eq '[ *](\./)?index\.html$' "$LOCK/checks" || return 1
  grep -Eq '[ *](\./)?static/' "$LOCK/checks" || return 1
  (cd "$1" && md5sum -c -) < "$LOCK/checks"
}
src="$BACKUP_DIR"
verify_stock "$src" || { echo "Incomplete stock backup" >&2; exit 1; }
items="static favicon.ico mylogo.png assets css js vendor workers index.html"

# Copy and check before switching. Keep downloads and unrelated paths untouched.
for item in $items; do
  if [ -e "$src/$item" ]; then
    cp -a "$src/$item" "$LOCK/new/"
  fi
done
find "$LOCK/new" -type d -exec chmod 755 {} \;
find "$LOCK/new" -type f -exec chmod 644 {} \;
for item in $items; do
  pending="$item $pending"
  if [ -e "$FRONTEND_DIR/$item" ] || [ -L "$FRONTEND_DIR/$item" ]; then
    mv "$FRONTEND_DIR/$item" "$LOCK/old/$item"
  else
    touch "$LOCK/absent-$item"
  fi
  if [ -e "$LOCK/new/$item" ]; then
    mv "$LOCK/new/$item" "$FRONTEND_DIR/$item"
  fi
done
pending=""
echo "Frontend switch complete"
