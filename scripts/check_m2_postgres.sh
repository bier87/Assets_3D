#!/bin/bash
# Run only against an isolated PostgreSQL 17 container restored from M1.
set -euo pipefail
cd "$(dirname "$0")/.."
dump=${1:-backups/m1.bak/run.9DdSiP/db.dump}
test -s "$dump" || { echo "Supply a path to the M1 db.dump"; exit 1; }
docker info >/dev/null
tmp=$(mktemp -d)
pg=''
app=''
cleanup() {
    if [ -n "$app" ]; then docker rm -fv "$app" >/dev/null || true; fi
    if [ -n "$pg" ]; then docker rm -fv "$pg" >/dev/null || true; fi
    rm -f "$tmp/image" "$tmp/before" "$tmp/after"
    rmdir "$tmp" || true
}
trap cleanup EXIT
docker build --iidfile "$tmp/image" backend
pw=$(openssl rand -hex 24)
floor_enabled=false
network=(--network none)
if [ "${M3_TEST:-0}" = 1 ]; then
    floor_enabled=true
    network=(-p 127.0.0.1::8080)
fi
pg=$(docker run -d "${network[@]}" -e POSTGRES_PASSWORD="$pw" postgres:17-alpine)
for i in {1..60}; do
    if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
    sleep 1
done
docker exec -i "$pg" pg_restore --exit-on-error --no-owner --no-privileges -U postgres -d postgres < "$dump"
sql() { docker exec -i "$pg" psql -XqAt -v ON_ERROR_STOP=1 -U postgres "$@"; }
snapshot() {
    sql <<'SQL'
SELECT md5(to_jsonb(a)::text) FROM asset a ORDER BY asset_id;
SELECT md5(to_jsonb(r)::text) FROM room r ORDER BY room_id;
SELECT md5(to_jsonb(b)::text) FROM building b ORDER BY building_id;
SELECT md5((to_jsonb(f)-'plan_width'-'plan_depth')::text) FROM building_floor f ORDER BY building_floor_id;
SQL
}
snapshot > "$tmp/before"
# Count actual DROP events to distinguish a rollback test from a single update.
sql <<'SQL'
CREATE SCHEMA m2check;
CREATE TABLE m2check.drops(name text);
CREATE FUNCTION m2check.track() RETURNS event_trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO m2check.drops SELECT object_name FROM pg_event_trigger_dropped_objects()
    WHERE object_type='table' AND schema_name='public';
END $$;
CREATE EVENT TRIGGER track_m2 ON sql_drop EXECUTE FUNCTION m2check.track();
SQL
app=$(docker run -d --network "container:$pg" -e SPRING_DATASOURCE_URL=jdbc:postgresql://127.0.0.1:5432/postgres \
    -e SPRING_DATASOURCE_USERNAME=postgres -e SPRING_DATASOURCE_PASSWORD="$pw" \
    -e FLOOR_LAYOUT_ENABLED="$floor_enabled" -e SPRING_LIQUIBASE_TEST_ROLLBACK_ON_UPDATE=true -e MODEL_DIR=/tmp/models "$(cat "$tmp/image")")
for i in {1..120}; do
    if docker logs "$app" 2>&1 | grep 'Started AssetsApplication' >/dev/null; then break; fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$app")" != true ]; then break; fi
    sleep 1
done
docker logs "$app" 2>&1 | grep 'Started AssetsApplication' || { docker logs --tail 60 "$app"; exit 1; }
snapshot > "$tmp/after"
diff -u "$tmp/before" "$tmp/after"
test "$(sql -c "SELECT count(DISTINCT name) FROM m2check.drops WHERE name IN ('floor_space','space_point','asset_placement','asset_movement')")" = 4
test "$(sql -c 'SELECT (SELECT count(*) FROM floor_space)+(SELECT count(*) FROM space_point)+(SELECT count(*) FROM asset_placement)+(SELECT count(*) FROM asset_movement)')" = 0
test "$(sql -c 'SELECT count(*) FROM building_floor WHERE plan_width IS NOT NULL OR plan_depth IS NOT NULL')" = 0
echo 'PASS M2 PostgreSQL update, rollback, reapply and legacy data comparison'

if [ "$floor_enabled" = true ]; then
    port=$(docker port "$pg" 8080/tcp | awk -F: '{print $NF}')
    [[ "$port" =~ ^[0-9]+$ && "$port" != 8086 ]]
    if ! python3 -B scripts/test_m3.py "$port"; then
        docker logs --tail 35 "$app" >&2
        exit 1
    fi
fi
