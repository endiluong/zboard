# Search

Ctrl+K (or the magnifier in the top bar) opens a search panel over the board. Typing finds cards and boards by text, captions, alt text, site, file name and colour; `#tag` lists cards with that tag; an empty query shows a tag cloud. Picking a result opens its board and focuses the card. On a phone the panel fills the screen with a Cancel button.

## Sub-features

- `search.query`: text query, results with highlighted snippets and where each lives
- `search.tag`: `#tag` query and the tag cloud
- `search.keys`: arrow keys move the highlight, Enter opens, Esc closes
- `search.empty`: "No matches" when nothing matches
- `search.failed`: "Search failed: <reason>. Try again" when the request fails; Try again shows "Searching…" for at least 400 ms and keeps focus in the box
- `search.phone`: full-screen panel with Cancel on small screens

## How to get to it (user POV)

- Ctrl+K anywhere on a board
- The search button in the top bar (`[aria-label="Search"]`)
- Clicking a `#tag` chip on a card opens search on that tag

## Driving it with Playwright

Preconditions: app started with `zv-app.sh`, a note seeded through `/api/boards/root/cards`, logged in.

- Open: `page.keyboard.press('Control+k')` → `.search-panel` visible, input focused
- Query: type a word from the seeded note, wait 600 ms → `.search-results li` has the note, `<mark>` around the match
- Empty: fill a nonsense query → `.sr-empty` reads `No matches`
- Failure: `page.route('**/api/search**', r => r.abort())`, then type → `.sr-failed` reads `Search failed: …`; `page.unroute`, click `.sr-retry` → results come back
- Whole recipe: `$H/drive-search.mjs` (see verify.md Drive)

## Gotchas

- The request is debounced 120 ms; reading results sooner sees the previous query's list.
- `#tag` matches only `[\p{L}\p{N}_-]+`; `#two words` is a text search.
- A 401 from search sends the app to the login screen instead of showing an error.

## Checks

- `cd e2e && PW=$PWD/node_modules/playwright-core ZB_URL=$URL SHOT_DIR=$RUN_DIR/search node --require $H/zv-pw-wsl.cjs step26.mjs` (phone and desktop panel)
- same, with `step34-search-failed.mjs` (failure message, Try again, focus)
- `e2e/step4.mjs` covers search and tags but must run from Windows (it starts its own server through `wsl.exe`); not runnable inside WSL or on CI.
