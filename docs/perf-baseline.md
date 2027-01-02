# Speed baseline

Step 2 of the engine plan (`docs/engine-extract-plan.md` on `feat/engine-extract`, sections 5 and 7).
How fast today's board is, measured the same way on every device, so later steps (3, 7, 10, 11) can
be compared with it. Target (owner's decision, replacing section 5's 120 Hz goal for the iPad and
iPhone): **60 Hz on every device** (PC, iPad, iPhone 13 Pro): 95% of frames under 16.7 ms, and our
own code under 2 ms per frame (js95 below).

## What the bench does

The demo build has a bench mode: `?bench=1`. It needs no ZBoard server and touches no real data: the
demo's server runs inside the browser (`web/demo/sw.js`) and keeps its data in that browser only.

1. Seeds a board in the browser: `n` made-up notes and `images` generated pictures (drawn on a canvas,
   one file each), on a grid. The board is kept, so the next run with the same sizes starts at once.
2. Opens it in the real app in two timed parts. **Load board**: fetching the board from the demo
   server (its database and the transfer), into the app's board cache. **Then first paint**: from
   rendering the app to the first frame with cards, drawn from that cache, the way a board opens
   when it was fetched before (Board still fetches it again in the background, as always). The
   app's code is already loaded, so neither part is a cold start. If no card appears within about
   15 s the run fails instead of reporting that time.
3. Measures the screen's refresh rate from idle animation frames.
4. Plays scripted input with synthetic events, one step per animation frame, and times every frame,
   through the release and for 800 ms after it (the drop and its save, the pan's last render, the
   zoom's settle and layer redraw):

   | test | what | how long |
   | --- | --- | --- |
   | pan | wheel (trackpad-style) loop, 1500 × 900 px and back, at 100% | 3 s |
   | zoom | Ctrl+wheel at the centre, 100% → 15% → 100% | 3 s |
   | far pan | wheel loop at 22%, 3000 × 900 px and back: hundreds of cards on screen, new ones all the time | 3 s |
   | far zoom | Ctrl+wheel at the centre, 35% → 18% → 35%, three times | 3 s |
   | pinch | two touch pointers, 100% → 300% → 100% | 3 s |
   | drag 1 | one note, a loop of 600 × 300 px, dropped 40 px right of and below its start | 2.5 s |
   | drag 100 | a 10 × 10 block, box-selected at 50%, a loop of 500 × 240 px, same drop | 2.5 s |
   | resize | one note, +300 px wide, released there (so the release saves it) | 2.5 s |

5. Shows one block of text: device, refresh rate, open time, memory (Chromium only), and per test:
   frames, p50 / p95 / p99 / longest frame, % of frames over 16.7 ms (0.5 ms is allowed for timer
   jitter), and **js50 / js95**: main-thread work per frame from the input up to React's commit.
   The input is sent inside an animation frame, so this holds the event handlers, **the browser's own
   rendering step for that frame** (style, layout, paint, which run before React's queued render),
   React's render and commit, **and any style and layout the app forces there** (Board's `measure()`
   reads element sizes in a layout effect, so drags and resizes include layout). Drawing what React
   committed happens in the next frame and is not in it. The line **With no input** gives the same
   numbers for idle frames: the part that is there with no board work at all. **endmax** is the
   longest frame in the 800 ms after the release (those frames are not in the other columns). A **Checks** line says how far
   each gesture really moved the board and how many cards the box selected. A test whose gesture did
   too little (or a box that didn't select exactly 100 cards) is shown as **FAILED** instead of a row
   of numbers, so a browser that ignored the synthetic input, or a change that broke a gesture, shows
   up. **Copy results** copies it as plain text.

**Saving is checked too.** After each drag and the resize, the bench reads the board back from the demo
server and fails the test if the server doesn't hold the drop or the new width (it waits up to 5 s for
it). The screen can't show that: the app draws a change before it is saved. This is why the drags end
40 screen px from where they began: a saved drop then differs from one that was never sent. Until this
check the bench dropped the cards at their start, so the numbers below were taken with that older path;
the loop itself is the same size.

The board ends as it started. After the timed part the cards are dragged back, and the bench checks on
the server that they are. The release is sent one frame after
the last move. The bench sends input inside an animation frame, and React renders each move in a task
after it. Board's release handler saves the positions React last rendered, so a release sent in the
same frame as the last move would save the move before it and leave the cards a few px off.
The Checks line shows how far each drop landed from where it should, on screen and on the server, and
anything over 0.5 px fails the test.
Dragged cards do come to the top of the stack. The resize is put back to its start width after the
timed part, outside the numbers. Between tests, Escape clears the selection, and the board goes back to where it started. Real touches,
clicks and the wheel are ignored while the tests run, and the last line says how many there were. A test fails if a card
is still selected after it, or if the cards or the width couldn't be put back. A kept board is reused only while
every card is still on its grid cell and at its seeded size. Otherwise (moved by hand or by an older
version of the bench, or left wide by a run cut short during the resize) it is deleted and seeded again.
On a board without a full 10 × 10 block of cards (under 100 cards, or 101 to 109) drag 100 is skipped
with a note, and that is not a failure.

Settings, in the address:

| setting | default | |
| --- | --- | --- |
| `n` | 10000 | notes |
| `images` | n / 10 | pictures (so 1000 for the default) |
| `auto=0` | runs at once | wait for a **Start** tap instead |

Code: `web/src/bench.js` (loaded on demand only with `?bench=1`, so the app doesn't grow),
`e2e/bench.mjs` (the same page in headless Chromium).

## How to run it

### Get the bench build

The demo goes to GitHub Pages only from `main`. Until then, build it and serve it from the PC (WSL):

```bash
cd ~/zboard
git fetch origin && git checkout zoder/engine-2-bench    # or main-rework once merged
npm ci && (cd web && node demo/build.mjs)                # builds web/dist-demo
(cd e2e && npm install --no-save --no-package-lock)      # playwright-core, only for the headless run
node e2e/bench.mjs serve                                 # serves it at http://localhost:4250/zboard/
```

- **PC:** open `http://localhost:4250/zboard/?bench=1` in Chrome or Edge (localhost counts as secure,
  so the demo's service worker runs).
- **iPad, iPhone:** the demo needs HTTPS (a service worker won't start on a plain `http://` LAN
  address). Give the PC's server an HTTPS address in your tailnet, on its own port so nothing else
  served there changes:

  ```bash
  "/mnt/c/Program Files/Tailscale/tailscale.exe" serve --bg --https=8443 4250
  ```

  then open `https://<the PC's tailnet name>:8443/zboard/?bench=1` on the device. Afterwards:
  `"/mnt/c/Program Files/Tailscale/tailscale.exe" serve --https=8443 off`, and Ctrl+C the server.
- Once this is on `main`, the Pages demo works too: `<pages address>/zboard/?bench=1`.

### Each run

- Close other tabs and apps. Plugged in, screen brightness normal, not hot.
- iPhone / iPad: **Low Power Mode off** (it slows the processor). Leave Safari's settings as they are:
  it runs pages at 60 Hz, which is the target.
- Don't touch the screen while it runs (about 30 s; the first run of a size also seeds, which takes
  longer: about 40 s for 10,000 + 1,000 in headless Chromium, likely a few minutes on a phone).
- Sizes, in this order: `?bench=1&n=300`, `?bench=1&n=1000`, `?bench=1` (10,000 notes + 1,000 images).
- **3 runs per size**, with **Run again** between them. The first run of a size seeds the board
  (its block says "seeded"); don't count that one, so a size takes 4 runs the first time. Paste all
  three: the number kept here is the median of each.
- Tap **Copy results** and paste it below (or send it in chat).
- To clear the bench data: ☰ → Start over. It puts the demo in that browser back to its example board and leaves bench mode
  (it drops `?bench=1` from the address), so it doesn't seed a new bench board straight away.

### Headless Chromium (agents, CI)

```bash
(cd web && node demo/build.mjs)
node e2e/bench.mjs n=1000 runs=3      # prints each run, then the median of each number
```

`e2e/lib.mjs` launches Edge by default. On Linux or WSL without Edge (how the numbers below were
taken), use the playwright Chromium and the WSL preload, which adds `--disable-gpu` (without it
headless Chromium in WSL fires no animation frames):

```bash
PW=$PWD/e2e/node_modules/playwright-core PW_CHANNEL=chromium \
  node --require $PWD/.zeview/helpers/zv-pw-wsl.cjs e2e/bench.mjs n=1000 runs=3
```

It exits with code 1 if any run failed or any test is marked FAILED, names them at the end, and
leaves failed runs out of the medians (the median block says how many). With an even number of runs
the median is the mean of the two middle values. The median block ends with
the Checks line (medians), how many cards each run selected for drag 100, and per run whether the board
was seeded or reused and how far the drops landed from their start. "reused" on every run after the
first means no run left a card moved on the demo server.

`BENCH_PORT` (default 4250) and `DEMO_DIR` change where it serves from. One browser at a time.
Headless Chromium has no real screen: its frames run on a 60 Hz timer and paint is cheap, so its
numbers are **for trends between PRs only**, not for the targets. Its frame times sit at 16.7 ms until
a frame's work passes the budget; js50 / js95 move first and are the numbers to compare.

## Results

### Headless Chromium on the agents' test machine (not a real device)

Taken 2026-12-22 on the agents' test machine (4 cores, Linux), Chromium 159 headless shell, window 1200×800 @1x,
with the Linux command above (`PW_CHANNEL=chromium`, the `zv-pw-wsl.cjs` preload) and `n=<n> runs=3`.
Median of 3 runs for each number; the blocks are the script's output as printed. **Headless, not a real device:**
frames run on a 60 Hz timer, so frame times mostly stay at 16.7 ms; compare js50 / js95 between PRs.

```
median of 3 runs: n=300, images=30, headless Chromium
load board: 7 ms · then first paint: 38 ms
with no input: js50 0.1, js95 0.1 ms
test      frames    p50    p95    p99    max  >16.7   js50   js95  endmax
pan          182   16.7   16.7   16.8   16.8   0.0%    0.8    2.3    16.8
zoom         182   16.7   16.8   16.8   16.8   0.0%    1.8    3.8    16.8
pinch        182   16.7   16.7   16.8   16.8   0.0%    0.7    1.2    16.7
drag 1       152   16.7   16.8   16.8   16.8   0.0%    1.0    1.6    16.8
drag 100     152   16.7   16.8   16.8   16.8   0.0%    4.6    6.9    16.8
resize       152   16.7   16.8   16.8   16.8   0.0%    1.5    2.0    16.8
Checks (median): pan 1500 px · zoom down to 15% · pinch up to 300% · drag 1 300 px · drag 100 500 px · resize +300 px (saved +300 px)
Selected for drag 100, per run: 100, 100, 100
Board per run: seeded, reused, reused · dropped from start (drag 1 / drag 100), per run: 0.0/0.0, 0.0/0.0, 0.0/0.0 px
```

```
median of 3 runs: n=1000, images=100, headless Chromium
load board: 16 ms · then first paint: 41 ms
with no input: js50 0.1, js95 0.2 ms
test      frames    p50    p95    p99    max  >16.7   js50   js95  endmax
pan          182   16.7   16.7   16.8   16.8   0.0%    0.8    2.0    16.8
zoom         180   16.7   16.7   16.8   50.0   0.6%    7.8   12.0    16.8
pinch        182   16.7   16.7   16.8   16.8   0.0%    0.8    1.2    16.8
drag 1       152   16.7   16.8   16.8   16.8   0.0%    1.4    2.0    16.8
drag 100     152   16.7   16.7   16.8   16.8   0.0%    5.4    7.7    16.8
resize       152   16.7   16.7   16.8   16.8   0.0%    1.9    2.2    16.8
Checks (median): pan 1500 px · zoom down to 15% · pinch up to 300% · drag 1 300 px · drag 100 500 px · resize +300 px (saved +300 px)
Selected for drag 100, per run: 100, 100, 100
Board per run: seeded, reused, reused · dropped from start (drag 1 / drag 100), per run: 0.0/0.0, 0.0/0.0, 0.0/0.0 px
```

```
median of 3 runs: n=10000, images=1000, headless Chromium
load board: 138 ms · then first paint: 49 ms
with no input: js50 0.0, js95 0.2 ms
test      frames    p50    p95    p99    max  >16.7   js50   js95  endmax
pan          182   16.7   16.7   16.8   16.8   0.0%    0.9    2.3    16.8
zoom         179   16.7   16.8   16.8   66.6   0.6%    6.6   14.6    16.8
pinch        182   16.7   16.8   16.8   16.8   0.0%    0.8    1.5    16.8
drag 1       152   16.7   16.8   16.8   16.8   0.0%    5.0    5.7    16.8
drag 100     152   16.7   16.7   16.8   16.8   0.0%    9.4   12.0    16.8
resize       152   16.7   16.7   16.8   16.8   0.0%    5.5    6.0    16.8
Checks (median): pan 1500 px · zoom down to 15% · pinch up to 300% · drag 1 300 px · drag 100 500 px · resize +300 px (saved +300 px)
Selected for drag 100, per run: 100, 100, 100
Board per run: seeded, reused, reused · dropped from start (drag 1 / drag 100), per run: 0.0/0.0, 0.0/0.0, 0.0/0.0 px
```

Seeding (first run only): 0.6 s for n=300, 2.2 s for n=1000, 36 s for n=10000. Every run in these
blocks passed every gesture check. Before the release was moved a frame later, drag 100 sometimes
selected 109 or 110 cards: each drop saved the move before the last, so cards drifted on the kept
board until the box caught an 11th column. With the release put back in the last move's frame for
a test (n=1000, 3 runs), drag 1 dropped its card 13 px off and drag 100 selected 110 cards. With the
fix, 5 runs each at n=300, 1000 and 10000 selected 100 every time and dropped every card at its start
(0.0 px). Against the 2 ms target, js95 is over it in
zoom and drag 100 at every size, and in pan and resize in some sizes (headless numbers, so trends only).
The end of each gesture (endmax), now including the resize's save, stays at one frame (16.7–16.8 ms)
in every block.

### After step 3 (fast path for panning), headless Chromium

Same machine and command as above, 2026-12-22, `n=<n> runs=3`, after the first review's fixes. "Before"
is the step 2 build (#64 at 2820acc) measured right before, "after" this branch's build at 1d3639e. The
bench of that time had no "load board" split and no endmax column; later changes to the bench and the
saved-view fix (it now skips a view this tab didn't move) don't touch the pan loop it times. Pan only: zoom, pinch,
drag and resize run the same code as before, so their differences show how much the numbers vary
between runs.

| pan | js50 before | js50 after | js95 before | js95 after |
| --- | --- | --- | --- | --- |
| n=1000 | 0.8 | 0.6 | 2.0 | 1.9 |
| n=10000 | 0.9 | 0.7 | 2.1 | 2.0 |

After:

```
median of 3 runs: n=1000, images=100, headless Chromium
open → first paint (warm): 60 ms
with no input: js50 0.0, js95 0.1 ms
test      frames    p50    p95    p99    max  >16.7   js50   js95
pan          181   16.7   16.8   16.8   16.8   0.0%    0.6    1.9
zoom         179   16.7   16.8   16.8   50.0   0.6%    7.8   12.6
pinch        181   16.7   16.7   16.8   16.8   0.0%    0.8    1.2
drag 1       151   16.7   16.7   16.8   16.8   0.0%    1.4    2.1
drag 100     151   16.7   16.8   16.8   16.8   0.0%    5.5    7.7
resize       151   16.7   16.7   16.8   16.8   0.0%    1.9    2.4
Checks (median): pan 1500 px · zoom down to 15% · pinch up to 300% · drag 1 300 px · drag 100 500 px · resize +300 px
Selected for drag 100, per run: 100, 100, 100
```

```
median of 3 runs: n=10000, images=1000, headless Chromium
open → first paint (warm): 192 ms
with no input: js50 0.1, js95 0.2 ms
test      frames    p50    p95    p99    max  >16.7   js50   js95
pan          181   16.7   16.7   16.8   16.8   0.0%    0.7    2.0
zoom         178   16.7   16.8   16.8   66.6   0.6%    6.9   14.3
pinch        181   16.7   16.7   16.8   16.8   0.0%    0.8    1.3
drag 1       151   16.7   16.8   16.8   16.8   0.0%    4.8    5.5
drag 100     151   16.7   16.7   16.8   16.8   0.0%    7.4    9.9
resize       151   16.7   16.7   16.8   16.8   0.0%    5.3    6.0
Checks (median): pan 1500 px · zoom down to 15% · pinch up to 300% · drag 1 300 px · drag 100 500 px · resize +300 px
Selected for drag 100, per run: 100, 100, 100
```

What js50 / js95 can't show here: they end when a message posted after the input arrives, which is after
the browser's own style and paint work for that frame, so some of it is there with no board work at all
(the "with no input" line: js50 0.0-0.1, js95 0.1-0.2 ms).
js95 is the renders that bring new cards in at a tile edge; the fast path keeps those. The bench also stops
its clock before the next frame's callback, where the fast path writes the transforms; a test build that
wrote them inside the input gave the same numbers (0.6 / 1.8 at n=1000). Chrome's own script counter
(CDP `ScriptDuration`), on 1,100 notes, median of 3 loops of 181 frames (measured on the first version
of this step, a7d876c, not again after the review fixes):

| script time per frame | before | after |
| --- | --- | --- |
| small pan, no tile edge crossed | 0.17 ms | 0.05 ms |
| the bench's pan loop | 0.32 ms | 0.22 ms |

### Zooming and moving far out, headless Chromium

2026-12-23, the cloud agents' machine (4 cores, Linux, slower than the one above), `n=10000 runs=3`. The owner's
recording from the iPad showed the board updating only every 200-550 ms when moved at 20-35%; the bench had
no such test. **Before** is `main-rework` at 1249971 with this bench, **after** the change that draws only the
cards near the screen. The code before the engine (aad0506) was as slow as "before".

| test | > 16.7 ms before | after | p95 before | after | js95 before | after |
| --- | --- | --- | --- | --- | --- | --- |
| zoom | 14.4% | 0.0% | 33.4 | 16.7 | 30.0 | 7.8 |
| far pan | 36.2% | 15.0% | 249.9 | 33.4 | 223.5 | 37.5 |
| far zoom | 8.7% | 0.0% | 33.3 | 16.7 | 34.4 | 8.8 |

Most cards drawn at once: 3,865 before, 628 after. What is left in the far pan is making the new cards
as they come in.

### Steps 11 to 13, headless Chromium on the owner's PC (WSL)

24 Dec 2026, 10,000 notes and 1,000 images, median of 3 runs, js50 / js95 in ms, run in this order.
Before is `1a67bde` (after step 11's Canvas), after is `3ab12e0` (all of steps 11 to 13). No slow frames in any median.

| test | before | after | before again |
| --- | --- | --- | --- |
| pan | 0.7 / 2.2 | 0.7 / 2.3 | 0.7 / 2.3 |
| zoom | 1.7 / 3.7 | 1.7 / 3.7 | 1.6 / 3.7 |
| far pan | 3.4 / 16.0 | 3.3 / 17.0 | 2.7 / 15.4 |
| drag 1 | 5.0 / 5.8 | 5.0 / 5.8 | 5.6 / 6.3 |
| drag 100 | 7.4 / 9.8 | 7.7 / 9.7 | 7.8 / 10.0 |
| resize | 0.9 / 1.1 | 1.0 / 1.2 | 1.0 / 1.2 |

Far pan's single runs overlap (15.6 to 18.9 after, 15.2 to 16.7 before), so 1 ms more there can't be ruled out.
Other tests ran on the PC during part of it.

### Moving far out, second round, headless Chromium

24 and 25 Dec 2026, the cloud agents' machine, whose speed varies between runs. **Before** is `main-rework` at 97e6c35.
**After**: at most 24 new cards a frame, a plain box for each card that waits (`web/src/culling.js`,
`web/src/useSteppedCards.js`), notes with only plain tags skip the full cleaning, and boards up to 600 cards keep the wide
window. The far pan on 10,000 notes (no pictures); 1x in turns (before, after, before, after), 3x (Chromium slows the processor
down) in the same hour:

| processor | frames in 3 s before | after | > 16.7 ms before | after | p95 before | after | js95 before | after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1x | 164, 164 | 182, 180 | 11.0%, 9.8% | 0.0%, 1.1% | 33.3, 33.3 | 16.8, 16.8 | 31.8, 31.4 | 12.2, 19.2 |
| 3x | 52 | 112 | 48.1% | 47.3% | 216.6 | 50.0 | 207.8 | 48.7 |

At 3x the share of late frames stays the same, but there are twice as many frames and the late ones are much less late. The
median work a frame goes up a little (js50 5.1 and 6.6 before, 6.1 and 8.0 after at 1x). Other "before" runs at 3x were slower
still, down to 25 frames and p95 400.

In a very fast pan many cards are only a plain box until it slows down.

An earlier version of the change, on 204 cards (180 notes, 24 images) at 2x, two runs each: at most one late frame in every run, before and after; far pan
js95 8.0 and 8.6 before, 6.1 and 5.5 after.

### A drag that leaves the list of cards alone, headless Chromium

3 Jan 2027, the cloud agents' machine, 10,000 notes and 1,000 images. A drag used to copy and sort the whole list of cards on
every move; now the engine (`drawDrag` in zboard-core-dom) moves the dragged
cards on the page, and the list gets them on the drop.

js50 / js95 can't be compared here: the new way does its work in the next animation frame, after they stop counting. So this is
Chrome's own counter of all main-thread work (CDP `TaskDuration`) over 1.8 s of each drag, per frame. One run each.

| test | before | after |
| --- | --- | --- |
| drag 1 | 8.0 ms | 1.7 ms |
| drag 100 | 12.9 ms | 4.8 ms |

### Owner's PC

```
(paste: n=300, n=1000, n=10000, browser name and version, screen refresh rate)
```

### iPad

Taken by the owner 2026-12-23, before steps 4 to 10 (`main-rework` at aad0506), 10,000 notes + 1,000
images: Safari 27.2, screen 820×1180 @2x, window 1180×734, 60 Hz. Median of 3 runs for each number, after
the seeding run. Only this size was run (owner's choice).

```
load board: 82 ms · then first paint: 35 ms
with no input: js50 2.0, js95 2.0 ms
test      frames    p50    p95    p99    max  >16.7   js50   js95  endmax
pan          182   17.0   17.0   17.0   17.0   0.0%    2.0    6.0    17.0
zoom         120   17.0   54.0   62.0   67.0  25.6%    6.0   54.0    17.0
pinch        181   17.0   17.0   17.0   17.0   0.0%    3.0    4.0    17.0
drag 1       151   17.0   17.0   17.0   18.0   0.7%    4.0    5.0    17.0
drag 100     151   17.0   17.0   17.0   18.0   0.7%    5.0    7.0    33.0
resize       151   17.0   17.0   17.0   17.0   0.0%    4.0    6.0    17.0
```

Safari counts whole milliseconds, and its idle frames already read 2 ms, so the 2 ms target can't be
checked exactly there. **Zoom is the one test that misses the frame target.** Nearly all of its slow
frames are main-thread work.

Taken by the owner 2026-12-24, the same iPad and board. One run each: the old engine, and the new engine before the second
round above (its first run, which also made the board).

| test | > 16.7 ms old | new | p95 old | new | js95 old | new |
| --- | --- | --- | --- | --- | --- | --- |
| zoom | 30.3% | 2.2% | 43 | 17 | 41 | 9 |
| far pan | 100% | 47.5% | 349 | 49 | 265 | 28 |
| far zoom | 32.0% | 3.3% | 50 | 17 | 48 | 10 |

The other tests: 0.0 to 1.3% in both.

Frames in each test's 3 seconds, and what the README's chart shows (frames / 3, rounded):

| test | frames old | new | updates a second old | new |
| --- | --- | --- | --- | --- |
| zoom | 132 | 181 | 44 | 60 |
| far pan | 22 | 122 | 7 | 41 |
| far zoom | 122 | 181 | 41 | 60 |

Most cards drawn at once, from the same two runs' Checks line: 3,865 old, 549 new.

### iPhone 13 Pro

Taken by the owner 2026-12-23, the same build and board: Safari 27.2, screen 390×844 @3x, window 390×699,
60 Hz. **One run, not a median.**

```
load board: 119 ms · then first paint: 62 ms
with no input: js50 2.0, js95 2.0 ms
test      frames    p50    p95    p99    max  >16.7   js50   js95  endmax
pan          178   17.0   17.0   35.0   37.0   4.5%    2.0    6.0    17.0
zoom         105   17.0   99.0  110.0  110.0  21.0%    7.0   71.0    22.0
pinch        180   17.0   17.0   22.0   39.0   1.7%    2.0    4.0    17.0
drag 1       151   17.0   17.0   17.0   19.0   0.7%    5.0    6.0    17.0
drag 100     151   17.0   17.0   18.0   24.0   1.3%    5.0    7.0    47.0
resize       151   17.0   17.0   17.0   17.0   0.0%    3.0    6.0    18.0
```
