#!/usr/bin/env bash
# One-time setup of auto-deploy on the home ZBoard (WSL with systemd, or any Linux box):
#   1. runs ZBoard as a systemd user service (zboard.service) that starts at boot
#   2. points ~/.local/bin/zb-start at deploy.sh (install, build, restart, check)
#   3. installs a GitHub Actions runner (label zboard-home) as a user service, with a job guard
#      that only lets the "Deploy to home server" workflow on main run on it
#
# Run in WSL from the repo:   cd ~/zboard && scripts/home-server/setup.sh
# It asks before restarting ZBoard (a few seconds down) and asks for a runner registration token
# (repo Settings → Actions → Runners → New self-hosted runner; it is valid for one hour).
# Safe to run again. Undo: scripts/home-server/setup.sh --uninstall
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
repo_url=https://github.com/endiluong/zboard
runner_dir=$HOME/actions-runner
units=$HOME/.config/systemd/user
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { echo "setup: $*" >&2; exit 1; }

if [ "${1:-}" = --uninstall ]; then
  say "Removing the runner and going back to the old zb-start"
  systemctl --user disable --now zboard-runner.service 2>/dev/null || true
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

say "1/3  ZBoard as a service"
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

say "2/3  zb-start"
mkdir -p "$HOME/.local/bin"
if [ -f "$HOME/.local/bin/zb-start" ] && ! grep -q home-server/deploy.sh "$HOME/.local/bin/zb-start"; then
  cp "$HOME/.local/bin/zb-start" "$HOME/.local/bin/zb-start.before-deploy"
  echo "Old zb-start kept as ~/.local/bin/zb-start.before-deploy"
fi
printf '#!/usr/bin/env bash\n# Install, build and restart ZBoard (the zboard user service).\nexec "%s/scripts/home-server/deploy.sh" "$@"\n' "$root" > "$HOME/.local/bin/zb-start"
chmod +x "$HOME/.local/bin/zb-start"
echo "zb-start now runs scripts/home-server/deploy.sh"

say "3/3  GitHub Actions runner"
mkdir -p "$runner_dir"
if [ ! -x "$runner_dir/config.sh" ]; then
  # Signed-in gh first: GitHub allows only 60 anonymous API calls an hour per IP, and they run out.
  rel=$(gh api repos/actions/runner/releases/latest 2>/dev/null ||
    curl -fsSL https://api.github.com/repos/actions/runner/releases/latest) ||
    die "could not ask GitHub for the latest runner (anonymous rate limit?). Sign in with: gh auth login"
  ver=$(printf '%s' "$rel" | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p' | head -1)
  sha=$(printf '%s' "$rel" | grep -o 'BEGIN SHA linux-x64 -->[0-9a-f]*' | sed 's/.*-->//' | head -1)
  [ -n "$ver" ] && [ -n "$sha" ] || die "could not read the latest runner release from GitHub."
  tgz=actions-runner-linux-x64-$ver.tar.gz
  echo "Downloading runner $ver…"
  curl -fsSL -o "$runner_dir/$tgz" "https://github.com/actions/runner/releases/download/v$ver/$tgz"
  echo "$sha  $runner_dir/$tgz" | sha256sum -c --quiet - || die "runner download failed its checksum."
  tar -xzf "$runner_dir/$tgz" -C "$runner_dir" && rm "$runner_dir/$tgz"
fi
if ! ldconfig -p 2>/dev/null | grep -q libicu; then
  echo "The runner needs libicu; installing its dependencies (asks for sudo)…"
  sudo "$runner_dir/bin/installdependencies.sh"
fi
install -m 0755 "$here/job-guard.sh" "$runner_dir/zboard-job-guard.sh"
if [ ! -f "$runner_dir/.runner" ]; then
  read -rsp "Runner registration token (from $repo_url/settings/actions/runners/new): " token; echo
  [ -n "$token" ] || die "no token given."
  (cd "$runner_dir" && ./config.sh --unattended --replace --url "$repo_url" --token "$token" \
    --name zboard-home --labels zboard-home --no-default-labels --work _work)
fi
# The job guard runs before every job; a failing guard fails the job before its steps.
touch "$runner_dir/.env"
grep -v '^ACTIONS_RUNNER_HOOK_JOB_STARTED=' "$runner_dir/.env" > "$runner_dir/.env.tmp" || true
echo "ACTIONS_RUNNER_HOOK_JOB_STARTED=$runner_dir/zboard-job-guard.sh" >> "$runner_dir/.env.tmp"
mv "$runner_dir/.env.tmp" "$runner_dir/.env"
cp "$here/zboard-runner.service" "$units/zboard-runner.service"
systemctl --user daemon-reload
systemctl --user enable zboard-runner.service >/dev/null
systemctl --user restart zboard-runner.service
sleep 3
systemctl --user is-active --quiet zboard-runner.service || die "runner did not start: journalctl --user -u zboard-runner"
echo "Runner zboard-home is running."

say "Done"
echo "- ZBoard: zboard.service on :$port (systemctl --user status zboard)"
echo "- Runner: zboard-runner.service; it should show Idle at $repo_url/settings/actions/runners"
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
