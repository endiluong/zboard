// Films every action of the board, for the how-to window and Help (web/src/HowTo.jsx) and for web pages.
//   PW=<playwright-core> ZB_URL=<an empty test server> node e2e/howto/record.mjs <folder> [names]     HOW=mouse,touch
// Needs ffmpeg. The pictures on the boards are in art/: put others there under the same names to film with those.
// zboard-multi has the same stage.mjs and scenes.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { api, BASE, launch, login, upload } from '../lib.mjs';
import { makeGuide, SCENES } from './scenes.mjs';
import { stage } from './stage.mjs';

const [out, ...names] = process.argv.slice(2);
const browser = await launch();
const art = new URL('./art/', import.meta.url);
const files = {};
for (const f of fs.readdirSync(art).filter((n) => n.endsWith('.jpg'))) files[f] = await upload(f, 'image/jpeg', fs.readFileSync(new URL(f, art)));
files.guide = await upload('NMM guide.pdf', 'application/pdf', await makeGuide(browser, art, 'en'));

for (const how of process.env.HOW?.split(',') ?? ['mouse', 'touch']) {
  const folder = path.join(out, how);
  fs.mkdirSync(folder, { recursive: true });
  const { page, context } = await login(browser, { width: 900, height: 640 }, { deviceScaleFactor: 2, ...(how === 'touch' && { hasTouch: true, isMobile: true }) });
  await context.addInitScript(() => localStorage.setItem('zb:howto', 'all'));
  const s = await stage(
    {
      page, files,
      lang: 'en',
      tr: (english) => english,
      addBoard: async (title) => (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', x: 0, y: 0, title }] })).cards[0].data.boardId,
      addCards: async (board, cards) => (await api('POST', `/api/boards/${board}/cards`, { cards })).cards,
      addArrow: (board, arrow) => api('POST', `/api/boards/${board}/arrows`, arrow),
      inside: (card) => card.data.boardId,
      save: async (board, clip) => {
        const form = new FormData();
        for (const [k, v] of Object.entries({ kind: clip.kind, board_id: board, text: clip.text, page_url: clip.page_url, page_title: clip.page_title })) if (v) form.append(k, v);
        if (clip.picture) form.append('file', new Blob([fs.readFileSync(new URL(clip.picture, art))], { type: 'image/jpeg' }), clip.picture);
        const r = await fetch(`${BASE}/api/clips`, { method: 'POST', headers: { cookie: api.cookie }, body: form });
        if (!r.ok) throw new Error(await r.text());
      },
      picture: (name) => ({ name, mimeType: 'image/jpeg', buffer: fs.readFileSync(new URL(name, art)) }),
      viewKey: (board) => `zb:view:${board}`,
      address: (board) => `${BASE}/#/b/${board}`,
    },
    { how, out: folder }
  );
  for (const name of names.length ? names : Object.keys(SCENES)) {
    if (!SCENES[name]) continue;
    try {
      await SCENES[name](s);
    } catch (e) {
      await page.screenshot({ path: path.join(folder, `${name}.failed.png`) });
      console.error(`${how} ${name}:`, e.message.split('\n').slice(0, 6).join('\n'));
      process.exitCode = 1;
    }
  }
  await s.done;
  await context.close();
}
await browser.close();
