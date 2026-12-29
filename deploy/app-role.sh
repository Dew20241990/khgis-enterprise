#!/usr/bin/env bash
# Creates the account of the API, or updates its password. It only inherits the restricted role oures_api.
set -euo pipefail
psql -X -q -v ON_ERROR_STOP=1 -v pw="$APP_PASSWORD" <<'SQL'
SELECT 'CREATE ROLE oures_app LOGIN IN ROLE oures_api' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oures_app') \gexec
ALTER ROLE oures_app PASSWORD :'pw';
SQL
echo "account oures_app ready"
