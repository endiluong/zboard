# ZBoard design principles

How ZBoard should look, read and respond. Zeview's reviewer checks every reviewed PR against this file.

## Must

Breaking one of these is a critical finding.

- On a phone, nothing sits off-screen and the page itself never scrolls sideways or zooms. Only the board pans and zooms.
- A selected card's outline and handles are drawn above every other card, so a covered card can still be seen, resized and connected.
- Everything a finger must hit works without hover, a right-click or a keyboard.

## Prefer

Going against one of these is a warning.

- Use the colours, shadows and radius defined at the top of `web/src/styles.css` before adding new ones.
- Touch targets are about 40 px or larger.
- The toolbar follows the selection: it shows what can be done with the selected card, and goes back when nothing is selected.
- Movement explains what happened (a card lifts, lands, or drops into a board) and is short. Respect `prefers-reduced-motion`.
- Hide what the signed-in password can't use, and keep shortcut hints off touch screens.
- Button and message text is short and plain. An error says what happened and what to do next.
- A UI change comes with screenshots of made-up content, at desktop and phone size.

## Look at these first

- `web/src/styles.css`: colours, spacing, and the phone and touch rules.
- `web/src/Cards.jsx`: how cards and the selection frame look.
- `web/src/Menu.jsx`: panels, buttons and wording.
