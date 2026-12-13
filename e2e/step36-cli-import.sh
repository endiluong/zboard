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

out=$(Z import "$SRC/$TOP" --no-previews)
has "$out" "Added 0 boards, 0 cards, 5 files already there." "second run adds nothing"
cp "$SRC/$TOP/post-a/pic.png" "$SRC/$TOP/post-a/pic-new.png"
out=$(Z import "$SRC/$TOP" --no-previews)
has "$out" "Added 0 boards, 1 card" "a new file is the only thing added"
has "$(cards "$A")" "image:pic-new.png" "new file is on the post board"

# --into: same tree under another board
Z "new board Into $TOP" >/dev/null
out=$(Z import "$SRC/$TOP" --into "Into $TOP" --no-previews)
has "$out" "Importing $SRC/$TOP into /Home/Into $TOP" "--into names the target"
check "$(cards "$(board_id "Into $TOP")")" "board:$TOP" "--into puts the folder's board there"

out=$(Z import "$SRC/nope" 2>&1); code=$?
check "$code" "1" "missing folder fails"
has "$out" "No such folder" "missing folder says so"

[ "$FAILS" = 0 ] && echo "ALL PASS" || echo "$FAILS FAILED"
[ "$FAILS" = 0 ]
