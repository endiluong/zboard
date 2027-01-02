<!--
Format adapted from pstack's create-verification-skill.
Copyright (c) 2026 Lauren Tan. MIT License, see LICENSES/pstack-MIT.txt.
-->

# Verify ZBoard

How an agent that has never seen ZBoard starts it, checks it is healthy, drives it like a user and proves a change works. Read cold, mid-task. On Z's PC everything runs inside WSL Ubuntu (`wsl -d ubuntu -- bash -l <script>` when driven from Windows; Node comes from nvm, so use a login shell). On GitHub Actions (`CI=true`) see "On CI" below.

The helpers live in the checkout under test. Set this once, from inside that checkout (main clone or reviewer worktree):

    H="$(git rev-parse --show-toplevel)/.zeview/helpers"

## Launch

- Install: `(cd server && npm ci) && npm ci && (cd e2e && npm install --no-save --no-package-lock)` from the checkout under test (once per checkout or worktree; e2e has no lockfile, so never let npm write one; the `npm ci` at the root installs web/, an npm workspace)
- Build: `(cd web && npm run build)`. Express serves only the build that exists at start-up.
- Start: `$H/zv-app.sh start "$RUN_DIR"` from inside the checkout under test. It picks the first free port from 3300 up, uses `$RUN_DIR/app-data` as an empty data dir, password `testpw`, auto-backup off, and writes `PORT`, `PID`, `URL`, `ROOT` to `$RUN_DIR/app.env`.
- Ready when: `curl -s -o /dev/null -w '%{http_code}' $URL/api/me` returns 401 (the helper waits for it)
- Port: printed by the helper; never 3000 (the user's real ZBoard) or 3200 (`zb-test-server`, shared)
- Health URL: `$URL/api/me`
- Stop: `$H/zv-app.sh stop "$RUN_DIR"` (kills only the PID in app.env)

Never build in `~/zboard` itself: the user's real server on :3000 serves `~/zboard/web/dist` live. Work in a separate clone (`~/zv/zboard`) or a worktree.

## Doctor

```bash
$H/zv-app.sh doctor "$RUN_DIR"
```

Checks: the PID from app.env is alive, owns the port, runs from this checkout's `server/`, and `POST /api/login` with `testpw` returns 200.

## Environments

| name | how verify reaches it | notes |
| --- | --- | --- |
| local | the Launch section above | empty data dir per run; seed through `/api` (see each feature) |
| ci | the Launch section above, on the runner | see "On CI" |

Z's server on :3000 and the mini PC are prod: never driven, never restarted, never read for data.

## Drive

- Harness: headless Chromium (headless shell) through `playwright-core` from the checkout's `e2e/node_modules` (pinned to 1.65.2 in `e2e/package.json`, browser chromium-1255 in `~/.cache/ms-playwright`; system deps installed in WSL on 2026-12-10, on CI by the workflow).
- WSL trap: with its default GPU path, headless Chromium in WSL never fires `requestAnimationFrame`, so every Playwright click times out waiting for "stable". Always launch with `--disable-gpu --disable-software-rasterizer`. The repo's `e2e/lib.mjs` can't pass args and defaults to Windows Edge, so run its scripts through the preload `$H/zv-pw-wsl.cjs`, which adds the flags and drops the `msedge` channel. Use it on CI too: there is no Edge on the runner.
- Run a repo e2e script: `cd e2e && PW=$PWD/node_modules/playwright-core ZB_URL=$URL SHOT_DIR=$RUN_DIR/<feature> node --require $H/zv-pw-wsl.cjs stepNN.mjs`. Each prints `PASS`/`FAIL` lines and `FAILS=<n>`; exit code 1 on any fail. Each needs a fresh empty data dir: stop and start the app between scripts.
- Live drive scripts: `$H/drive-<feature>.mjs`, run as `ZB_URL=$URL OUT=$RUN_DIR/<feature> PW=$PWD/e2e/node_modules/playwright-core node $H/drive-<feature>.mjs`.
- Handles: login is `input[type=password]` + `button[type=submit]`, then `.canvas`; search panel `.search-panel`, results `.search-results li`, empty state `.sr-empty`; toolbar `.toolbar`; the left toolbar flips to card actions when a card is selected (`.toolbar.show-actions`, Esc flips back).
- First visit: a browser that has seen nothing gets the "How it works" window (`dialog.howto`) on the board, and once more on each screen it opens. `e2e/lib.mjs` turns it off; elsewhere use `addInitScript(() => localStorage.setItem('zb:howto', 'all'))`, or press `Escape`.
- Seed data: `POST /api/login {"password":"testpw"}` for a cookie, then `POST /api/boards/root/cards {"cards":[{"type":"note","x":60,"y":60,"data":{"html":"<p>text</p>"}}]}`.

## Evidence

- What to capture: the action and the resulting state; screenshots show the ZBoard UI (toolbar, board title) and only seeded test content; PASS/FAIL output of each script into `$RUN_DIR/<feature>/out.txt`.
- Where: `$RUN_DIR/<feature-id>/`.
- Never capture data from `~/zboard/data` or :3000, and never a Tailscale hostname.

## Isolation

- Two instances run side by side: each run has its own port (first free from 3300), its own data dir under its own `$RUN_DIR`, and its own checkout. The fresh reviewer runs `zv-app.sh` from its worktree with its own `$RUN_DIR` and gets the next free port.
- Don't use `~/.local/bin/zb-test-server` for verify: it kills whatever holds :3200 and wipes the shared `/tmp/zb-dbg`.
- `cd server && npm test` (`server/test/step1.sh`) is hard-wired to `~/zboard/server` on port 3999 and `/tmp/zb-test`: it tests the main checkout, not the checkout under test, and two runs at once clash. Run it only from the writer's session, one at a time, and treat it as covering main, not the change, until the script is fixed.

## On CI

When `CI=true` (GitHub Actions, `.github/workflows/zeview.yml`):

- Nobody is watching and nobody can answer. Where a Zeview skill says to ask the user, take the safe choice, don't do the step, and say so in the evidence pack.
- Node 22, the Claude Code CLI, `gh` (logged in through `GH_TOKEN`), git identity and Chromium with its system deps are already installed. Don't install system packages or use `sudo`. The per-checkout Install command above is fine.
- `~/zboard` doesn't exist, so `server-api` (`server/test/step1.sh`) and `e2e/step8.sh` are `not run`; say so.
- `e2e/step4.mjs` and `step7.mjs` need Windows; `not run`.
- The runner is thrown away after the job. Run records under `~/.zeview/runs/` are uploaded as a workflow artifact named `zeview-runs`.
- Screenshots are required on CI too. For every user-facing feature the diff touches, drive the UI (a `$H/drive-<feature>.mjs` script, or a short Playwright script of your own with the same launch flags) and screenshot the action and the resulting state, as in "Evidence". A run that only passes e2e scripts with no screenshots is not a complete pack for a UI change. These uploads are public: every screenshot shows only content the run seeded into its own empty data dir, never `~/zboard/data`, :3000, the mini PC or a Tailscale hostname. Check each image before upload.
- Upload them as the profile's Media line says: the plugin's `scripts/zeview-upload.sh` to the `zeview-evidence` branch (the job has `contents: write`), and embed the pinned URLs in the pack. The runner's local files are gone after the job, so never write "media is local on the runner". If the upload fails, say so at the top of "Needs your attention".
- The pack replaces only the text between the `zeview:evidence` markers; never edit the PR body outside them (Z or the writer may keep a Screenshots section there). If the pack being replaced has screenshots at the same head commit (their URL path holds the run folder `review-<time>-<short sha>`, and that sha is the current head) and this run made none for a feature, carry those images over and say which run they came from.

## Cleanup

- `$H/zv-app.sh stop "$RUN_DIR"` stops the run's server and removes its data dir; screenshots and `out.txt` under `$RUN_DIR` stay.

## Feature map

| feature | file | linked checks |
| --- | --- | --- |
| Search (Ctrl+K, tags) | [features/search.md](features/search.md) | `e2e/step26.mjs`, `e2e/step34-search-failed.mjs`; `e2e/step4.mjs` (Windows only) |
| Boards and cards on the canvas | [features/boards-and-cards.md](features/boards-and-cards.md) | `e2e/step2.mjs`, `e2e/step17.mjs`, `e2e/step19.mjs`, `e2e/step35-stacking.mjs`, `e2e/step46-move-to-board.mjs` |
| Light and dark theme | [features/theme.md](features/theme.md) | `e2e/step64-theme.mjs`, `web/test/theme.mjs` |
| Saved items | [features/saved-items.md](features/saved-items.md) | `e2e/step16.mjs`, `e2e/step23.mjs` |
| Backup and restore | [features/backup.md](features/backup.md) | `e2e/step20.mjs`, `e2e/step21.mjs` |
| CLI | [features/cli.md](features/cli.md) | `e2e/step8.sh` (hard-wired to `~/zboard`) |

Not mapped yet: drawing (step12), action panel and image editing (step13, 14), PDFs and video (step29-31, 33), touch handles (step18, 24, 25, 28), the Clipper extension (step6, 15, needs Edge or the Claude in Chrome extension), the online demo (step27, `web/demo/test.mjs`).

## Notes

- `e2e/step4.mjs` and `step7.mjs` start servers through `wsl.exe` and must run from Windows; they can't run inside WSL.
- `web/demo/test.mjs` checks the in-browser demo server and also runs in CI (`.github/workflows/pages.yml`).
- Search requests are debounced 120 ms; wait about 600 ms after typing before reading results.
