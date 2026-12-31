# Light and dark theme

Light until somebody chooses. The choice is kept in the browser (localStorage `zb:theme`: `dark`, or `auto` to follow the device) and is the same in every tab. The dark theme is light gray on dark gray on purpose: never white on black.

## How to get to it (user POV)

- The switch with a sun and a moon in the top bar (`[role=switch]`, "Dark theme"); hidden below 700 px
- Menu → Colours: Same as device, Light, Dark (every role, phones too)

## Driving it with Playwright

- `e2e/step63-theme.mjs` with `SHOT_DIR` saves the board, the drawing bar, the PDF reader, the Menu and a phone in the dark theme
- By hand: `page.evaluate(() => window.zbTheme.choose('dark'))`

## Gotchas

- What is saved with a board never changes: `shade.js` softens colours and turns black ink light gray only when drawing. On pictures and PDF pages black stays black.
- Far out on a big board the cards are one picture on a canvas (`FarSnapshot.jsx`): it is drawn again when the theme changes.
- Colours people chose come out of `color-mix()`, so `getComputedStyle` gives `color(srgb ...)`: compare with `sameColour` from `e2e/lib.mjs`.
