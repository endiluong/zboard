#!/usr/bin/env bash
# One-time setup of the home ZBoard without Docker (WSL with systemd, or any Linux box):
#   1. runs ZBoard as a systemd user service (zboard.service) that starts at boot
#   2. points ~/.local/bin/zb-start at deploy.sh (install, build, restart, check)
# For a Docker server that updates itself after every merge, use scripts/docker-server/setup.sh instead.
#
# Run in WSL from the repo:   cd ~/zboard && scripts/home-server/setup.sh
# It asks before restarting ZBoard (a few seconds down). Safe to run again.
# Undo: scripts/home-server/setup.sh --uninstall (also removes the runner that older versions installed)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
runner_dir=$HOME/actions-runner
units=$HOME/.config/systemd/user
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { echo "setup: $*" >&2; exit 1; }

if [ "${1:-}" = --uninstall ]; then
  say "Removing the runner and going back to the old zb-start"
  systemctl --user disable --now zboard-runner.service 2>/dev/null || true
  # The unit only ever stopped run.sh (KillMode=process); the runner itself kept taking jobs.
  pkill -INT -f "$runner_dir/bin/Runner.Listener" 2>/dev/null || true
  if [ -x "$runner_dir/config.sh" ] && [ -f "$runner_dir/.runner" ]; then
    read -rsp "Runner removal token (Settings → Actions → Runners → zboard-home → Remove), or Enter to skip: " t; echo
    [ -n "$t" ] && (cd "$runner_dir" && ./config.sh remove --token "$t") || echo "Remove zboard-home on GitHub by hand."
  fi
  rm -f "$units/zboard-runner.service"
  [ -f "$HOME/.local/bin/zb-start.before-deploy" ] && mv "$HOME/.local/bin/zb-start.before-deploy" "$HOME/.local/bin/zb-start"
  echo "ZBoard itself still runs as zboard.service. To stop that too: systemctl --user disable --now zboard.service"
  exit 0
fi

say "Checking this machine"
[ "$(ps -p 1 -o comm=)" = systemd ] || die "systemd is not running (WSL: add [boot] systemd=true to /etc/wsl.conf, then wsl --shutdown)."
[ "$root" = "$HOME/zboard" ] || echo "Note: repo is $root, not ~/zboard. Set the repository variable ZB_DIR to it."
[ -f "$root/.env" ] || die "$root/.env is missing; run ./start.sh once first."
command -v node >/dev/null || die "node is not on PATH."
command -v curl >/dev/null || die "curl is missing (sudo apt install curl)."
if [ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" != yes ]; then
  echo "Turning on lingering so your services start at boot without a login (asks for sudo)…"
  sudo loginctl enable-linger "$USER"
fi
# The services get a plain PATH (~/.local/bin first), not nvm's: make node and npm reachable there.
for b in node npm npx; do
  if ! PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin command -v "$b" >/dev/null; then
    mkdir -p "$HOME/.local/bin" && ln -sf "$(command -v "$b")" "$HOME/.local/bin/$b"
    echo "Linked $b into ~/.local/bin for the services."
  fi
done
echo "systemd, lingering, node $(node -v): ok"

say "1/2  ZBoard as a service"
mkdir -p "$units"
sed "s#%h/zboard#$root#g" "$here/zboard.service" > "$units/zboard.service"
systemctl --user daemon-reload
systemctl --user enable zboard.service >/dev/null
port=$(sed -n 's/^PORT=//p' "$root/.env" | tr -d '[:space:]'); port=${port:-3000}
if systemctl --user is-active --quiet zboard.service; then
  echo "zboard.service already runs."
else
  echo "ZBoard on :$port will now restart under systemd (down for a few seconds; your data is not touched)."
  read -rp "Press Enter to go on, or Ctrl+C to stop here. " _
  fuser -k "$port/tcp" 2>/dev/null || true
  for _ in $(seq 1 20); do fuser "$port/tcp" >/dev/null 2>&1 || break; sleep 0.5; done
  "$root/scripts/home-server/deploy.sh"
fi

say "2/2  zb-start"
mkdir -p "$HOME/.local/bin"
if [ -f "$HOME/.local/bin/zb-start" ] && ! grep -q home-server/deploy.sh "$HOME/.local/bin/zb-start"; then
  cp "$HOME/.local/bin/zb-start" "$HOME/.local/bin/zb-start.before-deploy"
  echo "Old zb-start kept as ~/.local/bin/zb-start.before-deploy"
fi
printf '#!/usr/bin/env bash\n# Install, build and restart ZBoard (the zboard user service).\nexec "%s/scripts/home-server/deploy.sh" "$@"\n' "$root" > "$HOME/.local/bin/zb-start"
chmod +x "$HOME/.local/bin/zb-start"
echo "zb-start now runs scripts/home-server/deploy.sh"

say "Done"
echo "- ZBoard: zboard.service on :$port (systemctl --user status zboard)"
if grep -qi microsoft /proc/version 2>/dev/null; then
  # systemd services alone don't keep WSL awake; the "ZBoard" boot task did, by running the server.
  # Its start.sh now sees the service and just stays up. Restarting the server above ended it: start it again.
  if /mnt/c/Windows/System32/schtasks.exe /Run /TN ZBoard >/dev/null 2>&1; then
    echo "- WSL: the Windows \"ZBoard\" task is running again and keeps WSL awake."
  else
    echo "- WSL: start the Windows \"ZBoard\" task again so WSL stays awake after you close this terminal."
    echo "  In an admin PowerShell:  Start-ScheduledTask -TaskName ZBoard"
    echo "  (No boot task yet? Run: powershell -ExecutionPolicy Bypass -File scripts\\windows\\install-autostart.ps1)"
  fi
fi
