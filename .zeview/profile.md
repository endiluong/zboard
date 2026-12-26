---
schema: 1
zeview_version: 0.1.2
storage: committed
updated: 2026-12-24
---

# ZBoard Zeview profile

What Zeview needs to know about this project. `/zeview:setup` wrote it on 2026-12-10 (then in `~/.zeview/projects/endiluong__zboard` on Z's PC); moved into the repo on 2026-12-11 so the GitHub Actions runner can read it (`.github/workflows/zeview.yml`). Repo facts cite their file, choices cite Z.

## Project

- Repo: endiluong/zboard (public: `gh api repos/endiluong/zboard --jq .private` = false on 2026-12-13; it was private until about 2026-12-12), default branch `main`, squash and merge commits both allowed
- Kind: full-stack (self-hosted web app + browser extension + CLI)
- Stack: Node 22.13+ (`server/package.json:6`, `start.sh:6`) with Express 5, node:sqlite, sharp, multer (`server/package.json:11-18`); React 18 + Vite 8 web app (`web/package.json`); npm: `web/` is a workspace with its lockfile at the root (`package-lock.json`), `server/` has its own, `e2e/` has none
- User-facing surfaces: web UI at `/` served by Express from `web/dist` (`docs/guide.md:451`); REST API under `/api` (`server/src/index.js`); CLI `zboard` (`cli/package.json` bin); Chrome/Edge extension `extension/` (`extension/manifest.json`); online demo on GitHub Pages (`.github/workflows/pages.yml`)
- Existing agent context: `CLAUDE.md` (WSL-only rules, zb-start / zb-test-server helpers); `.claude/worktrees/` used for agent worktrees

## Local environment

- Runs on: Windows with WSL (Ubuntu, kernel 6.18 WSL2), repo at `/home/zlud/zboard` (`CLAUDE.md:5`); also on GitHub Actions `ubuntu-latest` (`.github/workflows/zeview.yml`, env `CI=true`)
- Targets Windows with WSL: yes (`docs/guide.md:118` "Setup on Windows (WSL2)", `CLAUDE.md:5`, `start.ps1`, `setup.ps1`)
- Working copy for changes: `~/zv/zboard` (the main checkout `~/zboard` serves Z's live app on :3000)
- Browser for verify: headless Chromium via playwright-core (chromium-1255 for 1.65.2), launched with `--disable-gpu --disable-software-rasterizer` (without them no animation frames run in WSL and clicks hang). The repo's own harness defaults to Windows Edge (`e2e/lib.mjs:25`, `docs/guide.md:434`); verify runs it through `.zeview/helpers/zv-pw-wsl.cjs`. Chosen by Z over Windows Edge, 2026-12-10.
- Browser deps installed: yes in WSL on 2026-12-10 (`npx playwright-core install-deps chromium`, run by Z with sudo); on CI the workflow installs them before Zeview starts
- Browser launch args: --disable-gpu --disable-software-rasterizer
- Base port for verify instances: 3300
- Real-user e2e: Claude in Chrome (Z prefers Chrome over Edge for it) for the Clipper extension flows (`e2e/step6.mjs`, `step15.mjs`); not set up yet, so verify does not cover the extension
- Test data: empty data dir + `APP_PASSWORD=testpw` (`e2e/package.json` description, `~/.local/bin/zb-test-server`); 1000-image board via `./stress-test.sh 1000` (`docs/guide.md:442`); mock Google Drive `e2e/mock-google.mjs`
- Start, stop and health checks: see `verify.md`

## Checks

| id | command | blocks merge |
| --- | --- | --- |
| web-build | `cd web && npm run build` | yes (Express serves only an existing build, `docs/guide.md:451`) |
| server-api | `cd server && npm test` (curl checks on :3999, `server/test/step1.sh`) | yes |
| web-unit | `npm run check` at the root (saving, and what is drawn when zoomed out; also run by CI, `.github/workflows/web.yml`) | yes |
| demo-server | `cd web && node demo/test.mjs` (also run by CI, `.github/workflows/pages.yml:34`) | yes |

`web/` and `server/` have no linter, formatter or type checker. The board engine (`zboard-core`, `zboard-core-dom` and `zboard-core-react` on npm) has its own repo and checks, `endiluong/zboard-core`: review only the version that comes in. E2E scripts (`e2e/step2.mjs` ... `step35-stacking.mjs`, `e2e/step8.sh` for the CLI) are linked per feature in `features/`.

## Environments

| name | how it deploys | deploy control | Claude access |
| --- | --- | --- | --- |
| local | `.zeview/helpers/zv-app.sh start <run_dir>` (first free port from 3300, data dir inside the run) | n/a | full |
| ci | GitHub Actions runner, `.github/workflows/zeview.yml`; throwaway, same `zv-app.sh` | workflow | full, unattended |
| home (Z's own) | `~/.local/bin/zb-start` (:3000, real data in `~/zboard/data`) or Docker on the Linux mini PC (`docker-compose.yml`, `docs/guide.md:391`) | manual | prod: read-only, never driven by verify (Z, 2026-12-10) |
| demo | GitHub Pages on push to main (`.github/workflows/pages.yml`) | GitHub Actions | none |

- nonprod_deploy_for_verify: never
- Secrets for nonprod: none

## Data and observability

- DB access: SQLite file in `DATA_DIR` (`.env.example:3`); no remote DB
- Logs: `~/zboard/data/server.log` (`~/.local/bin/zb-start`); verify instances write `$RUN_DIR/app.log`
- Metrics: none

## Workflow

Chosen in setup phase 3.

- Chosen proposal: A, least friction (2026-12-10)
- When verify runs: once, when the writer thinks the change is done, before the PR opens. Depth follows the diff: `web/` → web-build + touched features' e2e + live drive; `server/` → server-api + API drive; `cli/` → step8; `extension/` → not covered yet; docs only → no verify.
- When fresh review runs: once per PR, after the PR opens; it re-runs the same scoped verify. A real finding → writer fixes, verifies, review runs again. On CI: on every push to a PR labelled `zeview`, or by hand from the Actions tab (`.github/workflows/zeview.yml`). The job is red unless the latest commit has a posted review with no criticals.
- Review models: inherit
- PR flow: one PR per change; Z gets a UI preview (screenshots) before a PR opens; Z merges.
- Other tools in the loop: GitHub Actions (Pages demo; Zeview review on labelled PRs; `zeview-smoke.yml` checks the runner setup)

## Verify budget

- fix_attempts: 3
- flaky_retry: 1
- quarantine_after_flaky_runs: 2
- restore_after_clean_runs: 10

## Evidence

- Media: branch (Zeview's `zeview-upload.sh` to the orphan branch `zeview-evidence`; URLs pinned to the evidence commit). Uploads go public (`--allow-public`) because of the line below. Was `command` with a ZBoard upload helper until 2026-12-11.
- Repo visibility: public, so the `zeview-evidence` branch and its screenshots are public too. The pack never embeds real board data or private URLs (Tailscale hostnames): screenshots show seeded test content only.
- Public media OK: yes, seeded test content only. Z wants screenshots as proof in every UI PR (2026-12-12, PR 40, whose CI pack had none while this said `no`). Only Z changes this line: a PR that flips it is a finding for the reviewer.

## Merge policy

The user merges every PR. Earned autonomy arrives in v3; until then this section stays as is.

- Autonomy bar (placeholder): at least 30 Claude PRs of a change type with a change failure rate under 5%; one regression of that type revokes it.

## Setup phases

| phase | status | date |
| --- | --- | --- |
| 1 Discover | done | 2026-12-10 |
| 2 Confirm | done | 2026-12-10 |
| Principles | done: PRODUCT, DESIGN, SECURITY (`docs/`) | 2026-12-24 |
| 3 Propose | done | 2026-12-10 |
| 4 Environments: local | done | 2026-12-10 |
| 4 Environments: deploy targets | later (v2) | |
| 5 Reference skills | later (v2) | |
| 6 Automation and CI | review on CI by hand-written workflow (`.github/workflows/zeview.yml`); Zeview's own CI support is v3 | 2026-12-11 |

## Open gaps

- Left open by choice: Clipper extension flows need Claude in Chrome; not set up in this test.
- `server/test/step1.sh` and `e2e/step8.sh` are hard-wired to `~/zboard`, so they check main, not the change under test. On CI that path doesn't exist; they are not run there.
