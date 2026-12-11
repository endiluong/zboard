// Zeview preload for ZBoard's e2e scripts in WSL: headless Chromium in WSL never fires
// requestAnimationFrame with its default GPU path, so every Playwright click waits forever for
// "stable". Adding --disable-gpu --disable-software-rasterizer fixes it. The repo's e2e/lib.mjs
// can't pass launch args, so this wraps launch() in the module it loads (PW must point at it).
// Also used on CI, where it drops the msedge channel (no Edge on the runner).
//   PW=<checkout>/e2e/node_modules/playwright-core node --require <this file> e2e/stepNN.mjs
const pw = require(process.env.PW);
const ARGS = ['--disable-gpu', '--disable-software-rasterizer'];
const add = (o = {}) => ({ ...o, channel: o.channel === 'msedge' ? undefined : o.channel, args: [...(o.args || []), ...ARGS] });
for (const name of ['launch', 'launchPersistentContext']) {
  const orig = pw.chromium[name].bind(pw.chromium);
  pw.chromium[name] = name === 'launch' ? (o) => orig(add(o)) : (dir, o) => orig(dir, add(o));
}
