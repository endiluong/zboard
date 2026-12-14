#!/usr/bin/env bash
# Files over 2 GB: `zboard upload` sends one through the resumable pieces, the Drive backup streams it up
# encrypted in 8 MB pieces (ZBE2, check code at the end) through a flaky Drive (e2e/mock-google.mjs with
# MOCK_FLAKY: a lost piece and a half-kept piece per upload), and Restore on an empty server streams it
# back byte for byte. Also: an older ZBE1 backup still restores, and a wrong passphrase leaves nothing.
# Needs ~7 GB free disk and ~5 GB RAM (the mock keeps Drive in memory). Throwaway servers on :3200/:3201.
set -euo pipefail
. ~/.nvm/nvm.sh >/dev/null
cd "$(dirname "$0")/.."
D=$(mktemp -d)
BIG_MB=${BIG_MB:-2200}
fuser -k 3200/tcp 3201/tcp 4556/tcp 2>/dev/null || true
MOCK_PORT=4556 MOCK_FLAKY=1 node --max-old-space-size=8192 ../e2e/mock-google.mjs >$D/mock.log 2>&1 &
MOCK=$!
server() { # port datadir passphrase
  APP_PASSWORD=testpw PORT=$1 DATA_DIR=$2 BACKUP_DIR=$2-bk BACKUP_AUTO=off MAX_UPLOAD_MB=4096 \
    GOOGLE_CLIENT_ID=test-id GOOGLE_CLIENT_SECRET=test-secret GOOGLE_BACKUP_PASSPHRASE=$3 \
    GOOGLE_OAUTH_BASE=http://localhost:4556 GOOGLE_API_BASE=http://localhost:4556 \
    node --disable-warning=ExperimentalWarning src/index.js >>$2.log 2>&1 &
  echo $!
}
PIDS="$MOCK"
trap 'kill $PIDS 2>/dev/null; rm -rf $D' EXIT
up() { for i in $(seq 1 80); do curl -s -o /dev/null localhost:$1/ && return; sleep 0.25; done; }
fail() { echo "FAIL - $1"; tail -5 $D/a.log $D/b.log $D/c.log 2>/dev/null; exit 1; }
ok() { echo "ok - $1"; }
connect() { # port token
  curl -s -X POST -H "Authorization: Bearer $2" localhost:$1/api/drive/connect >/dev/null
  for i in $(seq 1 40); do curl -s -H "Authorization: Bearer $2" localhost:$1/api/drive | grep -q '"connected":true' && return; sleep 0.5; done
  fail "connect on :$1"
}

A=$(server 3200 $D/a test-passphrase); PIDS="$PIDS $A"; up 3200
TA=$(cat $D/a/cli-token)

# A big file of varied bytes (a random megabyte repeated, each copy stamped with its number), and a picture.
node -e '
  const fs = require("fs"), crypto = require("crypto");
  const mb = crypto.randomBytes(1 << 20), fd = fs.openSync(process.argv[1], "w");
  for (let i = 0; i < +process.argv[2]; i++) { mb.writeUInt32BE(i, 0); fs.writeSync(fd, mb); }
  fs.writeSync(fd, Buffer.from("odd tail")); fs.closeSync(fd);' $D/big.mp4 $BIG_MB
node -e 'require("sharp")({create:{width:300,height:200,channels:3,background:"#c63"}}).png().toFile(process.argv[1])' $D/pic.png
BIG_SUM=$(sha256sum $D/big.mp4 | cut -d' ' -f1)
PIC_SUM=$(sha256sum $D/pic.png | cut -d' ' -f1)
BIG_SIZE=$(stat -c %s $D/big.mp4)

# 1. The CLI sends the big file in resumable pieces (it used to read it whole and fail over 2 GB).
out=$(DATA_DIR=$D/a PORT=3200 XDG_CONFIG_HOME=$D/cfg NO_COLOR=1 node ../cli/zboard.js upload $D/big.mp4 $D/pic.png 2>&1) || fail "zboard upload: $out"
echo "$out" | grep -q "Uploaded 2" && ok "zboard upload: a $(($BIG_SIZE / 1024 / 1024)) MB file and a picture" || fail "zboard upload: $out"
FILES=$(curl -s -H "Authorization: Bearer $TA" localhost:3200/api/boards/root | node -e 'const d=JSON.parse(require("fs").readFileSync(0));console.log(d.cards.length)')
[ "$FILES" = 2 ] && ok "two cards on Home" || fail "cards on Home: $FILES"
[ "$(sha256sum $D/a/files/*.mp4 | cut -d' ' -f1)" = "$BIG_SUM" ] && ok "the server's copy matches byte for byte" || fail "server copy differs"

# 2. Back up to a flaky Drive: streamed in pieces, encrypted, nothing held whole in memory.
connect 3200 $TA
r=$(curl -s -X POST -H "Authorization: Bearer $TA" localhost:3200/api/drive/sync)
echo "$r" | grep -q '"last_copied":2' && ok "Drive backup copies both files (2 GB+ included)" || fail "sync: $r"
RSS=$(awk "/VmHWM/{print \$2}" /proc/$A/status)
[ "$RSS" -lt 1000000 ] && ok "server memory peak stays small during upload and backup (${RSS} KB)" || fail "server RSS $RSS KB"
curl -s localhost:4556/__state >$D/state
node - $D/state $BIG_SIZE <<'JS' || exit 1
const s = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const size = +process.argv[3];
const ok = (c, m, x = '') => { console.log((c ? 'ok - ' : 'FAIL - ') + m + (c ? '' : ' ' + x)); if (!c) process.exitCode = 1; };
const big = s.files.find((f) => f.name.endsWith('.mp4.enc'));
ok(big && big.size === size + 48 && big.head === 'ZBE2', 'on Drive it is one encrypted file (ZBE2, 48 bytes larger)', JSON.stringify(s.files));
ok(s.snapshots.every((x) => x.head === 'ZBE2'), 'the snapshot is ZBE2 too', JSON.stringify(s.snapshots));
const ses = s.sessions.find((x) => x.name.endsWith('.mp4.enc'));
ok(ses && ses.pieces >= Math.ceil((size + 48) / (8 << 20)) && ses.puts > ses.pieces, `sent in ${ses?.pieces} pieces, carrying on after a lost and a half-kept one (${ses?.puts} requests)`, JSON.stringify(ses));
JS

# 3. Plant the picture's copy in the older ZBE1 layout (check code before the data), as backups made it.
PIC_NAME=$(node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log(s.files.find(f=>f.name.endsWith(".png.enc")).name)' $D/state)
curl -s "localhost:4556/__file?name=$PIC_NAME" -o $D/pic.zbe2
node -e '
  const fs = require("fs"), crypto = require("crypto");
  const b = fs.readFileSync(process.argv[1]), pass = "test-passphrase";
  const key = crypto.scryptSync(pass, b.subarray(4, 20), 32);
  const d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(20, 32));
  d.setAuthTag(b.subarray(b.length - 16));
  const plain = Buffer.concat([d.update(b.subarray(32, b.length - 16)), d.final()]);
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  fs.writeFileSync(process.argv[2], Buffer.concat([Buffer.from("ZBE1"), b.subarray(4, 20), iv, c.getAuthTag(), body]));' $D/pic.zbe2 $D/pic.zbe1
curl -s -X POST --data-binary @$D/pic.zbe1 "localhost:4556/__file?name=$PIC_NAME" >/dev/null && ok "the picture's Drive copy is now in the old ZBE1 layout"
kill $A; PIDS="$MOCK"

# 4. A wrong passphrase: restore refuses and leaves no half-written file.
C=$(server 3201 $D/c wrong-passphrase); PIDS="$PIDS $C"; up 3201
TC=$(cat $D/c/cli-token)
connect 3201 $TC
r=$(curl -s -X POST -H "Authorization: Bearer $TC" localhost:3201/api/drive/restore)
echo "$r" | grep -q 'Wrong backup passphrase' && ok "wrong passphrase: restore refuses" || fail "wrong passphrase restore: $r"
[ -z "$(ls $D/c/files $D/c/tmp 2>/dev/null | grep -E '\.(part|mp4|png)$' || true)" ] && ok "and leaves no partial files" || fail "leftovers: $(ls $D/c/files $D/c/tmp)"
kill $C; PIDS="$MOCK"

# 5. Restore on an empty server: the big file streams back to disk, the ZBE1 picture still opens.
B=$(server 3201 $D/b test-passphrase); PIDS="$PIDS $B"; up 3201
TB=$(cat $D/b/cli-token)
connect 3201 $TB
r=$(curl -s -X POST -H "Authorization: Bearer $TB" localhost:3201/api/drive/restore)
echo "$r" | grep -q '"files_fetched":2' && ok "restore downloads both files" || fail "restore: $r"
RSS=$(awk "/VmHWM/{print \$2}" /proc/$B/status)
[ "$RSS" -lt 1000000 ] && ok "server memory peak stays small during the restore (${RSS} KB)" || fail "restore RSS $RSS KB"
[ "$(sha256sum $D/b/files/*.mp4 | cut -d' ' -f1)" = "$BIG_SUM" ] && ok "the restored big file matches byte for byte" || fail "restored big file differs"
[ "$(sha256sum $D/b/files/*.png | cut -d' ' -f1)" = "$PIC_SUM" ] && ok "the picture from the old ZBE1 backup matches too" || fail "restored picture differs"
