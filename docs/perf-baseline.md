# Speed baseline

Step 2 of the engine plan (`docs/engine-extract-plan.md` on `feat/engine-extract`, sections 5 and 7).
How fast today's board is, measured the same way on every device, so later steps (3, 7, 10, 11) can
be compared with it. Targets (section 5): 95% of frames under 16.7 ms on the PC, under 8.3 ms on the
iPad and the iPhone 13 Pro.

## What the bench does

The demo build has a bench mode: `?bench=1`. It needs no ZBoard server and touches no real data: the
demo's server runs inside the browser (`web/demo/sw.js`) and keeps its data in that browser only.

1. Seeds a board in the browser: `n` made-up notes and `images` generated pictures (drawn on a canvas,
   one file each), on a grid. The board is kept, so the next run with the same sizes starts at once.
2. Opens it in the real app and times **open → first paint** (app start, board load, first frame with
   cards).
3. Measures the screen's refresh rate from idle animation frames.
4. Plays scripted input with synthetic events, one step per animation frame, and times every frame:

   | test | what | how long |
   | --- | --- | --- |
   | pan | wheel (trackpad-style) loop, 1500 × 900 px and back, at 100% | 3 s |
   | zoom | Ctrl+wheel at the centre, 100% → 15% → 100% | 3 s |
   | pinch | two touch pointers, 100% → 300% → 100% | 3 s |
   | drag 1 | one note, a loop of 300 × 300 px and back | 2.5 s |
   | drag 100 | a 10 × 10 block, box-selected at 50%, same loop | 2.5 s |
   | resize | one note, +300 px wide and back | 2.5 s |

5. Shows one block of text: device, refresh rate, open time, memory (Chromium only), and per test:
   frames, p50 / p95 / p99 / longest frame, % of frames over 16.7 ms and over 8.3 ms (0.5 ms is allowed
   for timer jitter), and **js50 / js95**: main-thread JavaScript per frame for the input and React's
   render and commit, without style, layout and paint (closest to the plan's "core work"). A **Checks** line says how far each gesture really moved the board, so a browser
   that ignored the synthetic input shows up. **Copy results** copies it as plain text.

The board ends as it started: every drag and resize returns to its start (dragged cards do come to
the top of the stack).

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
(cd web && npm ci && node demo/build.mjs)                # builds web/dist-demo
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
- iPhone / iPad: **Low Power Mode off** (it caps the screen at 60 Hz). Safari runs animation frames
  at 60 Hz by default even on a 120 Hz screen; the bench says which rate it measured. For 120 Hz, turn
  off Settings → (Apps →) Safari → Advanced → Feature Flags → "Prefer Page Rendering Updates near 60fps",
  and note it in the block.
- Don't touch the screen while it runs (about 30 s; the first run of a size also seeds, which takes
  longer: about 40 s for 10,000 + 1,000 in headless Chromium, likely a few minutes on a phone).
- Sizes, in this order: `?bench=1&n=300`, `?bench=1&n=1000`, `?bench=1` (10,000 notes + 1,000 images).
- **3 runs per size**, with **Run again** between them. The first run of a size seeds the board
  (its block says "seeded"); don't count that one, so a size takes 4 runs the first time. Paste all
  three: the number kept here is the median of each.
- Tap **Copy results** and paste it below (or send it in chat).
- To clear the bench data: ☰ → Start over (it empties the demo in that browser).

### Headless Chromium (agents, CI)

```bash
(cd web && node demo/build.mjs)
node e2e/bench.mjs n=1000 runs=3      # prints each run, then the median of each number
```

`BENCH_PORT` (default 4250) and `DEMO_DIR` change where it serves from. One browser at a time.
Headless Chromium has no real screen: its frames run on a 60 Hz timer and paint is cheap, so its
numbers are **for trends between PRs only**, not for the targets. Its frame times sit at 16.7 ms until
a frame's work passes the budget; js50 / js95 move first and are the numbers to compare.

## Results

### Headless Chromium on the agents' test machine (not a real device)

Taken 2026-12-22 on the agents' test machine (4 cores, Linux), Chromium 159 headless shell, window 1200×800 @1x,
`node e2e/bench.mjs n=<n> runs=3`. Median of 3 runs for each number. **Headless, not a real device:**
frames run on a 60 Hz timer, so frame times mostly stay at 16.7 ms; compare js50 / js95 between PRs.

```
median of 3 runs: n=300, images=30, headless Chromium
open → first paint: 55 ms · JS heap after the run 8, 6, 19 MB
test      frames    p50    p95    p99    max  >16.7   >8.3   js50   js95
pan          181   16.7   16.7   16.8   16.8   0.0% 100.0%    0.8    1.9
zoom         181   16.7   16.7   16.8   16.8   0.0% 100.0%    1.8    3.9
pinch        181   16.7   16.7   16.8   16.8   0.0% 100.0%    0.8    1.1
drag 1       151   16.7   16.7   16.8   16.8   0.0% 100.0%    0.9    1.5
drag 100     151   16.7   16.7   16.8   16.8   0.0% 100.0%    3.5    5.7
resize       151   16.7   16.7   16.8   16.8   0.0% 100.0%    1.3    1.6
```

```
median of 3 runs: n=1000, images=100, headless Chromium
open → first paint: 53 ms · JS heap after the run 9, 19, 30 MB
test      frames    p50    p95    p99    max  >16.7   >8.3   js50   js95
pan          181   16.7   16.8   16.8   16.8   0.0% 100.0%    0.8    2.0
zoom         179   16.7   16.8   16.8   50.0   0.6% 100.0%    7.9   13.6
pinch        181   16.7   16.7   16.8   16.8   0.0% 100.0%    0.7    1.1
drag 1       151   16.7   16.7   16.8   16.8   0.0% 100.0%    1.3    1.9
drag 100     151   16.7   16.8   16.8   16.8   0.0% 100.0%    3.8    6.1
resize       151   16.7   16.7   16.8   16.8   0.0% 100.0%    1.9    2.1
```

```
median of 3 runs: n=10000, images=1000, headless Chromium
open → first paint: 189 ms · JS heap after the run 24, 50, 39 MB
test      frames    p50    p95    p99    max  >16.7   >8.3   js50   js95
pan          181   16.7   16.7   16.8   16.8   0.0% 100.0%    0.9    2.2
zoom         177   16.7   16.8   33.3   66.7   1.1% 100.0%    6.6   15.0
pinch        181   16.7   16.7   16.8   16.8   0.0% 100.0%    0.8    1.6
drag 1       151   16.7   16.7   16.8   16.8   0.0% 100.0%    5.2    6.2
drag 100     151   16.7   16.7   16.8   16.8   0.0% 100.0%    9.7   11.9
resize       151   16.7   16.7   16.8   16.8   0.0% 100.0%    5.7    6.2
```

Seeding (first run only): 0.6 s for n=300, 2.2 s for n=1000, 36 s for n=10000. Every run's Checks
line: pan 1500 px · zoom down to 15% · pinch up to 300% · drag 1 300 px · drag 100 500 px (100
selected) · resize +300 px.

### After step 3 (fast path for panning), headless Chromium

Same machine, day and command as above; the step 3 build. "Before" was measured again just before it,
on the step 2 commit. Pan only: zoom, pinch, drag and resize run the same code as before, so their
differences show how much the numbers vary between runs.

| pan | js50 before | js50 after | js95 before | js95 after |
| --- | --- | --- | --- | --- |
| n=1000 | 0.8 | 0.6 | 2.0 | 1.9 |
| n=10000 | 0.9 | 0.6 | 2.3 | 2.1 |

```
median of 3 runs: n=1000, images=100, headless Chromium
open → first paint: 64 ms
test      frames    p50    p95    p99    max  >16.7   >8.3   js50   js95
pan          181   16.7   16.7   16.8   16.8   0.0% 100.0%    0.6    1.9
zoom         179   16.7   16.8   16.8   50.1   0.6% 100.0%    7.8   12.5
pinch        181   16.7   16.7   16.8   16.8   0.0% 100.0%    0.8    1.1
drag 1       151   16.7   16.7   16.8   16.8   0.0% 100.0%    1.5    2.0
drag 100     151   16.7   16.7   16.8   16.8   0.0% 100.0%    4.1    6.2
resize       151   16.7   16.8   16.8   16.8   0.0% 100.0%    1.6    2.2
```

```
median of 3 runs: n=10000, images=1000, headless Chromium
open → first paint: 189 ms
test      frames    p50    p95    p99    max  >16.7   >8.3   js50   js95
pan          181   16.7   16.8   16.8   16.8   0.0% 100.0%    0.6    2.1
zoom         178   16.7   16.8   16.8   66.7   0.6% 100.0%    6.6   14.5
pinch        181   16.7   16.7   16.8   16.8   0.0% 100.0%    0.8    1.4
drag 1       151   16.7   16.7   16.8   16.8   0.0% 100.0%    5.0    5.9
drag 100     151   16.7   16.7   16.8   16.8   0.0% 100.0%    7.7    9.9
resize       151   16.7   16.8   16.8   16.8   0.0% 100.0%    5.4    5.8
```

What js50 / js95 can't show here: they end when a message posted after the input arrives, which is after
the browser's own style and paint work for that frame, so about 0.2 ms is there with no board work at all.
js95 is the renders that bring new cards in at a tile edge; the fast path keeps those. The bench also stops
its clock before the next frame's callback, where the fast path writes the transforms; a test build that
wrote them inside the input gave the same numbers (0.6 / 1.8 at n=1000). Chrome's own script counter
(CDP `ScriptDuration`), on 1,100 notes, median of 3 loops of 181 frames:

| script time per frame | before | after |
| --- | --- | --- |
| small pan, no tile edge crossed | 0.17 ms | 0.05 ms |
| the bench's pan loop | 0.32 ms | 0.22 ms |

### Owner's PC

```
(paste: n=300, n=1000, n=10000, browser name and version, screen refresh rate)
```

### iPad

```
(paste: n=300, n=1000, n=10000; iPadOS version; 60 fps flag on or off)
```

### iPhone 13 Pro

```
(paste: n=300, n=1000, n=10000; iOS version; 60 fps flag on or off)
```
