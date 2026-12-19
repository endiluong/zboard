# Passwords, roles and history

Master (the password in `.env`) makes other passwords at `/keys`, each an assistant (adds cards, changes only its own, never deletes) or a visitor (looks). Master sees who changed what in the history.

## Sub-features

- `access.keys`: `/keys` makes, renames, re-passwords and removes passwords; each is shown once
- `access.assistant`: own cards can be edited, moved and labelled; others' can't; no Delete
- `access.arrange`: "May arrange my cards" under an assistant at `/keys` (off by default): it can move and label every card, nothing more
- `access.visitor`: "View only", nothing can be changed, dragging pans
- `access.history`: clock button (phone: in the Menu), old and new values, older entries, clear

## How to get to it (user POV)

- Menu → Passwords and roles; the clock at the top right

## Driving it with Playwright

Preconditions: app started with `zv-app.sh`, signed in as master (`testpw`).

- `/keys` → Generate → choose a role → Create → the green box shows the password once
- Sign in with it in a second browser context: no Delete, no history, no saved items

## Gotchas

- Hiding a button is only tidiness: the server decides (`server/src/access.js` for routes, `db.js` for owners). Check the API too.
- A new route is master-only until it is listed in `access.js`, and `server/test/access.mjs` fails until it is in its table.

## Checks

- `node server/test/access.mjs`
- `cd e2e && PW=$PWD/node_modules/playwright-core ZB_URL=$URL SHOT_DIR=$RUN_DIR/access node --require $H/zv-pw-wsl.cjs step43-keys.mjs`, and the same with `step45-arrange.mjs` (each on its own empty data dir)
