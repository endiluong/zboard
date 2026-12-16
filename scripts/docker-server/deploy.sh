#!/usr/bin/env bash
# Update the Docker ZBoard to the newest commit on main. zboard-deploy.timer runs it every minute.
#
#   zboard-deploy            deploy if main has a new commit; skip a commit that already failed here
#   zboard-deploy --force    try again after a failure, or redeploy the current commit
#
# GitHub Actions builds and checks the image (.github/workflows/image.yml); this only pulls it. Until the
# image for the new commit is there, or if its build failed, the running ZBoard stays as it is.
# The server pulls from GitHub; GitHub can't reach the server. So no runner, token or open port is needed.
#
# If the new version doesn't answer, the previous image is started again. Never touches .env, the data
# or the backups.
#
# setup.sh installs a copy as /usr/local/bin/zboard-deploy, so an update can't change it mid-run.
set -euo pipefail
dir=${ZB_DIR:-/opt/stacks/zboard}
registry=${ZB_REGISTRY:-ghcr.io/endiluong/zboard}
image=${ZB_IMAGE:-zboard}   # the name docker-compose.yml uses
wait_s=${ZB_WAIT:-90}
force=
[ "${1:-}" = --force ] && force=1

cd "$dir"
state=$(git rev-parse --absolute-git-dir)
failed_file=$state/zboard-deploy-failed
exec 9> "$state/zboard-deploy.lock"
flock -n 9 || { echo "Another deploy is running."; exit 0; }

die() { echo "zboard-deploy: $*" >&2; exit 1; }
name() { git log -1 --format='%h %s' "$1"; }

[ "$(git symbolic-ref --short -q HEAD || true)" = main ] || die "$dir is not on main."
git fetch --quiet origin +refs/heads/main:refs/remotes/origin/main
old=$(git rev-parse HEAD)
new=$(git rev-parse origin/main)
if [ -z "$force" ]; then
  [ "$new" != "$old" ] || exit 0
  [ "$new" != "$(cat "$failed_file" 2>/dev/null || true)" ] || exit 0
fi

[ -z "$(git status --porcelain --untracked-files=no)" ] ||
  die "$dir has local changes to tracked files; not touching it. See: git -C $dir status"
git merge-base --is-ancestor "$old" "$new" || die "$dir can't fast-forward to main (local commits, or main was rewritten)."

port=$(sed -n 's/^PORT=//p' .env 2>/dev/null | tr -d '[:space:]')
port=${port:-3000}

answers() {
  local code
  for _ in $(seq 1 "$wait_s"); do
    code=$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "http://localhost:$port/" || true)
    [ "$code" != 000 ] && [ "$code" -lt 500 ] && return 0
    sleep 1
  done
  return 1
}

# Remember the commit, so the timer doesn't restart into a broken version every minute.
give_up() {
  echo "$new" > "$failed_file"
  git reset --hard --quiet "$old"
}

pulled=$registry:sha-$new
if ! out=$(docker pull --quiet "$pulled" 2>&1); then
  echo "No image for $(name "$new") yet: $(printf '%s' "$out" | tail -n 1)"
  exit 0
fi

echo "Updating $(name "$old") → $(name "$new")"
had_image=
if docker image inspect "$image:latest" >/dev/null 2>&1; then
  docker tag "$image:latest" "$image:previous"
  had_image=1
fi
git merge --ff-only --quiet "$new"
docker tag "$pulled" "$image:latest"

if docker compose up -d --no-build && answers; then
  rm -f "$failed_file"
  # Keep the running and the previous image; older ones can be pulled again.
  docker images "$registry" --format '{{.Repository}}:{{.Tag}}' | grep -vxF "$pulled" | xargs -r docker rmi >/dev/null || true
  docker image prune -f >/dev/null || true
  echo "ZBoard runs $(name "$new") on port $port."
  exit 0
fi

echo "The new version doesn't answer on port $port. Its last log lines:" >&2
docker compose logs --no-log-prefix --tail 40 >&2 || true
give_up
[ -n "$had_image" ] || die "there is no previous image to go back to; ZBoard is down."
docker tag "$image:previous" "$image:latest"
docker compose up -d --no-build || true
answers || die "$(name "$old") did not come back up either; ZBoard is down."
die "went back to $(name "$old"). Fix main, or try again with: zboard-deploy --force"
