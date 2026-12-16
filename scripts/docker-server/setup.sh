#!/usr/bin/env bash
# Keep a Docker ZBoard up to date by itself: installs zboard-deploy and a timer that runs it every minute.
# Run it from the checkout that Docker Compose uses, as a user in the docker group (it asks for sudo):
#
#   scripts/docker-server/setup.sh               install, or update after changing these files
#   scripts/docker-server/setup.sh --uninstall   stop updating; ZBoard itself keeps running
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${ZB_DIR:-$(cd "$here/../.." && pwd)}
units=/etc/systemd/system
die() { echo "setup: $*" >&2; exit 1; }

if [ "${1:-}" = --uninstall ]; then
  sudo systemctl disable --now zboard-deploy.timer 2>/dev/null || true
  sudo rm -f "$units/zboard-deploy.timer" "$units/zboard-deploy.service" /usr/local/bin/zboard-deploy
  sudo systemctl daemon-reload
  echo "Automatic updates are off."
  exit 0
fi

[ "$(id -u)" != 0 ] || die "run this as your own user, not root."
docker info >/dev/null 2>&1 || die "$USER can't use Docker (sudo usermod -aG docker $USER, then log in again)."
[ -f "$root/.env" ] || die "$root/.env is missing."
[ "$(git -C "$root" symbolic-ref --short -q HEAD || true)" = main ] || die "$root is not a git checkout on main."
git -C "$root" ls-remote --exit-code origin refs/heads/main >/dev/null || die "can't read main from origin."

sudo install -m 0755 "$here/deploy.sh" /usr/local/bin/zboard-deploy
sed -e "s#@USER@#$USER#" -e "s#@DIR@#$root#" "$here/zboard-deploy.service" | sudo tee "$units/zboard-deploy.service" >/dev/null
sudo install -m 0644 "$here/zboard-deploy.timer" "$units/zboard-deploy.timer"
sudo systemctl daemon-reload
sudo systemctl enable zboard-deploy.timer >/dev/null 2>&1
sudo systemctl restart zboard-deploy.timer
echo "ZBoard in $root now updates itself within about a minute of a merge to main."
echo "Logs: journalctl -u zboard-deploy"
