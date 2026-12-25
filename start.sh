#!/usr/bin/env bash
# Start ZBoard on WSL, Linux or macOS: check Node, install, build the web app, start the server.
set -euo pipefail
cd "$(dirname "$0")"

# Where scripts/home-server/setup.sh made ZBoard a systemd user service, the service runs it: start that
# instead of a second server on the same port. Unless a person runs it in a terminal (stdin and stdout
# both one), stay running so WSL stays awake for the service. The Windows boot task can get a console
# for stdin, but its output goes to ~/zboard-autostart.log, so checking stdin alone let it exit and WSL
# then shut down when idle, taking the server with it.
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
if systemctl --user is-enabled --quiet zboard.service 2>/dev/null; then
  systemctl --user start zboard.service
  echo "ZBoard runs as the zboard service (systemctl --user status zboard). To update and restart: zb-start"
  { [ -t 0 ] && [ -t 1 ]; } || exec sleep infinity
  exit 0
fi

need=22.13.0
if ! command -v node >/dev/null 2>&1; then
  echo "ZBoard needs Node.js $need or newer (https://nodejs.org, or nvm install 22)." >&2
  exit 1
fi
have=$(node -p 'process.versions.node')
if [ "$(printf '%s\n%s\n' "$need" "$have" | sort -V | head -1)" != "$need" ]; then
  echo "Node $have is too old: ZBoard needs $need or newer (for node:sqlite)." >&2
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Set APP_PASSWORD in it, then run ./start.sh again."
  exit 1
fi
if ! grep -qE '^APP_PASSWORD_HASH=.' .env && grep -qE '^APP_PASSWORD=(change-me)?[[:space:]]*$' .env; then
  echo "Set APP_PASSWORD in .env first (it is empty or still change-me)." >&2
  exit 1
fi

echo "Installing server packages…"
(cd server && npm ci --no-audit --no-fund --loglevel=error)
echo "Installing and building the web app…"
npm ci --workspace web --no-audit --no-fund --loglevel=error
npm run build --workspace web --silent >/dev/null

port=$(sed -n 's/^PORT=//p' .env | tr -d '[:space:]')
port=${port:-3000}
ip=$( (hostname -I 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || true) | awk '{print $1}')
echo
echo "ZBoard on http://localhost:$port"
[ -n "$ip" ] && echo "On your network: http://$ip:$port"
if grep -qi microsoft /proc/version 2>/dev/null; then
  echo "(WSL: phones reach it through Windows' own address; see docs/guide.md → Phone and other devices.)"
fi
echo

cd server
exec node --disable-warning=ExperimentalWarning --env-file=../.env src/index.js
