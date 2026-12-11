# CLI

`zboard` is a dependency-free terminal client (`cli/zboard.js`): log in with the server's token, list and walk boards, add notes and get pictures.

## Sub-features

- `cli.login`: `zboard login` with the CLI token
- `cli.browse`: `cd`, `ls`, `get`
- `cli.add`: add notes and files

## How to get to it (user POV)

- `npm link` in `cli/`, then `zboard` in a terminal

## Driving it with a shell

Preconditions: app started with `zv-app.sh`; token from `$RUN_DIR/app-data/cli-token`.

- `ZBOARD_URL=$URL node cli/zboard.js ls` → lists Home's cards

## Gotchas

- `e2e/step8.sh` is hard-wired to `~/zboard` and its own server setup; it does not test the checkout under test, and on CI it can't run at all.

## Checks

- `bash e2e/step8.sh` (main checkout on Z's PC only; see Gotchas)
