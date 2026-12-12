#!/bin/bash
# Run only against an isolated PostgreSQL 17 container restored from M1.
set -euo pipefail
cd "$(dirname "$0")/.."
dump=${1:-backups/m1.bak/run.9DdSiP/db.dump}
test -s "$dump" || { echo "Supply a path to the M1 db.dump"; exit 1; }
docker info >/dev/null
tmp=$(mktemp -d)
pg=''
web=''
net=''
model_volume=''
app=''
cleanup() {
    if [ -n "$web" ]; then docker rm -fv "$web" >/dev/null || true; fi
    if [ -n "$app" ]; then docker rm -fv "$app" >/dev/null || true; fi
    if [ -n "$pg" ]; then docker rm -fv "$pg" >/dev/null || true; fi
    if [ -n "$model_volume" ]; then docker volume rm "$model_volume" >/dev/null || true; fi
    if [ -n "$net" ]; then docker network rm "$net" >/dev/null || true; fi
    rm -f "$tmp/web-image" "$tmp/image" "$tmp/before" "$tmp/after"
    rmdir "$tmp" || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM
if [ "${M7_PREVIEW:-0}" = 1 ]; then
    M6_PREVIEW=1
fi
preview=${M4_PREVIEW:-0}
web_port=5174
if [ "${M5_PREVIEW:-0}" = 1 ]; then
    preview=1
    web_port=5175
fi
if [ "${M6_PREVIEW:-0}" = 1 ]; then
    preview=1
    web_port=5176
    if [ "${M7_PREVIEW:-0}" = 1 ]; then web_port=5177; fi
fi
if [ "$preview" = 1 ]; then
    M3_TEST=1
    docker build --iidfile "$tmp/web-image" frontend
    docker run --rm "$(cat "$tmp/web-image")" sh -ec 'for f in tests/*.mjs; do node "$f"; done'
fi
docker build --iidfile "$tmp/image" backend
pw=$(openssl rand -hex 24)
floor_enabled=false
network=(--network none)
if [ "${M3_TEST:-0}" = 1 ]; then
    floor_enabled=true
    network=(-p 127.0.0.1::8080)
fi
if [ "$preview" = 1 ]; then
    net=$(docker network create "m4-$(openssl rand -hex 8)")
    network+=(--network "$net" --network-alias backend)
fi
if [ "${M7_PREVIEW:-0}" = 1 ]; then
    network+=(--label assets3d.m7=temporary)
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
model_volume=$(docker volume create "assets3d-preview-$(openssl rand -hex 8)")
start_backend() {
app=$(docker run -d -v "$model_volume:/tmp/models" --network "container:$pg" -e SPRING_DATASOURCE_URL=jdbc:postgresql://127.0.0.1:5432/postgres \
    -e SPRING_DATASOURCE_USERNAME=postgres -e SPRING_DATASOURCE_PASSWORD="$pw" \
    -e FLOOR_LAYOUT_ENABLED="$floor_enabled" -e SPRING_LIQUIBASE_TEST_ROLLBACK_ON_UPDATE="$1" -e MODEL_DIR=/tmp/models "$(cat "$tmp/image")")
for i in {1..120}; do
    if docker logs "$app" 2>&1 | grep 'Started AssetsApplication' >/dev/null; then break; fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$app")" != true ]; then break; fi
    sleep 1
done
docker logs "$app" 2>&1 | grep 'Started AssetsApplication' || { docker logs --tail 60 "$app"; exit 1; }
}
start_backend true
snapshot > "$tmp/after"
diff -u "$tmp/before" "$tmp/after"
test "$(sql -c "SELECT count(DISTINCT name) FROM m2check.drops WHERE name IN ('floor_space','space_point','asset_placement','asset_movement')")" = 4
test "$(sql -c 'SELECT (SELECT count(*) FROM floor_space)+(SELECT count(*) FROM space_point)+(SELECT count(*) FROM asset_placement)+(SELECT count(*) FROM asset_movement)')" = 0
test "$(sql -c 'SELECT count(*) FROM building_floor WHERE plan_width IS NOT NULL OR plan_depth IS NOT NULL')" = 0
echo 'PASS M2 PostgreSQL update, rollback, reapply and legacy data comparison'

if [ "$floor_enabled" = true ]; then
    port=$(docker port "$pg" 8080/tcp | awk -F: '{print $NF}')
    [[ "$port" =~ ^[0-9]+$ && "$port" != 8086 ]]
    if [ "${M6_PREVIEW:-0}" = 1 ]; then
        # Test fixtures would pollute the V1 snapshot; run only migration checks here.
        models="$(dirname "$dump")/storage/models"
        mkdir -p backups
        report_dir=$(mktemp -d "backups/m${web_port:3:1}-preview.XXXXXX")
        echo "M6 reports: $report_dir"
        python3 -B scripts/migrate_m6.py --container "$pg" --models "$models" --report "$report_dir/dry.json"
        test "$(sql -c 'SELECT count(*) FROM asset_placement')" = 0
        python3 -B scripts/migrate_m6.py --container "$pg" --models "$models" --apply --report "$report_dir/verified.json"
        snapshot > "$tmp/after"
        diff -u "$tmp/before" "$tmp/after"
        python3 -B scripts/check_m6_api.py "$port" "$report_dir/verified.json"
    elif ! python3 -B scripts/test_m3.py "$port"; then
        docker logs --tail 35 "$app" >&2
        exit 1
    fi
fi

if [ "$preview" = 1 ]; then
    # The Vite proxy reaches port 8080 on the temporary DB container's shared network stack.
    models="$(dirname "$dump")/storage/models"
    if [ -d "$models" ]; then
        docker exec "$app" mkdir -p /tmp/models
        docker cp "$models/." "$app:/tmp/models/"
        # docker cp preserves 0600 permissions and defaults to root ownership.
        # Change only the disposable copy. Backend runs as UID 10001.
        docker exec --user 0 "$app" chown -R 10001:10001 /tmp/models
        docker exec "$app" sh -ec 'for file in /tmp/models/*.glb; do [ ! -e "$file" ] || test -r "$file"; done'
    fi
    python3 -B scripts/test_m7.py models "$pg" "$port" "$models"
    if [ "${M7_PREVIEW:-0}" = 1 ]; then
        python3 -B scripts/test_m3.py "$port"
        python3 -B scripts/test_m7.py measure "$pg" "$port" "$report_dir"
        docker rm -f "$app" >/dev/null
        app=''
        docker restart "$pg" >/dev/null
        for i in {1..60}; do
            if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
            sleep 1
        done
        start_backend false
        port=$(docker port "$pg" 8080/tcp | awk -F: '{print $NF}')
        python3 -B scripts/check_m6_api.py "$port" "$report_dir/verified.json"
        python3 -B scripts/test_m7.py verify "$pg" "$port" "$report_dir"
        python3 -B scripts/test_m7.py models "$pg" "$port" "$models"
        docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' "$app" "$pg" | tee "$report_dir/memory.txt"
        echo "PASS M7 integration"
    fi
    web=$(docker run -d --network "$net" -p "127.0.0.1:$web_port:5173" "$(cat "$tmp/web-image")")
    url=http://127.0.0.1:$web_port
    for i in {1..30}; do
        if curl -fs "$url/api/locations/layout-mode" | grep -q '"floorLayout":true'; then break; fi
        sleep 1
    done
    curl -fsS "$url/api/locations/layout-mode" | grep -q '"floorLayout":true' || { docker logs "$web"; exit 1; }
    if [ "${M7_PREVIEW:-0}" = 1 ]; then
        curl -fsS "$url/m7.html" >/dev/null
        echo "WebGL test: $url/m7.html"
    fi
    echo "Floor editor preview $url — temporary data only. Press Ctrl+C to stop and discard the preview."
    while [ "$(docker inspect -f '{{.State.Running}}' "$web")" = true ]; do sleep 2; done
fi
