#!/usr/bin/env bash
# First installation: writes deploy/.env with random secrets. Never overwrites an existing one.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
[[ -e .env ]] && { echo "deploy/.env already exists; nothing changed." >&2; exit 1; }
name="${1:?usage: ./setup.sh <server name or LAN address, e.g. geomanager.oures.lan or 192.168.1.20>}"
rnd() { head -c "$1" /dev/urandom | base64 -w0 | tr '+/' '-_' | tr -d '='; }
umask 077
cat > .env <<ENV
SERVER_NAME=$name
DB_OWNER_PASSWORD=$(rnd 30)
DB_APP_PASSWORD=$(rnd 30)
JWT_KEY=$(head -c 48 /dev/urandom | base64 -w0)
ENV
mkdir -p backups
echo "deploy/.env written. Keep a copy in a safe place outside this server."
