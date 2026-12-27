#!/usr/bin/env bash
# Builds the local database from this repo's migrations. Needs a throwaway Postgres on 127.0.0.1:5499
# (socket in /var/tmp/pgd, or set E2E_PG). It DROPS the database called `app` there.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
pg="${E2E_PG:--h /var/tmp/pgd -p 5499 -U postgres}"
run="psql $pg -q -v ON_ERROR_STOP=1"
$run -d postgres -c 'drop database if exists app' -c 'create database app'
$run -d app -f "$here/stub.sql" 2>/dev/null
for f in "$here"/../supabase/migrations/*.sql; do
  # Extensions that only exist on Supabase are stubbed; everything else runs as written.
  sed -E 's/create extension if not exists (pg_cron|pg_net|supabase_vault)[^;]*;//I' "$f" |
    PGOPTIONS='-c client_min_messages=error' $run -d app -1 -f - || echo "did not apply: $(basename "$f")"
done
