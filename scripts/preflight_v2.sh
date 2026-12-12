#!/bin/bash
# Read local V1 only. All schema and placement writes run on a disposable copy.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
test -d storage/models
pg=$(docker compose --env-file .env.local -f compose.yaml -f compose.local.yaml ps -q postgres)
[[ -n "$pg" && "$pg" != *$'\n'* ]] || { echo "Expected one running local PostgreSQL container" >&2; exit 1; }
mkdir -p backups
out=$(mktemp -d backups/v2-preflight.XXXXXX)
echo "Backup directory $out"
docker exec "$pg" sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$out/db.dump"
test -s "$out/db.dump"
tar -czf "$out/storage.tar.gz" storage
(
    cd "$out"
    shasum -a 256 db.dump storage.tar.gz > SHA256SUMS
    shasum -a 256 -c SHA256SUMS
    tar -xzf storage.tar.gz
)
diff -qr storage "$out/storage"
echo "Backup files verified. Starting isolated restore and migration."
M7_PREVIEW=0 M6_PREVIEW=1 bash scripts/check_m2_postgres.sh "$out/db.dump"
