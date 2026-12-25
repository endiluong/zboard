<p align="center">
  <a href="https://endiluong.github.io/zboard/"><img alt="Try the live demo: no sign-up, nothing to install" src="https://img.shields.io/badge/%E2%96%B6%20Try%20the%20live%20demo-no%20sign--up%20%C2%B7%20nothing%20to%20install-ff4d8d?style=for-the-badge&labelColor=23221f"></a>
</p>

<p align="center">
  <a href="https://endiluong.github.io/zboard/"><img src="docs/screenshots/cover.jpg" alt="ZBoard on a desktop browser and a phone. Click to try the live demo" width="900"></a>
</p>

<h1 align="center">ZBoard</h1>

<p align="center">
  <b>Your own visual board for pictures, notes, links, PDFs and videos.</b><br>
  A self-hosted, Milanote-style canvas that runs on your PC and follows you to your phone and tablet.
</p>

<p align="center">
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-yes-2ea44f">
  <img alt="Node 22.13+" src="https://img.shields.io/badge/node-22.13%2B-339933?logo=node.js&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/storage-SQLite-003B57?logo=sqlite&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/web-React%2018-61DAFB?logo=react&logoColor=black">
  <img alt="Installable app" src="https://img.shields.io/badge/phone-installable%20app-5A0FC8">
  <img alt="Chrome and Edge extension" src="https://img.shields.io/badge/clipper-Chrome%20%7C%20Edge-4285F4?logo=googlechrome&logoColor=white">
</p>

<p align="center">
  <a href="https://endiluong.github.io/zboard/"><b>▶ Open the demo in your browser</b></a><br>
  <sub>It starts with an empty board, and everything you make stays in your own browser.</sub>
</p>

<p align="center">
  <a href="#-a-quick-tour">Tour</a> ·
  <a href="#-quick-start">Quick start</a> ·
  <a href="#-how-it-fits-together">How it works</a> ·
  <a href="#setup-on-windows-wsl2">Setup</a> ·
  <a href="#env-reference">.env</a> ·
  <a href="#phone-and-other-devices">Phone</a> ·
  <a href="#browser-extension">Extension</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#backup-and-restore">Backups</a> ·
  <a href="#gotchas">Gotchas</a>
</p>

---

## ✨ Why ZBoard

<table>
  <tr><td width="34%">🖼️ <b>Boards full of pictures</b></td><td>Drop in images, notes, to-dos, links, colours and drawings, then arrange them freely. Boards go inside boards, as deep as you like.</td></tr>
  <tr><td>📄 <b>PDFs, notes files and videos too</b></td><td>A PDF shows its first page and opens in a reader that loads page by page. A Markdown or text file shows its beginning and opens in a clean reading view. Either can also be read right inside its card. A video shows a frame and its length, and streams instead of downloading, even at 1–2 GB.</td></tr>
  <tr><td>📱 <b>On every screen</b></td><td>The same boards on your PC, phone and tablet, kept in sync live. On a phone it installs like an app, with touch gestures and a camera button.</td></tr>
  <tr><td>🧩 <b>Save from anywhere</b></td><td>The <b>ZBoard Clipper</b> extension puts a Save button on every picture on the web, and you pick the board right there.</td></tr>
  <tr><td>🔒 <b>Yours, at home</b></td><td>One Node process with SQLite on your own machine. No account, no cloud service, nothing shared.</td></tr>
  <tr><td>☁️ <b>Backed up properly</b></td><td>Daily backups to this PC and then your own Google Drive (encrypted if you want), plus zip export of any board.</td></tr>
  <tr><td>⚡ <b>Fast with thousands of cards</b></td><td>A 1,680-picture board still pans and zooms smoothly.</td></tr>
</table>

## 👀 A quick tour

### Your boards, at a glance
Each board gets an icon, text or picture cover and shows how many cards it holds. A picture cover (one of the
board's own pictures, from Cover → Picture) makes the board card look like a picture card, with the card count
in its corner. Click one to go inside.

<img src="docs/screenshots/desktop-home.jpg" alt="The Home board with board covers: Watercolours, Q3 launch, Garden studio build, Courtyard house, Travel sketchbook, Hiring plan, Kitchen refit and Texture library" width="100%">

### A canvas for everything
Pictures, columns, links (YouTube ones play in place), colour swatches, to-dos, drawings and notes, laid out however you think.

<img src="docs/screenshots/desktop-board.jpg" alt="A watercolour hobby board with a column of finished sketches, a lake painting, flowers, a to-do list, colour swatches, a link, a PDF and a video" width="100%">

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/desktop-gundam.jpg" alt="A courtyard house board with renders, plans, a section drawing, material swatches, a PDF and a video"></td>
    <td width="50%"><img src="docs/screenshots/desktop-big-board.jpg" alt="A texture library board with 1,680 pictures, zoomed out"></td>
  </tr>
  <tr>
    <td align="center"><sub>Renders, plans and documents, side by side</sub></td>
    <td align="center"><sub>1,680 pictures on one board, still smooth</sub></td>
  </tr>
</table>

### Tools that follow your selection
Select a card and the toolbar switches to what you can do with it: draw on a picture, crop and rotate, caption, colour, labels and more. Click empty board (or **Done**) to switch back.

<img src="docs/screenshots/desktop-actions.jpg" alt="An image card selected; the left toolbar shows Done, Draw on, Edit, Caption, Color, Labels and More" width="100%">

### Move, resize, edit, group and arrange
Hold a card to pick it up and drag it where you want it. Drag a corner to resize. Crop and rotate a picture without touching the original file. Drop cards into a column to group them, or select several and arrange them: in a tidy grid, grouped by label, or packed tight, which fits cards of different sizes together like a puzzle with as little empty space as possible.

To take cards to another board, select them and choose **Move** (also under right-click, **Move to board**): pick the board from a tree that folds, or type its name. You can also drop them on a board card or on a board's name at the top. They land below everything on that board, arranged as they were, and one Undo brings them back.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/gif-pickup.gif" alt="On a touch screen, holding a card makes it swell and pop up, then it follows the finger"></td>
    <td width="50%"><img src="docs/screenshots/gif-move.gif" alt="Dragging a picture across the board with the mouse"></td>
  </tr>
  <tr>
    <td align="center"><sub>Pick up (touch): hold, then drag</sub></td>
    <td align="center"><sub>Move: drag with the mouse</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/gif-resize.gif" alt="Dragging the corner handle to make a picture bigger"></td>
    <td width="50%"><img src="docs/screenshots/gif-edit.gif" alt="Cropping and rotating a picture in the editor, then saving"></td>
  </tr>
  <tr>
    <td align="center"><sub>Resize: drag the corner</sub></td>
    <td align="center"><sub>Edit a picture: crop and rotate</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/gif-group.gif" alt="Dragging notes into a column so they stack together"></td>
    <td width="50%"><img src="docs/screenshots/gif-arrange.gif" alt="Selecting six messy pictures and arranging them in a grid"></td>
  </tr>
  <tr>
    <td align="center"><sub>Group: drop cards into a column</sub></td>
    <td align="center"><sub>Arrange: select several, tidy into a grid</sub></td>
  </tr>
</table>

### PDFs and videos
Drop a PDF or a video on a board like a picture. A PDF card shows its first page and page count; a video card
shows a frame from it, a ▶ and its length. Big files go up in the background with a progress bar, and carry on
where they stopped if the page is closed or the connection drops.

<img src="docs/screenshots/desktop-files.jpg" alt="A board with a note, two PDF cards showing their cover pages and page counts, and two video cards with a play button and their length" width="100%">

Open a PDF and it reads like a document: fit to width, zoom, jump to a page. It loads **page by page**: only the
parts of the file for the pages on screen are fetched, so a 100 MB PDF opens about as fast as a small one, and a
PDF you opened in the last 7 days opens again without downloading anything. Open a video and it plays full
screen, **streaming**: only the part being played is downloaded, and jumping ahead fetches just that part.

Markdown (`.md`, `.markdown`) and text (`.txt`) files work the same way: the card shows the beginning of the
file, rendered, and Read opens it like an editor's Markdown preview, with tables, task lists, code in colour,
quotes, links and pictures. **Read here** on a PDF or text card opens it inside the card instead, scrolling on
its own while the rest of the board stays usable; a button there opens full screen at the same page.

<table>
  <tr>
    <td width="40%"><img src="docs/screenshots/desktop-pdf-reader.jpg" alt="The PDF reader on a computer, showing page 3 of 8 of a house design brief"></td>
    <td width="40%"><img src="docs/screenshots/desktop-video.jpg" alt="The full-screen video player"></td>
    <td width="20%"><img src="docs/screenshots/phone-pdf-reader.jpg" alt="The PDF reader on a phone"></td>
  </tr>
  <tr>
    <td align="center"><sub>PDF reader</sub></td>
    <td align="center"><sub>Video player</sub></td>
    <td align="center"><sub>Reading on a phone</sub></td>
  </tr>
</table>

<sub>Everything in these screenshots is made-up sample content: the pictures, PDFs and videos were drawn for this README.</sub>

### Find anything with Ctrl+K
Search looks through every board, note, link and to-do, ignores accents, and understands `#tags` and labels.

<img src="docs/screenshots/desktop-search.jpg" alt="Search for 'sketch' listing a board, a picture, a note, two to-dos and a link, with matches highlighted" width="100%">

### Phone and tablet
Install it to your home screen and it opens like an app. One finger pans, two fingers zoom, hold a card to pick it up, and the camera button adds a photo straight to the board.

<table>
  <tr>
    <td width="27%"><img src="docs/screenshots/phone-home.jpg" alt="ZBoard Home on a phone"></td>
    <td width="27%"><img src="docs/screenshots/phone-board.jpg" alt="A board on a phone, with the bottom toolbar"></td>
    <td width="46%"><img src="docs/screenshots/tablet-home.jpg" alt="ZBoard Home on an iPad"></td>
  </tr>
  <tr>
    <td align="center"><sub>Phone: Home</sub></td>
    <td align="center"><sub>Phone: a board</sub></td>
    <td align="center"><sub>iPad</sub></td>
  </tr>
</table>

### Save from any web page
With **ZBoard Clipper**, hover a picture and click **Save** in its corner. Pick a board (type to search all of them, Enter to save); the board you used last is at the top. Saved things wait in the board's **Saved items** panel until you drag them onto the canvas.

<img src="docs/screenshots/clipper-picker.jpg" alt="The Clipper's board picker open over a picture on a web gallery" width="100%">

### Backups you can trust
Backups go to this PC first and then Google Drive. Pictures nothing uses any more are cleaned up only when every kept backup is newer, and the confirmation says exactly what goes and that it can't be undone.

<p align="center">
  <img src="docs/screenshots/cleanup-confirm.png" alt="Confirmation: Permanently remove 60 unused files, 1.8 MB, with previews and where they are deleted from" width="560">
</p>

## 🚀 Quick start

```bash
git clone <your repo> ~/zboard && cd ~/zboard
./start.sh            # first run creates .env: set APP_PASSWORD in it, then run again
```

Open <http://localhost:3000> and log in. That's it. For your phone, see [Tailscale](#tailscale-https-and-access-from-anywhere);
for the browser extension, see [Browser extension](#browser-extension).

## 🧭 How it fits together

Every device reaches ZBoard the same way: over your private Tailscale network, with HTTPS. The server runs on
its own small machine at home (a mini PC, or WSL2 on a PC); nothing is exposed to the internet.

```mermaid
flowchart TB
  subgraph Devices["Your devices"]
    direction LR
    PC["💻 Computer<br/>browser"]
    Phone["📱 Phone / tablet<br/>app"]
    Ext["🧩 ZBoard<br/>Clipper"]
    CLI["⌨️ zboard<br/>CLI"]
  end
  TS{{"🔐 Tailscale<br/>private network · HTTPS"}}
  subgraph Home[" "]
    direction LR
    Server["🏠 <b>Home server</b> · mini PC or WSL2<br/>ZBoard: Node 22 + Express"]
    DB[("SQLite<br/>boards and cards")]
    Files[("Pictures, PDFs, videos<br/>+ previews")]
    Local[("Local backups")]
  end
  Drive[("☁️ Your Google Drive<br/>ZBoard Backup")]
  PC --> TS
  Phone --> TS
  Ext -- "token" --> TS
  CLI -- "token" --> TS
  TS -- "https://zboard.your-tailnet.ts.net" --> Server
  Server --> DB
  Server --> Files
  Server -- "every N days" --> Local
  Local -- "then, encrypted" --> Drive
```

## 🧰 Everything it can do

- **Canvas**: notes, to-dos, images, links (YouTube plays in place), boards with icon or picture covers, columns,
  drawings, styled arrows, colours, undo, live sync between devices.
- **Actions**: selecting a card flips the left toolbar (the bottom bar on a phone) to that card's actions;
  click empty board or Done to flip back. Images: Draw on, Edit (crop and rotate, kept on the card,
  the file is untouched), Caption, Color, Labels, More (open, download original, replace image,
  duplicate, copy, front/back, delete). Arrows: colour, start/end heads, label, dashed, weight.
- **Colours**: Color on any card sets a background (also behind see-through pictures) or a top strip,
  from swatches, recent colours or a custom colour. Color cards (left toolbar) hold one swatch with its
  hex code and a name; "Pick a colour…" in an image's More menu uses the browser's eyedropper (Chrome,
  Edge) and drops the picked colour beside the picture.
- **Zoom**: −, +, the zoom level (click for 100%) and Fit to screen (Shift+1) sit bottom right. Big
  boards stay smooth: the board moves as one GPU layer, and far out it is drawn as a single picture.
- **Labels**: coloured name chips on any card, picked or created from Labels. Search finds them, and each
  label is also a #tag; click a chip to see every card with it.
- **Draw**: the Draw tool (left toolbar) opens a drawing layer: pen (pressure with a stylus), select and
  move strokes, eraser, colours, four sizes, undo/redo (Ctrl+Z / Ctrl+Y), Save or Discard (Esc).
  Saved strokes become a drawing card where you drew them; double-click it to draw on it again. Keys in
  drawing mode: P pen, V select, E eraser, Delete removes selected strokes, Ctrl+S saves. Wheel and
  trackpad still pan and zoom.
- **PDFs**: the card shows page 1 (drawn once by the browser that adds it, then kept on the server) and the
  page count. The reader (react-pdf, downloaded only the first time a PDF is opened) fits the page to the
  screen, zooms, jumps to a page and draws only the pages near the screen. It reads the file in parts with
  range requests, each retried if it stalls, and keeps the parts it read in the browser for 7 days (500 MB
  at most). Browsers too old for the reader open the PDF in their own viewer.
- **Markdown and text files** (`.md`, `.markdown`, `.txt`): the card shows the first 3 KB, rendered. Read
  (double-click) opens a full-screen reader: GitHub-flavoured Markdown (marked) with code coloured by
  highlight.js, both downloaded only the first time such a file is shown. Files over 2 MB aren't drawn; they
  offer Download. Anyone who may add cards may upload one, so the HTML is cleaned (DOMPurify) as if it were
  hostile: no scripts, event handlers, styles, frames or forms; links only to http(s) and mailto, opening in
  a new tab; pictures only from http(s), without a referrer. The server still serves the file itself as text
  with `nosniff` and a sandbox policy.
- **Read here**: a PDF or text card's Read here button (also in the right-click and More menus) opens it
  inside the card, one at a time, like a video. It scrolls with the wheel, keys or a finger without moving the
  board; drag the card by its name strip. Its full-screen button opens the reader at the same page or place;
  ✕ or Esc closes it.
- **Videos**: the card shows a frame, ▶ and the length. ▶ plays it inside the card, so you can write
  notes beside it; its full-screen button and double-click open the big player, which has a button back to the
  board. Both carry on from the same moment. Playing uses the browser's own player (native
  controls and picture-in-picture on iPhone) and streams with range requests. MP4 (H.264) plays everywhere;
  an iPhone's HEVC video may not play in Chrome on Windows, and then it offers to open in a new window.
- **Uploads**: anything up to `MAX_UPLOAD_MB`. Files over 5 MB go up in checksummed 5 MB pieces that resume
  after a closed page or a lost connection, sending only what's missing. A failed upload shows a red card;
  tap it to choose the file again. Unfinished uploads are dropped after 7 days. Other files (ZIP, CSV, …)
  show their type and size and download when opened.
- **Phone**: touch gestures, camera button, installs from the home screen (PWA). Pictures show the card's
  colour while they load and retry by themselves on a weak connection; previews you've seen are kept on the
  device.
- **Find**: Ctrl+K search (accent-insensitive) and #tags.
- **Keep**: a full backup every few days (you choose, default daily) to a local folder and then Google Drive,
  Google Drive copies minutes after edits, zip export of any board.
- **Clip**: ZBoard Clipper for Chrome/Edge saves images, links and text into a board's Saved items.
- **Terminal**: `zboard` CLI, with images drawn inline over SSH.

---

# 📖 Documentation

## Setup on Windows (WSL2)

ZBoard runs inside WSL2 (Ubuntu) and is opened from Windows at <http://localhost:3000>.

1. Install WSL2 + Ubuntu (admin PowerShell): `wsl --install -d Ubuntu`, then reboot.
2. In Ubuntu, install Node 22.13+ and build tools:

   ```bash
   sudo apt update && sudo apt install -y build-essential python3 git
   curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
   source ~/.bashrc && nvm install 22
   ```

3. Get the code into the **Linux** filesystem (`~/zboard`, never `/mnt/c/...` or a OneDrive folder):

   ```bash
   git clone <your repo> ~/zboard && cd ~/zboard
   ```

4. Start it. The first run creates `.env`; set `APP_PASSWORD` in it and run again:

   ```bash
   ./start.sh
   ```

   `start.sh` checks Node, installs packages, builds the web app and starts the server on port 3000.
   Stop it with Ctrl+C.

**Native Windows instead of WSL** (no Docker or WSL needed, Node 22.13+ for Windows):
`powershell -ExecutionPolicy Bypass -File .\start.ps1`.

**Start at boot** (survives Windows Update reboots): in an *administrator* PowerShell run
`powershell -ExecutionPolicy Bypass -File scripts\windows\install-autostart.ps1`. It registers a
"ZBoard" scheduled task that runs `start.sh` in WSL at start-up, before anyone logs in. Also stop the PC
from sleeping while plugged in: `powercfg /change standby-timeout-ac 0`. (On native Windows, wrap
`start.ps1` with [NSSM](https://nssm.cc) as a service instead.)

**Run it as a service** (WSL with systemd, or a Linux box without Docker): in WSL run
`cd ~/zboard && git pull && scripts/home-server/setup.sh`. It runs ZBoard as a systemd user service and
makes `~/.local/bin/zb-start` rebuild and restart that service. The "ZBoard" boot task keeps working: its
`start.sh` sees the service, starts it, and stays up so WSL stays awake.
Undo with `scripts/home-server/setup.sh --uninstall`. To update by itself after every merge, run ZBoard in
[Docker](#docker).

**Linux or macOS**: install Node 22.13+, clone, `./start.sh`.

## .env reference

| Key | Default | Meaning |
| --- | --- | --- |
| `APP_PASSWORD_HASH` | – | The master password, as a hash: see [Passwords and roles](#passwords-and-roles). Wins over `APP_PASSWORD`. |
| `APP_PASSWORD` | – | The master password as plain text. One of the two is required. Changing either signs out every device that used it. |
| `PORT` | `3000` | HTTP port. |
| `DATA_DIR` | `./data` | Database, originals (`files/`), thumbnails, the CLI token. Relative paths are from the repo root. |
| `BACKUP_DIR` | `./backup` | Where local backups go. Put it on a second disk. |
| `BACKUP_KEEP` | `14` | Local snapshots to keep. |
| `BACKUP_AUTO` | – | `off` stops the automatic full backup (only **Back up now** then). How often it runs is set in **Menu → Backup & Restore**. `BACKUP_CRON` is no longer used. |
| `CLEANUP_CRON` | `0 4 1 * *` | When unused files are checked (1st of each month, 04:00). A run missed while ZBoard was off happens at the next start. `off` disables it. |
| `CLEANUP_AFTER_DAYS` | `30` | A picture no card or saved item uses is removed (original, previews, local backup copy, Drive copy) once unused this long **and** older than every kept backup. |
| `MAX_UPLOAD_MB` | `50` | Largest upload, in MB. Files over 5 MB go up in resumable pieces, so big videos work (e.g. `4096`); the Google Drive backup and `zboard upload` handle any size too. The server needs about twice the file's size free while one finishes. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | – | Google Drive backup, see below. |
| `GOOGLE_BACKUP_PASSPHRASE` | – | Optional: encrypt everything before it goes to Drive. Needed to restore. |

The server refuses to start without a master password. Sessions last 400 days, and end when their password
changes; the API token used by the extension and the CLI is shown (and can be replaced) in
**Menu → Browser extension**.

## Passwords and roles

| | Master | Assistant | Visitor |
| --- | --- | --- | --- |
| See boards, search | yes | yes | yes |
| Add cards, arrows and files | yes | yes | no |
| Move and label cards | everything | only what it made; every card with **May arrange my cards** on | no |
| Edit, recolour, resize, rename | everything | only what it made | no |
| Delete | yes | no | no |
| Saved items, backup, export, history, passwords | yes | no | no |

- **Master** is the password in `.env`. Make the others in **Menu → Passwords and roles** (`/keys`): type or
  generate a password and choose a role. It is shown once; ZBoard keeps only a hash.
- A card belongs to the password that made it. When master edits it, it becomes master's, so a bot can't write
  over your text. An assistant can copy a board and arrange the copy; the original stays as it was.
- **May arrange my cards** lets an assistant tidy your own cards instead of copies. It is a tick box under each
  assistant in **Passwords and roles**, off until you turn it on; only master can, and it counts at once. With
  it on, the assistant can do two things to *every* card, also those of other passwords: move it (its place,
  front-to-back order, in and out of columns, to another board) and change its labels. It still can't change the
  text, title, caption, colour, size, file, link, crop or drawing of a card it didn't make, rename its board,
  change somebody else's arrow, or delete anything. A moved card stays yours.
  - A column moves with the cards in it, and a board card with everything inside that board.
  - Look inside a column or board the assistant made before you delete it: your cards may be in there.
  - A move that would cut somebody else's arrow in two is refused: move the cards on both ends together.
  - Every move and label is in the history, with the old and new values.
- An assistant can *read* every board: don't keep private things on boards while a bot has a password.
- **New password** replaces a key's password and keeps its cards. **Remove** signs it out everywhere at once.
- **A bot or another computer**: `zboard login <address>` with an assistant password. It gets its own token.
- **History** (the clock at the top right; on a phone in the Menu) shows master who changed what, with the old
  and new values, for 90 days. Deleted text stays in it, and in backups made meanwhile, until then or until
  **Clear history**.

**Keep only a hash of the master password in `.env`:**

1. Run `node server/scripts/hash-password.js` (Docker: `docker exec -it zboard node scripts/hash-password.js`)
   and type the password: 20 or more characters from a password manager.
2. Put the `APP_PASSWORD_HASH=…` line it prints in `.env` and restart (Docker: `docker compose up -d`).
3. Sign in. Once that works, remove the `APP_PASSWORD` line. A ZBoard from before roles can't start without
   that line, so keep it until you are sure you won't go back.

A forgotten password can't be read back from the hash: make a new one the same way. The hash protects the
password, not the server: somebody who can write `.env` or read `data/` (the database, `data/cli-token`) has
everything, so keep both readable only by you. Putting an old `data/` folder back by hand brings back the
passwords it had; a Google Drive restore keeps the present ones.

## Phone and other devices

- **Same Wi-Fi**: open `http://<PC address>:3000`. With WSL2, Windows has to pass the port on: either turn on
  mirrored networking (create `%UserProfile%\.wslconfig` with `[wsl2]` and `networkingMode=mirrored`, then
  `wsl --shutdown`), or forward it once in an admin PowerShell:
  `netsh interface portproxy add v4tov4 listenport=3000 connectport=3000 connectaddress=$(wsl hostname -I)`.
  Then allow it through the firewall on private networks:
  `New-NetFirewallRule -DisplayName ZBoard -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private`.
- **Install as an app and use the camera**: browsers only allow this over HTTPS, so use Tailscale (next section),
  open the `https://….ts.net` address, sign in, then *Share → Add to Home Screen* (iPhone, in Safari, Chrome or
  Edge) or *Install app* (Android).
- Touch: one finger pans, two fingers zoom, hold a card to pick it up, double-tap to open or edit, hold empty
  space for the add menu. In **Saved items**, hold an item and drag it onto the board.

## Tailscale: HTTPS and access from anywhere

1. Install Tailscale on Windows and on the phone, sign in to the same account.
2. In the Tailscale admin console, enable **MagicDNS** and **HTTPS certificates**.
3. On Windows (with ZBoard running): `tailscale serve --bg 3000`. From a WSL terminal that is
   `"/mnt/c/Program Files/Tailscale/tailscale.exe" serve --bg 3000`.
   ZBoard is now at `https://<pc-name>.<tailnet>.ts.net` for your devices only.
4. On the phone (even on mobile data): open that address, log in, install to the home screen.

After renaming the PC or the tailnet in the admin console, run `tailscale serve reset` and
`tailscale serve --bg 3000` again, and open the new address once on the PC so the certificate is issued
(about 30–40 seconds) before the phone uses it.

**Remote shell for the CLI**: Tailscale's SSH server isn't available on Windows. Use Windows' own
OpenSSH Server (Settings → System → Optional features → OpenSSH Server, then `wsl` after connecting), or run
`sshd` inside WSL. Over SSH, `zboard view` draws images in the terminal.

## Browser extension

**Menu → Browser extension → Set up ZBoard Clipper**:

1. *Download the extension* and unzip it.
2. Open `edge://extensions` (or `chrome://extensions`), turn on **Developer mode**, **Load unpacked**, pick the folder.
3. Click the ZBoard Clipper icon and paste the server address and token shown in the menu.

Then hover any image and click the **Save** button in its corner: pick a board (type to search, Enter saves;
the last board used is at the top). Or right-click an image, link, selection or page → **Save to ZBoard** →
your default board or any board in the tree. The hover button's list shows Home and the boards directly on it; typing finds every board. To choose which
boards it lists, use **Menu → Browser extension → Boards in the Clipper**, or right-click a board card →
**Show in Clipper list**. The hover button can be switched off in the popup. The popup can
save the page link or pick several images at once. Saved things wait in the board's **Saved items** panel
(inbox icon in the top bar); drag them onto the canvas.
If you press **New token**, the extension says so and asks you to reconnect.

After updating the extension's files, press ↻ on its card in `chrome://extensions` (Chrome loads it from the
folder you picked in step 2, so update that folder).

## CLI

```bash
./install-cli.sh          # puts "zboard" on your PATH (WSL/Linux/macOS)
zboard                    # interactive shell with Tab completion and history
zboard "cd Minis; ls"     # one-shot
zboard < script.txt       # one command per line
```

On native Windows: `npm link` inside `cli\` (or put `cli\` on PATH and use `zboard.cmd`).

With no setup it connects through the token file the server writes. Order:
`ZBOARD_URL` + `ZBOARD_TOKEN` → `~/.config/zboard/config.json` (from `zboard login`) → `$DATA_DIR/cli-token`
→ `<repo>/data/cli-token` → `/data/cli-token` (Docker).

| | |
| --- | --- |
| Move around | `ls [-l]`, `cd <name\|number\|..\|/\|-\|/Home/a/b>`, `tree`, `pwd`, or just type a board name |
| Read | `cat`/`view <card>`, `info`, `get` (downloads the original), `open`, `search <words\|#tag>`, `tags`, `saved` |
| Write | `new note\|todo\|link\|board\|column [text] [--in <column>]`, `edit` (in `$EDITOR`), `rename`, `check`/`uncheck`, `upload`, `rm`, `mv`, `cp` |
| Import | `import <folder> [--into <board>] [--dry-run] [--no-previews] [--no-cover]` (see below) |
| Account | `login`, `logout`, `whoami` |

Cards are referred to by their number in `ls` or by the start of their title; names with spaces work without
quotes (`mv Paint list /Paint ideas`). Notes are edited as markdown-ish text (`**bold**`, `*italic*`,
`~~strike~~`, `_underline_`, `# heading`, `- bullet`, `[text](url)`). Without `$EDITOR`: nano, then vi
(Windows: Notepad, then `code --wait`). Images open in the desktop viewer (`wslview` in WSL) or, over SSH,
draw inline: iTerm2/WezTerm and kitty/Ghostty natively, other terminals (and anything inside tmux or Windows
Terminal) as truecolor half-blocks.

**Importing a folder tree.** `zboard import <folder>` turns a folder into a board on the current board (or
`--into <board>`), and every folder inside it into a board inside that one, as deep as it goes. Pictures
become image cards; PDFs, videos and any other file become file cards; `.txt`/`.md` files become notes.
Unfinished Chrome downloads (`.crdownload`), hidden files and `desktop.ini`/`Thumbs.db` are skipped. Files go
up in resumable pieces, so big videos work up to `MAX_UPLOAD_MB`. A folder may hold a `post.json`:

```json
{ "title": "Board title (instead of the folder name)", "date": "2024-03-02",
  "url": "https://example.com/the/post", "description": "Markdown-ish text",
  "links": [{ "url": "https://vimeo.com/123", "title": "Streamed video" }] }
```

which adds a note (title, date, description) and link cards for `url` and `links`. Running the same import
again only adds what's missing: a board remembers the folder it came from (so two posts with the same title
stay two boards), and files are matched by name and size. Links in `post.json` that aren't http(s) are left
out with a warning. A board with pictures that has never had a cover gets one: its `cover.*` picture, else
its first picture by name (`--no-cover` skips this; a cover chosen or reset in the app is kept). `--dry-run` shows what
would be added without changing anything. From WSL, point it at the Windows folder through `/mnt/c`:
`zboard import /mnt/c/Users/<you>/Downloads/Chewie` (quote paths with spaces). Ctrl-C stops it cleanly, also inside
the `zboard` shell; run it again to finish. Files over the server's `MAX_UPLOAD_MB` are listed and left out.

## Google Drive backup (one-time setup)

ZBoard backs up to your own Google Drive with your own Google Cloud project, so no third party sees the data.
It only uses the `drive.file` scope: it can see the files it created (the `ZBoard Backup` folder) and nothing else.

1. Go to <https://console.cloud.google.com/>, create a project (e.g. "ZBoard").
2. **APIs & Services → Library** → enable **Google Drive API**.
3. **APIs & Services → OAuth consent screen**: User type **External**, fill in the app name and your email.
   Add the scope `.../auth/drive.file`. Add yourself as a test user.
4. **Publish the app** (OAuth consent screen → *Publishing status* → **In production**).
   While it is in *Testing*, Google expires the sign-in after 7 days and backups stop.
   An unverified app in production is fine for personal use: Google shows a warning screen once when you connect.
5. **APIs & Services → Credentials → Create credentials → OAuth client ID**, application type
   **TVs and Limited Input devices**. Copy the client ID and secret.
6. Put them in `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, optional `GOOGLE_BACKUP_PASSPHRASE`) and restart.
7. In ZBoard open **Menu → Backup & Restore → Connect Google Drive**. Open the address shown
   (google.com/device) on any device, enter the code and approve.

What happens then:

- Each original file is uploaded once into `ZBoard Backup/files/`, streamed from disk in 8 MB pieces (encrypted on
  the way if a passphrase is set), so files of any size work and a dropped connection carries on where it stopped.
- A database snapshot is uploaded to `ZBoard Backup/snapshots/` 1–2 minutes after edits stop, and with every
  full backup (the same snapshot the local backup just saved). The last 30 snapshots are kept.
- **Restore** (Menu → Backup & Restore → Restore from Drive) downloads the newest snapshot and every original it needs and
  replaces this server's data. To move to a new machine: start ZBoard with an empty `data/`, connect the same
  Google account, press Restore. An empty server never uploads a snapshot by itself, so it can't overwrite your backup.

## Backup and restore

- **Full backup, every N days** (**Menu → Backup & Restore → Back up every**, 1–30 days, default 1): first a
  consistent snapshot of the database (`VACUUM INTO`) in `BACKUP_DIR/db/`, the last `BACKUP_KEEP` kept, plus a
  copy of every new original image in `BACKUP_DIR/files/`; then, if Google Drive is connected, that same snapshot
  and any new originals go to Drive. ZBoard checks at start-up and every hour whether one is due, so a backup
  missed while the PC was off runs as soon as ZBoard is up again. A failed local part doesn't stop the Drive part.
  **Back up now** runs one immediately.
- **Restore from a local backup**: stop ZBoard, then

  ```bash
  cp backup/db/zboard-<date>.db data/zboard.db && rm -f data/zboard.db-wal data/zboard.db-shm
  cp -n backup/files/* data/files/
  ./start.sh
  ```

  Thumbnails are rebuilt on start-up.
- **Restore from Google Drive**: see above.
- **Unused files**: deleting a card keeps its picture or file (undo and older backups may need it). A monthly
  check (`CLEANUP_CRON`) removes it everywhere (original, previews, local backup, Google Drive) once
  nothing has used it for `CLEANUP_AFTER_DAYS` and every kept backup is newer than that, so a backup you can
  still restore never misses a file. **Menu → Backup & Restore → Unused files** shows what is waiting, runs the check now, and **Clean up now…** removes them at once after reading every kept backup.
- **Export**: Menu → Export gives a zip of a board (or everything) with a `board.json` and the original files.

## Docker

```bash
cp .env.example .env      # set APP_PASSWORD
docker compose up -d --build
docker exec -it zboard zboard ls    # the CLI is inside the image
```

Data and backups are in named volumes (`zboard-data`, `zboard-backup`). On Docker Desktop keep it that way:
bind-mounting a `C:\` folder is slow and breaks SQLite locking. On Linux, set `DATA_PATH` and `BACKUP_PATH`
in `.env` to real disk folders (owned by uid 1000, the container's `node` user).

**Update by itself after every merge to `main`** (Linux with systemd): run `scripts/docker-server/setup.sh`
from the checkout. GitHub Actions (`.github/workflows/image.yml`) builds each merge, checks that it starts and
waits for your approval (repo **Settings → Environments → production**), then releases it as
`ghcr.io/endiluong/zboard:sha-<commit>`. A timer on the server looks at `main` every minute and
pulls the new image once it is there. If the build failed there is no image, so nothing changes; if the new
version doesn't answer, the previous image is started again and that commit is skipped until `main` moves on,
or until you run `zboard-deploy --force`. The server only pulls, so it needs no runner, token or open port.
Pushing a tag such as `v1.3.0` also saves that commit as `ghcr.io/endiluong/zboard:1.3.0`.
Logs: `journalctl -u zboard-deploy`. Undo with `scripts/docker-server/setup.sh --uninstall`.

## Moving to the Linux mini PC

1. Mount the data and backup disks; set `DATA_PATH` and `BACKUP_PATH` in `.env`.
2. `docker compose up -d --build`, then `scripts/docker-server/setup.sh` for automatic updates
3. `tailscale serve --bg 3000` and `sudo tailscale up --ssh`
4. Install the PWA on the phone from the new ts.net address; update the extension's server address
   (the token moves with the data).
5. Bring the data over: Google Drive restore onto the empty server, or copy `data/` while both servers are stopped.

## Development

```bash
cd server && npm install && APP_PASSWORD=dev npm start      # API on :3000
npm install && npm run dev -w web                             # Vite on :5173, proxies /api and /files
```

`web/` is an npm workspace: install at the root, one `package-lock.json`. `server/` and `e2e/` are installed on
their own. The board engine (pan, zoom, drag, resize, touch) has its own repo, `endiluong/zboard-engine`; ZBoard
installs its packages from `web/vendor/`, see [web/vendor/README.md](web/vendor/README.md).

Checks:

- `npm run check`: unit tests of the web app's saving and of what it draws when zoomed out.
- `node server/test/access.mjs`: passwords, roles, ownership and history, on its own servers from this checkout.
- `cd server && npm test`: that, then API checks with curl on a throwaway data dir (port 3999).
- `e2e/`: headless browser checks with an installed Edge (`npm install` in `e2e/`, run from Windows),
  against a server started with `APP_PASSWORD=testpw` and an empty data dir: `node e2e/step2.mjs` … `step26.mjs`;
  `step4` also needs `e2e/mock-google.mjs`. `bash e2e/step8.sh` checks the CLI.
- **Online demo** (`web/demo/`): `node demo/build.mjs` (in `web/`) builds the app into `web/dist-demo` with
  `server/src/db.js` running in a service worker on SQLite compiled to WebAssembly. Each visitor's boards and
  pictures stay in their own browser (IndexedDB). `node demo/test.mjs` checks that in-browser server, and
  `node e2e/step27-demo.mjs` checks the built demo in a browser. `.github/workflows/pages.yml` publishes it to
  GitHub Pages on every push to `main`.
- `./stress-test.sh 1000` makes a 1000-image board from your uploaded images; `./stress-test.sh --cleanup` removes it.

The screenshots in this README live in `docs/screenshots/`.

## Gotchas

- Work in the WSL filesystem (`~/zboard`), never under `/mnt/c` or a synced folder: slow, and SQLite locking breaks.
- Add the data folder to Windows Defender exclusions (`\\wsl$\Ubuntu\home\<you>\zboard\data`) so scans don't slow uploads.
- If port 3000 won't open, Windows may have reserved it: `netsh int ipv4 show excludedportrange protocol=tcp`.
- Express only serves a web build that exists at start-up: run `npm run build` in `web/` *before* restarting.
- Stop any old server before testing; a stale one on port 3000 serves old data. A second server on the same
  port exits with "Port 3000 is already in use".
- iPhone HEIC photos: the bundled image library can't decode HEIC and says so. Set the camera to
  **Most Compatible** (JPEG), or convert first.
- Google Drive stops after 7 days if the OAuth app is left in *Testing*: publish it.
- After **New token**, reconnect the extension and run `zboard login` (or rely on the token file).
- The phone app updates itself: a new build is picked up on the next load (close and reopen the home-screen app).
- `node:sqlite` needs Node 22.13+. Never install `better-sqlite3`.
