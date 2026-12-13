#!/usr/bin/env bash
# Step 36 checks: "zboard import <folder>" against a running server.
#   ZB_URL (default http://localhost:3200, the test server) and ZB_TOKEN (default: $DATA_DIR/cli-token).
# Makes a board "Import test <time>" on Home and leaves it there to look at.
set -u
[ -f ~/.nvm/nvm.sh ] && . ~/.nvm/nvm.sh >/dev/null
cd "$(dirname "$0")/.."
FAILS=0
check() { if [ "$1" = "$2" ]; then echo "PASS $3"; else echo "FAIL $3 (got '$1', want '$2')"; FAILS=$((FAILS+1)); fi; }
has() { if printf '%s' "$1" | grep -qF -- "$2"; then echo "PASS $3"; else echo "FAIL $3 (no '$2' in: $(printf '%s' "$1" | head -c 600))"; FAILS=$((FAILS+1)); fi; }

export ZBOARD_URL=${ZB_URL:-http://localhost:3200}
export ZBOARD_TOKEN=${ZB_TOKEN:-$(cat "${DATA_DIR:-/tmp/zb-test}/cli-token")}
export NO_COLOR=1
Z() { node cli/zboard.js "$@"; }
api() { curl -s -H "Authorization: Bearer $ZBOARD_TOKEN" "$ZBOARD_URL$1"; }
# board_id <title> [parent id]: the one board with that title (under that parent)
board_id() { api /api/boards | node -e "const [t,p]=process.argv.slice(1);const b=JSON.parse(require('fs').readFileSync(0)).boards.filter(b=>b.title===t&&(!p||b.parent_id===p));console.log(b.length===1?b[0].id:'count:'+b.length)" "$1" "${2:-}"; }
# "type:name" for every card on a board, sorted
cards() { api "/api/boards/$1?files=1" | node -e "
const d=JSON.parse(require('fs').readFileSync(0));
console.log(d.cards.map(c=>c.type+':'+(c.type==='board'?c.child.title:c.type==='link'?c.data.url:c.type==='note'?c.data.html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,40):(d.files[c.data.fileId]||{}).name+'/'+(d.files[c.data.fileId]||{}).size)).sort().join('\n'))"; }

# cover <board id>: "kind:file name" of the board's cover ("unset" when it never had one, "none" when reset)
cover() { api "/api/boards/$1" | node -e "
const d=JSON.parse(require('fs').readFileSync(0));const c=d.board.data.cover;
if(c===undefined)console.log('unset');else if(!c||!c.kind)console.log('none');
else if(c.kind!=='image')console.log(c.kind);
else{const f=d.cards.map(x=>x.data&&x.data.fileId).includes(c.fileId);console.log('image:'+c.fileId+(f?'':' (not on board)'))}"; }
# name_of <file id>
name_of() { api "/api/files/$1/info" | node -e "console.log(JSON.parse(require('fs').readFileSync(0)).file.name)"; }

TOP="Import test $(date +%s)"
SRC=$(mktemp -d)
trap 'rm -rf "$SRC"' EXIT
mkdir -p "$SRC/$TOP/post-a" "$SRC/$TOP/Plain folder/Deeper"
node -e "
const fs=require('fs'),p=process.argv[1];
// 2x2 PNG
fs.writeFileSync(p+'/post-a/pic.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==','base64'));
fs.writeFileSync(p+'/post-a/guide.pdf','%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
fs.writeFileSync(p+'/post-a/clip.mp4',Buffer.alloc(1000,1));
fs.writeFileSync(p+'/post-a/big.zip',require('crypto').randomBytes(11*1024*1024+123)); // 3 pieces
fs.writeFileSync(p+'/post-a/video.mp4.crdownload','half');
fs.writeFileSync(p+'/post-a/desktop.ini','x');
fs.writeFileSync(p+'/post-a/post.json',JSON.stringify({title:'Post A title',date:'2024-03-02',url:'https://example.com/posts/a',description:'Line with **bold**',links:[{url:'https://vimeo.com/1',title:'Stream'},'https://youtu.be/x']}));
fs.writeFileSync(p+'/Plain folder/notes.txt','Some *notes*');
fs.writeFileSync(p+'/Plain folder/Deeper/pic2.png',fs.readFileSync(p+'/post-a/pic.png'));
" "$SRC/$TOP"

before=$(api /api/boards | node -e "console.log(JSON.parse(require('fs').readFileSync(0)).boards.length)")
out=$(Z import "$SRC/$TOP" --dry-run --no-previews)
has "$out" "Would add 4 boards, 10 cards. Nothing was changed." "dry run counts boards and cards"
has "$out" "+ big.zip 11.0 MB" "dry run lists files with sizes"
check "$(api /api/boards | node -e "console.log(JSON.parse(require('fs').readFileSync(0)).boards.length)")" "$before" "dry run changes nothing"

out=$(Z import "$SRC/$TOP" --no-previews); code=$?
check "$code" "0" "import exits 0"
has "$out" "Added 4 boards, 10 cards" "import reports what it added"
TOPID=$(board_id "$TOP"); A=$(board_id "Post A title" "$TOPID"); P=$(board_id "Plain folder" "$TOPID"); D=$(board_id "Deeper" "$P")
check "$(cards "$TOPID")" "board:Plain folder
board:Post A title" "folders become boards; post.json title names the board"
check "$(cards "$A")" "file:big.zip/11534459
file:clip.mp4/1000
file:guide.pdf/$(stat -c %s "$SRC/$TOP/post-a/guide.pdf")
image:pic.png/$(stat -c %s "$SRC/$TOP/post-a/pic.png")
link:https://example.com/posts/a
link:https://vimeo.com/1
link:https://youtu.be/x
note:Post A title 2024-03-02 Line with bold" "post board: note, links, image, PDF/video/other as files; partial downloads skipped"
check "$(cards "$P")" "board:Deeper
note:Some notes" "txt becomes a note; nested folder becomes a board"
check "$(cards "$D" | sed 's#/.*##')" "image:pic2.png" "deeper folder gets its image"
check "$(api /api/uploads | node -e "console.log(JSON.parse(require('fs').readFileSync(0)).uploads.length)")" "0" "no unfinished uploads left behind"

# Covers: a board with pictures gets its first one as its cover; a board without pictures gets none.
has "$out" "2 covers" "import reports the covers it set"
has "$out" "cover: pic.png" "import names the cover picture"
check "$(name_of "$(cover "$A" | sed 's/^image://')")" "pic.png" "post board's cover is its picture"
check "$(name_of "$(cover "$D" | sed 's/^image://')")" "pic2.png" "deeper board's cover is its picture"
check "$(cover "$TOPID")" "unset" "a board with no pictures gets no cover"
check "$(cover "$P")" "unset" "a board with only a note gets no cover"

out=$(Z import "$SRC/$TOP" --no-previews)
has "$out" "Added 0 boards, 0 cards, 5 files already there." "second run adds nothing"
cp "$SRC/$TOP/post-a/pic.png" "$SRC/$TOP/post-a/pic-new.png"
out=$(Z import "$SRC/$TOP" --no-previews)
has "$out" "Added 0 boards, 1 card" "a new file is the only thing added"
has "$(cards "$A")" "image:pic-new.png" "new file is on the post board"

# A cover reset in the app (null) is kept on a re-run; a new picture never replaces a cover.
curl -s -X PATCH -H "Authorization: Bearer $ZBOARD_TOKEN" -H 'content-type: application/json' -d '{"data":{"cover":null}}' "$ZBOARD_URL/api/boards/$D" >/dev/null
Acover=$(cover "$A")
Z import "$SRC/$TOP" --no-previews >/dev/null
check "$(cover "$D")" "none" "a cover reset in the app stays reset on a re-run"
check "$(cover "$A")" "$Acover" "a re-run keeps the cover a board already has"

# cover.* wins over the first picture by name; --no-cover sets none; the dry run names the cover.
mkdir -p "$SRC/Covers/p" "$SRC/Covers/q"
for n in a.png b.png Cover.png; do cp "$SRC/$TOP/post-a/pic.png" "$SRC/Covers/p/$n"; done
cp "$SRC/$TOP/post-a/pic.png" "$SRC/Covers/q/a.png"
CV="Covers $TOP"; Z "new board $CV" >/dev/null; CVID=$(board_id "$CV")
has "$(Z import "$SRC/Covers" --into "$CV" -n)" "cover: Cover.png" "dry run names the cover it would set"
Z import "$SRC/Covers" --into "$CV" --no-previews --no-cover >/dev/null
CP=$(board_id p "$(board_id Covers "$CVID")"); CQ=$(board_id q "$(board_id Covers "$CVID")")
check "$(cover "$CP")" "unset" "--no-cover sets no cover"
Z import "$SRC/Covers" --into "$CV" --no-previews >/dev/null
check "$(name_of "$(cover "$CP" | sed 's/^image://')")" "Cover.png" "a cover.* picture is the cover"
check "$(name_of "$(cover "$CQ" | sed 's/^image://')")" "a.png" "else the first picture is"

# --into: same tree under another board
Z "new board Into $TOP" >/dev/null
out=$(Z import "$SRC/$TOP" --into "Into $TOP" --no-previews)
has "$out" "Importing $SRC/$TOP into /Home/Into $TOP" "--into names the target"
check "$(cards "$(board_id "Into $TOP")")" "board:$TOP" "--into puts the folder's board there"

# Two posts with the same title stay two boards, also on a re-run.
mkdir -p "$SRC/Dupes/p1" "$SRC/Dupes/p2" "$SRC/Dupes/alpha" "$SRC/Dupes/Alpha"
echo '{"title":"WIP","date":"2024-01-01","description":"first"}' > "$SRC/Dupes/p1/post.json"
echo '{"title":"WIP","date":"2024-01-02","description":"second"}' > "$SRC/Dupes/p2/post.json"
echo a > "$SRC/Dupes/alpha/a.txt"; echo b > "$SRC/Dupes/Alpha/b.txt"
DUP="Dupes $TOP"; Z "new board $DUP" >/dev/null; DUPID=$(board_id "$DUP")
Z import "$SRC/Dupes" --into "$DUP" --no-previews >/dev/null
DID=$(board_id Dupes "$DUPID")
check "$(cards "$DID")" "board:Alpha
board:WIP
board:WIP
board:alpha" "same titles: one board per folder"
both=$(for id in $(api /api/boards | node -e "const p=process.argv[1];for(const b of JSON.parse(require('fs').readFileSync(0)).boards)if(b.parent_id===p)console.log(b.id)" "$DID"); do cards "$id"; done | LC_ALL=C sort | tr '\n' '|')
check "$both" "note:WIP 2024-01-01 first|note:WIP 2024-01-02 second|note:a|note:b|" "same titles: each board has its own post"
has "$(Z import "$SRC/Dupes" --into "$DUP" --no-previews)" "Added 0 boards, 0 cards" "same titles: re-run adds nothing"

# A bad link in post.json is left out with a warning; the import goes on.
mkdir -p "$SRC/Bad/p"; echo '{"title":"Bad link","url":"https://exa mple.com/x","links":["javascript:alert(1)","https://ok.example.com/y"]}' > "$SRC/Bad/p/post.json"
out=$(Z import "$SRC/Bad" --into "$DUP" --no-previews 2>&1); code=$?
check "$code" "0" "bad link: import still succeeds"
has "$out" "is not an http(s) link, left out" "bad link: warned"
check "$(cards "$(board_id "Bad link" "$(board_id Bad "$DUPID")")")" "link:https://ok.example.com/y" "bad link: the good link still added"

# Paths with quotes, semicolons, backslashes and double spaces, given as one shell argument.
ODD="$SRC/it's;a  b\\c"; mkdir -p "$ODD/inner"; echo x > "$ODD/inner/n.txt"
has "$(Z import "$ODD" --into "$DUP" --no-previews 2>&1)" "Added 2 boards, 1 card" "odd characters in the folder path"

# A very long title doesn't make a new board on every run.
LONG=$(printf 'L%.0s' $(seq 1 600)); mkdir -p "$SRC/Long/p"; echo "{\"title\":\"$LONG\"}" > "$SRC/Long/p/post.json"
Z import "$SRC/Long" --into "$DUP" --no-previews >/dev/null
has "$(Z import "$SRC/Long" --into "$DUP" --no-previews)" "Added 0 boards, 0 cards" "long title: re-run adds nothing"

# Ctrl-C during an upload leaves nothing half-sent on the server.
mkdir -p "$SRC/Stop/p"; head -c $((40*1024*1024)) /dev/urandom > "$SRC/Stop/p/huge.zip"
node cli/zboard.js import "$SRC/Stop" --into "$DUP" --no-previews >/dev/null 2>&1 & pid=$!
for i in $(seq 1 50); do [ "$(api /api/uploads | node -e "console.log(JSON.parse(require('fs').readFileSync(0)).uploads.length)")" != 0 ] && break; sleep 0.1; done
kill -INT $pid; wait $pid; code=$?
check "$code" "130" "Ctrl-C stops the import"
check "$(api /api/uploads | node -e "console.log(JSON.parse(require('fs').readFileSync(0)).uploads.length)")" "0" "Ctrl-C: no unfinished upload left behind"

# Ctrl-C inside the interactive zboard shell stops the import and leaves the shell running.
mkdir -p "$SRC/Stop2/p"; head -c $((40*1024*1024)) /dev/urandom > "$SRC/Stop2/p/huge2.zip"
cat > "$SRC/ctrlc_shell.py" <<'PY'
import os, pty, sys, time, json, urllib.request
url, token, cmd = sys.argv[1], sys.argv[2], sys.argv[3]
def uploads():
    r = urllib.request.Request(url + '/api/uploads', headers={'Authorization': 'Bearer ' + token})
    return len(json.load(urllib.request.urlopen(r))['uploads'])
pid, fd = pty.fork()
if pid == 0:
    os.execvp('node', ['node', 'cli/zboard.js'])
out = b''
def read(t):
    global out
    end = time.time() + t
    while time.time() < end:
        import select
        r, _, _ = select.select([fd], [], [], 0.1)
        if r:
            try: out += os.read(fd, 65536)
            except OSError: return
time.sleep(1); read(1)
os.write(fd, (cmd + '\r').encode())
for _ in range(100):
    read(0.1)
    if uploads(): break
os.write(fd, b'\x03')
read(4)
os.write(fd, b'pwd\r'); read(2)
print('UPLOADS', uploads())
print(out.decode(errors='replace').replace('\r', ''))
os.write(fd, b'\x04'); read(1)
PY
out=$(python3 -I "$SRC/ctrlc_shell.py" "$ZBOARD_URL" "$ZBOARD_TOKEN" "import '$SRC/Stop2' --into '$DUP' --no-previews")
has "$out" "Stopped." "Ctrl-C in the shell stops the import"
has "$out" "UPLOADS 0" "Ctrl-C in the shell: no unfinished upload left behind"
check "$(printf '%s\n' "$out" | sed -n '/Stopped/,$p' | grep -cx '/Home')" "1" "the shell keeps running after Ctrl-C (pwd answers /Home)"

# Over the upload limit: left out, said so (dry run and real run); empty files are mentioned.
mkdir -p "$SRC/Limits/p"; : > "$SRC/Limits/p/empty.png"
has "$(Z import "$SRC/Limits" --into "$DUP" -n)" "empty file, left out" "empty files are mentioned"
LIMIT=$(api /api/me | node -e "console.log(JSON.parse(require('fs').readFileSync(0)).max_upload_mb||0)")
if [ "$LIMIT" -gt 0 ] && [ "$LIMIT" -le 200 ]; then
  head -c $((LIMIT*1024*1024+1)) /dev/zero > "$SRC/Limits/p/over.zip"
  out=$(Z import "$SRC/Limits" --into "$DUP" -n)
  has "$out" "over.zip" "over the limit: named in the dry run"
  has "$out" "larger than the server's upload limit" "over the limit: said so"
  has "$out" "Would add 2 boards, 0 cards. Nothing was changed." "-n after --into is the dry run (nothing would be added for the too-big file)"
  Z import "$SRC/Limits" --into "$DUP" --no-previews >/dev/null 2>&1
  check "$(cards "$(board_id p "$(board_id Limits "$DUPID")")")" "" "over the limit: not uploaded"
  rm "$SRC/Limits/p/over.zip"
else
  echo "SKIP upload limit checks (server limit ${LIMIT} MB)"
fi
before=$(api /api/boards | node -e "console.log(JSON.parse(require('fs').readFileSync(0)).boards.length)")
Z import "$SRC/Limits" --into "$DUP" -n >/dev/null
mkdir -p "$SRC/Semi/x"; echo s > "$SRC/Semi/x/s.txt"
out=$(Z import "$SRC/Semi" --into "$DUP" --no-previews \; pwd)
has "$out" "Added 2 boards, 1 card" "a bare ; ends the import command (import ran)"
check "$(printf '%s' "$out" | tail -1)" "/Home" "a bare ; ends the import command (pwd ran after it)"

out=$(Z import "$SRC/nope" 2>&1); code=$?
check "$code" "1" "missing folder fails"
has "$out" "No such folder" "missing folder says so"

[ "$FAILS" = 0 ] && echo "ALL PASS" || echo "$FAILS FAILED"
[ "$FAILS" = 0 ]
