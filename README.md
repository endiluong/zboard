<h1 align="center">ZBoard</h1>

<p align="center">
  <b>One big board for everything on your mind.</b><br>
  Pictures, notes, links, PDFs and videos, laid out the way you think.<br>
  It runs on your own computer and opens on every screen you have.
</p>

<p align="center">
  <a href="https://endiluong.github.io/zboard/"><img alt="Try it in your browser" src="https://img.shields.io/badge/%E2%96%B6%20Try%20it%20in%20your%20browser-c8643c?style=for-the-badge"></a>
  <a href="#run-your-own"><img alt="Run your own" src="https://img.shields.io/badge/Run%20your%20own-36543f?style=for-the-badge"></a>
  <a href="docs/guide.md"><img alt="Read the guide" src="https://img.shields.io/badge/Guide-23221f?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://endiluong.github.io/zboard/"><img src="docs/screenshots/hero.webp" alt="Planning a café on ZBoard: a picture is dragged into place, a note drops into a column, a to-do is ticked, then the board zooms out to show almost 200 cards" width="100%"></a>
</p>

<p align="center"><sub>The demo needs no sign-up, and what you make in it stays in your browser.</sub></p>

## Drop anything on it

Drag in pictures, PDFs, videos and text files. Add notes, to-dos, links, colours and drawings. Draw arrows between
them. When a board gets full, put a board inside it, as deep as you like.

<img src="docs/screenshots/desktop-board.jpg" alt="A watercolour board with finished sketches in a column, a lake painting, flowers, a to-do list, colour swatches, a link, a PDF and a video" width="100%">

## Move it around like paper

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/gif-arrange.gif" alt="Selecting six messy pictures and arranging them in a grid"></td>
    <td width="50%"><img src="docs/screenshots/gif-group.gif" alt="Dragging notes into a column so they stack together"></td>
  </tr>
  <tr>
    <td><b>Tidy a mess in one click.</b> A grid, by label, or packed tight like a puzzle.</td>
    <td><b>Stack cards in a column.</b> Then move them all as one.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/gif-edit.gif" alt="Cropping and rotating a picture in the editor, then saving"></td>
    <td width="50%"><img src="docs/screenshots/gif-pickup.gif" alt="On a touch screen, holding a card makes it pop up, then it follows the finger"></td>
  </tr>
  <tr>
    <td><b>Crop and rotate on the board.</b> Your original file is never touched.</td>
    <td><b>Hold, then drag.</b> On a touch screen the card lifts to your finger.</td>
  </tr>
</table>

## Open the big files too

A 100 MB PDF opens about as fast as a small one, because ZBoard fetches only the pages you look at. Videos stream the
same way, even at 1 or 2 GB. You can read or watch right inside the card, with your notes beside it. Uploads start
with a 50 MB limit, and [one line in `.env`](docs/guide.md#env-reference) raises it.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/desktop-pdf-reader.jpg" alt="The PDF reader showing page 3 of 8 of a house design brief"></td>
    <td width="50%"><img src="docs/screenshots/desktop-video.jpg" alt="The full-screen video player"></td>
  </tr>
</table>

## See it, save it, find it again

Hover a picture on almost any web page and click **Save**. The ZBoard Clipper for Chrome and Edge asks which board, and
the picture waits there until you place it. Later, <kbd>Ctrl</kbd> <kbd>K</kbd> searches every board, note, link and to-do.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/clipper-picker.jpg" alt="The Clipper's board picker open over a picture on a web gallery"></td>
    <td width="50%"><img src="docs/screenshots/desktop-search.jpg" alt="Searching for 'sketch' finds a board, a picture, a note, to-dos and a link"></td>
  </tr>
</table>

## Start on the sofa, finish at the desk

Every device shows the same board and updates live. On a phone or tablet ZBoard installs like an app, with pinch to
zoom and a camera button that puts a photo straight on the board.

<img src="docs/screenshots/devices.jpg" alt="The same café board on a tablet and on a phone" width="100%">

## From 7 to 41 updates a second

We put 11,000 cards on one board and opened it on an iPad. Zoomed out and moving, it crawled at 7 updates a second.

ZBoard already drew only the cards near the screen, but "near" meant 600 pixels or more past every edge. Zoomed out,
hundreds of tiny cards fit in that margin, so it drew up to 3,865 cards to show a few hundred. Now the margin is much
thinner when you zoom out, and the same test draws at most 549.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/speed-dark.svg">
  <img src="docs/screenshots/speed-light.svg" alt="Screen updates per second with 11,000 cards on an iPad. Zoom out and back: 44 before, 60 after. Zoom while far out: 41 before, 60 after. Move while far out: 7 before, 41 after." width="640">
</picture>

Moving while far out isn't at 60 yet. The full numbers are in [how we measure](docs/perf-baseline.md#ipad), and you can
[run the same test on your own device](https://endiluong.github.io/zboard/?bench=1). It fills your browser's demo with
the 11,000 cards, which can take a few minutes. They stay there until you choose **Start over** in the demo's menu, which
empties the whole demo.

The engine underneath is on npm as [zboard-core](https://www.npmjs.com/package/zboard-core).

## Yours, and it stays that way

- **At home.** One small server and one database file on your own machine. No account and no cloud service.
- **Backed up.** Every day to a folder you choose, then to your own Google Drive if you connect it, encrypted if you like.
- **Shared on your terms.** Give a guest a password that can only look, or a bot one that can add cards but never delete.
- **Easy to leave.** Export any board, or all of them, as a zip with your original files.

## Run your own

You need Node 22.13 or newer, on Linux, macOS or Windows with WSL.

```bash
git clone https://github.com/endiluong/zboard.git ~/zboard && cd ~/zboard
./start.sh        # the first run creates .env: set APP_PASSWORD in it
./start.sh        # the second run starts ZBoard
```

Open <http://localhost:3000>, log in and drop something on the board.

| What next? | |
| --- | --- |
| Put it on your phone, from anywhere | [Phone and other devices](docs/guide.md#phone-and-other-devices), [Tailscale](docs/guide.md#tailscale-https-and-access-from-anywhere) |
| Save from the web | [Browser extension](docs/guide.md#browser-extension) |
| Keep it safe | [Google Drive backup](docs/guide.md#google-drive-backup-one-time-setup), [Backup and restore](docs/guide.md#backup-and-restore) |
| Let others or a bot in | [Passwords and roles](docs/guide.md#passwords-and-roles) |
| Run it all day | [Windows (WSL2)](docs/guide.md#setup-on-windows-wsl2), [Docker](docs/guide.md#docker) |
| Use it from a terminal | [CLI](docs/guide.md#cli) |
| Look something up | [Everything it can do](docs/guide.md#everything-it-can-do), [.env](docs/guide.md#env-reference), [Gotchas](docs/guide.md#gotchas) |
| Change the code | [Development](docs/guide.md#development) |

<sub>Everything in these pictures is made up and was drawn for this README.</sub>
