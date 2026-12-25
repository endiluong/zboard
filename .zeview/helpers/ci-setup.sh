#!/usr/bin/env bash
# Prepare a GitHub Actions ubuntu runner for Zeview on ZBoard, so Zeview itself never has to install
# system packages (Zeview safety rule 4). Run from the repo root after actions/setup-node.
#   .zeview/helpers/ci-setup.sh            deps for this checkout + Chromium with its system deps
#   .zeview/helpers/ci-setup.sh --claude   also the Claude Code CLI
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

(cd server && npm ci --no-audit --no-fund)
# At the root: web/ is an npm workspace. The board engine comes from web/vendor/.
npm ci --no-audit --no-fund
# e2e has no lockfile: never let npm write one.
(cd e2e && npm install --no-save --no-package-lock --no-audit --no-fund)

# Same playwright-core the e2e scripts load, so the browser build matches.
(cd e2e && npx --no-install playwright-core install --with-deps chromium)

if [ "${1:-}" = --claude ]; then
	npm install -g @anthropic-ai/claude-code
	claude --version
fi

# Identity for the evidence-branch commit that the Zeview plugin's scripts/zeview-upload.sh makes.
git config --global user.name "github-actions[bot]"
git config --global user.email "41898282+github-actions[bot]@users.noreply.github.com"
