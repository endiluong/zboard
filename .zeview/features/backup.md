# Backup and restore

Menu → Backup & Restore holds the full backup (interval, this PC, Google Drive) and the unused-pictures cleanup, whose confirm window lists what goes and says it can't be undone.

## Sub-features

- `backup.section`: one section for the full backup and the cleanup
- `backup.cleanup`: Clean up now… preview, Cancel/Escape keep everything, Remove deletes

## How to get to it (user POV)

- Menu (top right) → Backup & Restore

## Driving it with Playwright

Preconditions: app started with `zv-app.sh` (its own `BACKUP_DIR`, auto-backup off), no Google Drive set up.

- Open Menu → Backup & Restore → the section shows the interval and "this PC" backup
- Clean up now… → the confirm window lists the unused files; Cancel keeps them

## Gotchas

- Never point a run at `~/zboard/backup` or a real Google account; Drive flows use `e2e/mock-google.mjs`.

## Checks

- `cd e2e && PW=$PWD/node_modules/playwright-core ZB_URL=$URL SHOT_DIR=$RUN_DIR/backup node --require $H/zv-pw-wsl.cjs step20.mjs`
- same, with `step21.mjs`
