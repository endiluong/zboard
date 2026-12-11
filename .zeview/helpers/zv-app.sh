#!/usr/bin/env bash
# Zeview verify helper for ZBoard: start or stop a throwaway ZBoard from the CURRENT checkout
# (main clone or a reviewer worktree), on its own free port and data dir, so runs never share
# state with each other or with the user's real server on :3000.
#
#   zv-app.sh start <run_dir>   build must exist (web/dist); prints PORT=, PID=, URL= and writes <run_dir>/app.env
#   zv-app.sh doctor <run_dir>  read-only health check of the instance this run started
#   zv-app.sh stop <run_dir>    stops only the PID this run started; keeps evidence
set -euo pipefail
. ~/.nvm/nvm.sh >/dev/null 2>&1 || true

cmd="${1:-}"; run_dir="${2:-}"
[ -n "$cmd" ] && [ -n "$run_dir" ] || { echo "usage: zv-app.sh start|doctor|stop <run_dir>" >&2; exit 1; }
mkdir -p "$run_dir"
envf="$run_dir/app.env"
root="$(git rev-parse --show-toplevel)"

case "$cmd" in
start)
	[ -f "$root/web/dist/index.html" ] || { echo "no web build in $root/web/dist: run (cd web && npm run build) first" >&2; exit 1; }
	port=3300
	while ss -ltn | grep -qE "[:.]$port\b"; do port=$((port + 1)); done
	data="$run_dir/app-data"
	rm -rf "$data" "$data-backup"
	mkdir -p "$data" "$data-backup"
	cd "$root/server"
	APP_PASSWORD=testpw PORT=$port DATA_DIR="$data" BACKUP_DIR="$data-backup" BACKUP_AUTO=off \
		setsid node --disable-warning=ExperimentalWarning src/index.js >"$run_dir/app.log" 2>&1 </dev/null &
	pid=$!
	printf 'PORT=%s\nPID=%s\nURL=http://localhost:%s\nROOT=%s\n' "$port" "$pid" "$port" "$root" >"$envf"
	for i in $(seq 1 80); do
		code=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$port/api/me" || true)
		[ "$code" = 401 ] || [ "$code" = 200 ] && break
		sleep 0.25
	done
	cat "$envf"
	[ "${code:-}" = 401 ] || [ "${code:-}" = 200 ] || { echo "not ready; see $run_dir/app.log" >&2; exit 1; }
	;;
doctor)
	. "$envf"
	kill -0 "$PID" 2>/dev/null || { echo "DOCTOR FAIL: pid $PID not running"; exit 1; }
	owner=$(ss -ltnp | grep -E "[:.]$PORT\b" | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)
	[ "$owner" = "$PID" ] || { echo "DOCTOR FAIL: port $PORT owned by pid ${owner:-none}, not $PID"; exit 1; }
	[ "$(readlink /proc/$PID/cwd)" = "$ROOT/server" ] || { echo "DOCTOR FAIL: pid $PID not running from $ROOT"; exit 1; }
	code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/api/login" -H 'content-type: application/json' -d '{"password":"testpw"}')
	[ "$code" = 200 ] || { echo "DOCTOR FAIL: login returned $code"; exit 1; }
	echo "DOCTOR OK: pid $PID on :$PORT from $ROOT, login works"
	;;
stop)
	[ -f "$envf" ] || { echo "nothing started in $run_dir"; exit 0; }
	. "$envf"
	kill "$PID" 2>/dev/null || true
	for i in $(seq 1 40); do kill -0 "$PID" 2>/dev/null || break; sleep 0.25; done
	rm -rf "$run_dir/app-data" "$run_dir/app-data-backup"
	echo "stopped pid $PID (:$PORT)"
	;;
*) echo "usage: zv-app.sh start|doctor|stop <run_dir>" >&2; exit 1 ;;
esac
