#!/bin/sh
set -eu
if [ "$(id -u)" = "0" ]; then
  mkdir -p /uploads /backups
  chown quickslate:quickslate /uploads
  if [ "${BACKUP_WORKER:-0}" = "1" ]; then
    chown quickslate:quickslate /backups /work
    su-exec quickslate chmod u+rwx /work
  fi
  exec su-exec quickslate "$@"
fi
exec "$@"
