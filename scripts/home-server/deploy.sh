#!/usr/bin/env bash
# Install, build and restart the home ZBoard (the zboard user service) from the current checkout.
# Used by `zb-start` by hand. A Docker server uses scripts/docker-server/deploy.sh instead.
#
#   deploy.sh                 build what is checked out, restart, check it answers
#   deploy.sh --rollback REV  same, but if the install or build fails, go back to REV, rebuild that,
#                             and leave the running server alone; if it builds but doesn't answer
#                             after the restart, go back to REV and restart that (the job still fails)
#
# Never touches data/, backup/ or .env: they are ignored by git and nothing here writes to them.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
rollback=
[ "${1:-}" = --rollback ] && rollback=${2:?--rollback needs a commit}

# systemctl --user needs these when called from the runner service or a non-login shell.
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
export DBUS_SESSION_BUS_ADDRESS=${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}
[ -s "$HOME/.nvm/nvm.sh" ] && ! command -v node >/dev/null 2>&1 && . "$HOME/.nvm/nvm.sh"

node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' ||
  { echo "::error::Node $(node -v) is too old: ZBoard needs 22.13 or newer."; exit 1; }

port=$(sed -n 's/^PORT=//p' .env 2>/dev/null | tr -d '[:space:]')
port=${port:-3000}

# Chained with && because set -e is off inside a function called from `if`.
build() {
  echo "Installing server packages…" &&
    (cd server && npm ci --no-audit --no-fund --loglevel=error) &&
    echo "Installing and building the web app…" &&
    if [ -f package.json ]; then
      npm ci --workspace web --no-audit --no-fund --loglevel=error &&
        npm run build --workspace web --silent >/dev/null
    else # a rollback to a version from before the npm workspaces
      (cd web && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent >/dev/null)
    fi
}

if ! build; then
  if [ -n "$rollback" ]; then
    echo "::error::Install or build failed. Going back to $rollback; the running ZBoard was not restarted."
    git -C "$root" reset --hard --quiet "$rollback"
    build || echo "::error::Rebuilding $rollback failed too. The running ZBoard was not restarted, but its packages or web build may be half-replaced: fix and run zb-start soon."
  fi
  exit 1
fi

restart_and_check() {
  echo "Restarting ZBoard…"
  systemctl --user restart zboard.service
  for _ in $(seq 1 60); do
    code=$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "http://localhost:$port/" || true)
    if [ "$code" != 000 ] && [ "$code" -lt 500 ]; then
      echo "ZBoard is running on http://localhost:$port ($(git -C "$root" log -1 --format='%h %s'))"
      return 0
    fi
    sleep 1
  done
  echo "::error::ZBoard did not answer on :$port within 60 s. Last log lines:"
  tail -n 40 "$root/data/server.log" || true
  systemctl --user status zboard.service --no-pager || true
  return 1
}

restart_and_check && exit 0
if [ -n "$rollback" ]; then
  # It built but doesn't start: put the previous version back so ZBoard is up again.
  echo "::error::The new version does not start. Going back to $rollback."
  git -C "$root" reset --hard --quiet "$rollback"
  build && restart_and_check || echo "::error::$rollback did not come back up either; ZBoard is down."
fi
exit 1
