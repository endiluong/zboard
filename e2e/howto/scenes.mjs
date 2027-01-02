// What each film shows. s: stage.mjs. The boards are about revising biology, like the first one on ZBoard Multi's home page; everything on them is made up.
import fs from 'node:fs';
import { wait } from './stage.mjs';

const note = (id, x, y, w, html, color, more) => ({ type: 'note', id, x, y, w, color, data: { html }, ...more });
const picture = (id, name, x, y, w, more) => ({ type: 'image', id, x, y, w, picture: `${name}.jpg`, data: {}, ...more });
const swatch = (id, x, y, w, hex, name, more) => ({ type: 'color', id, x, y, w, data: { hex, name }, ...more });
const EMPTY = { mouse: { x: 640, y: 505 }, touch: { x: 330, y: 80 } };
// What is in a card's own menu: with a mouse the right button, on a phone More in the bar.
const menu = async (s, card, english) => {
  if (s.touch) {
    await s.press(card);
    await s.press(s.button('More actions'));
  } else await s.press(card, { button: 'right' });
  await s.press(s.row(english), { rest: 800 });
};
const away = (s) => s.press(s.touch ? EMPTY.touch : EMPTY.mouse);

// A ring drawn by hand around a place on the screen.
const ring = ({ x, y }, rx, ry) => Array.from({ length: 34 }, (_, i) => ({ x: x + Math.cos(-2 + i * 0.2) * (rx + i * 0.12), y: y + Math.sin(-2 + i * 0.2) * (ry - i * 0.1) }));
const wave = (x, y, w, h) => Array.from({ length: 30 }, (_, i) => ({ x: x + (w * i) / 29, y: y + Math.sin(i / 2.6) * h }));
const pen = async (s, n) => {
  await s.press(s.page.locator('.draw-popwrap > button').first(), { rest: 300 });
  await s.press(s.page.locator('.draw-colors button').nth(n), { rest: 300 });
};

export const SCENES = {
  async add(s) {
    await s.board([picture('main', 'main', s.pick(30, 60), s.pick(0, 175), s.pick(300, 200))], { y: s.pick(30, 10) });
    const tool = s.page.locator('.tb-tools .tool').first();
    await s.film('add', async () => {
      if (s.touch) await s.press(tool, { rest: 500 });
      else await s.drag(tool, { x: 480, y: 170 }, { ms: 900 });
      await s.type(s.say('Gân lá dẫn nước đi khắp lá', 'Veins carry water to the whole leaf'));
      await wait(450);
      await away(s);
    });
  },
  async move(s) {
    await s.board([picture('main', 'main', 0, 0, s.pick(300, 180)), note('n', s.pick(400, 90), s.pick(310, 262), s.pick(230, 146), s.say('Gân chính dày nhất', 'The main vein is thickest'), 'yellow')]);
    await s.film('move', async () => {
      const from = await s.point(s.card('n'), 0.5, 0.5);
      await s.drag(from, { x: from.x + s.pick(-40, 104), y: from.y - s.pick(240, 180) }, { hold: 650, ms: 1100 });
    });
  },
  async resize(s) {
    await s.board([picture('wide', 'wide', 0, 0, s.pick(230, 150)), note('n', s.pick(450, 10), s.pick(20, 262), 180, s.say('Xem kỹ bó mạch', 'Look at the vein'), 'blue')]);
    await s.film('resize', async () => {
      await s.press(s.card('wide'));
      const p = await s.point(s.page.locator('[data-handle="resize"]').first());
      await s.drag(p, { x: p.x + s.pick(150, 100), y: p.y + s.pick(110, 74) }, { bow: 0, ms: 1100 });
      await away(s);
    });
  },
  async arrow(s) {
    await s.board([note('n', 0, s.pick(20, 6), s.pick(220, 180), s.say('Gân lá dẫn nước', 'Veins carry water'), 'yellow'), picture('main', 'main', s.pick(370, 120), s.pick(70, 110), s.pick(260, 180))]);
    await s.film('arrow', async () => {
      await s.press(s.card('n'));
      if (s.touch) {
        await s.press(s.button('Connect with an arrow'), { rest: 600 });
        await s.press(s.card('main'), { rest: 700 });
      } else {
        await s.drag(s.page.locator('[data-handle="arrow"]').first(), await s.point(s.card('main'), 0.3, 0.4), { ms: 1100 });
        await away(s);
      }
    });
  },
  async around(s) {
    const w = 210;
    const grid = [['main', 'wide', 'detail'], ['side', 'detail', 'main'], ['wide', 'main', 'side']];
    const cards = grid.flatMap((row, i) => row.map((name, j) => picture(`${i}${j}`, name, j * 250 + (i % 2) * 30, i * 300, w)));
    cards.push(note('a', -240, 40, 190, s.say('Chương 4: lá cây', 'Chapter 4: leaves'), 'blue'), note('b', 790, 60, 190, s.say('Hỏi cô câu 12', 'Ask about no. 12'), 'yellow'), note('c', -240, 420, 190, s.say('Vẽ lại lát cắt', 'Redraw the section'), 'pink'), note('d', 800, 520, 190, s.say('Đã ôn xong phần này', 'This part is done'), 'green'));
    const look = async () => {
      if (s.touch) {
        await s.drag({ x: 330, y: 330 }, { x: 80, y: 190 }, { ms: 750, bow: 0, rest: 600 });
        await s.pinch({ x: 180, y: 250 }, 330, 110, 1000);
        await s.pinch({ x: 180, y: 250 }, 120, 300, 1000);
        return;
      }
      await s.go({ x: 430, y: 300 });
      const wheel = async (dx, dy, n) => { for (let i = 0; i < n; i++) { const k = Math.sin(((i + 0.5) / n) * Math.PI) * 1.57; await s.page.mouse.wheel((dx / n) * k, (dy / n) * k); await wait(26); } await wait(450); };
      await wheel(260, 240, 26);
      await s.page.keyboard.down('Control');
      await wheel(0, 330, 26);
      await wheel(0, -330, 26);
      await s.page.keyboard.up('Control');
    };
    // Once without the camera: then the browser has every size of the pictures, and none is blank on the way.
    await s.board(cards, { y: 20 });
    await look();
    await s.board(cards, { y: 20 });
    await s.film('around', look, { light: true });
  },
  async arrange(s) {
    const w = s.pick(150, 104);
    const at = s.pick([[20, 30], [210, 0], [420, 60], [90, 235], [300, 250], [500, 262]], [[0, 0], [125, 30], [232, 4], [30, 170], [150, 190], [228, 160]]);
    await s.board(['main', 'wide', 'side', 'detail', 'main', 'wide'].map((name, i) => picture(`p${i}`, name, ...at[i], w)), { x: s.pick(100, 12) });
    await s.film('arrange', async () => {
      if (s.touch) {
        const p = { x: 60, y: 412 };
        await s.fingers('touchStart', [p]);
        await wait(800);
        await s.fingers('touchEnd', []);
        await wait(450);
        await s.press(s.row('Select all'));
      } else await s.drag({ x: 78, y: 62 }, { x: 775, y: 515 }, { bow: 0, ms: 900 });
      await s.press(s.button('Arrange'));
      await s.press(s.row('Tidy grid'), { rest: 900 });
      await away(s);
    });
  },
  async draw(s) {
    await s.board([picture('main', 'main', 0, 0, s.pick(270, 180))], { whole: !s.touch });
    await s.page.evaluate(() => localStorage.setItem('zb:ink', JSON.stringify({ c: '#23221f', s: 5 })));
    await s.film('draw', async () => {
      await s.press(s.button('Draw'), { rest: 550 });
      await pen(s, 7);
      if (s.touch) await s.stroke(wave(215, 200, 110, 14), 800);
      else await s.stroke(ring({ x: 560, y: 210 }, 110, 70), 1200);
      await s.stroke(s.pick([{ x: 440, y: 230 }, { x: 400, y: 225 }, { x: 350, y: 205 }, { x: 375, y: 190 }, { x: 350, y: 205 }, { x: 366, y: 232 }], [{ x: 268, y: 228 }, { x: 258, y: 265 }, { x: 215, y: 280 }, { x: 232, y: 262 }, { x: 215, y: 280 }, { x: 236, y: 296 }]), 700);
      if (!s.touch) await s.stroke(wave(500, 212, 120, 14), 700);
      await s.press(s.button('Save'), { rest: 700 });
    });
  },
  async picture(s) {
    await s.board([picture('wide', 'wide', s.pick(190, 45), 0, s.pick(350, 250))], { whole: !s.touch }); // red shows well on it
    await s.page.evaluate(() => localStorage.setItem('zb:ink', JSON.stringify({ c: '#ef4444', s: 7 })));
    await s.film('picture', async () => {
      await s.twice(s.card('wide'));
      await wait(900);
      await s.press(s.button('Draw on image', s.page.locator('.iv-bar')), { rest: 600 });
      const b = await s.page.locator('.iv-pic').last().boundingBox();
      await s.stroke(ring({ x: b.x + b.width * 0.25, y: b.y + b.height * 0.5 }, b.width * 0.18, b.height * 0.24), 1200);
      await s.press(s.button('Save'), { rest: 700 });
      await s.press(s.button('Close', s.page.locator('.iv-bar')), { rest: 700 });
    });
  },
  async pdf(s) {
    await s.board([{ type: 'file', id: 'pdf', x: s.pick(230, 60), y: 0, w: s.pick(260, 220), data: { fileId: s.files.guide.id } }], { whole: !s.touch });
    await s.page.evaluate(() => localStorage.setItem('zb:ink', JSON.stringify({ c: '#ef4444', s: 5 })));
    await wait(1500);
    await s.film('pdf', async () => {
      await s.twice(s.pick({ x: 420, y: 180 }, { x: 180, y: 160 }));
      await s.page.locator('.pdf-reader canvas').first().waitFor();
      await wait(1300);
      await s.press(s.button('Draw on the pages'), { rest: 600 });
      const title = await s.page.locator('.pdf-reader .react-pdf__Page').first().boundingBox();
      await s.stroke(wave(title.x + title.width * 0.09, title.y + title.width * 0.185, title.width * 0.5, 3), 700);
      await s.stroke(ring({ x: title.x + title.width * 0.29, y: title.y + title.width * 0.5 }, title.width * 0.16, title.width * 0.14), 1100);
      await s.press(s.button('Save'), { rest: 900 });
    });
  },
  async crop(s) {
    await s.board([picture('wide', 'wide', s.pick(170, 20), 20, s.pick(360, 290))], { whole: !s.touch });
    await s.film('crop', async () => {
      await s.press(s.card('wide'));
      await s.press(s.button('Edit image'), { rest: 700 });
      const corner = async (k, dx, dy) => { const p = await s.point(s.page.locator(`.img-edit [data-handle="${k}"]`)); await s.drag(p, { x: p.x + dx, y: p.y + dy }, { bow: 0, ms: 800, rest: 250 }); };
      await corner('nw', s.pick(80, 60), s.pick(50, 40));
      await corner('se', s.pick(-90, -55), s.pick(-40, -30));
      await s.press(s.page.locator('.img-edit-save'), { rest: 700 });
      await away(s);
    });
  },
  async files(s) {
    await s.board([note('n', s.pick(20, 10), 0, s.pick(230, 200), s.say('Hình cho bài lá cây', 'Pictures for the leaf lesson'), 'yellow')]);
    if (s.touch) {
      await s.film('files', async () => {
        const [chooser] = await Promise.all([s.page.waitForEvent('filechooser'), s.press(s.button('Image'))]);
        await chooser.setFiles([s.app.picture('main.jpg')]);
        await s.page.locator('.world .card-image img').first().waitFor();
        await wait(900);
      });
      return;
    }
    // Two files that are pulled in from a folder.
    await s.page.evaluate((src) => {
      const el = document.createElement('div');
      el.id = 'carried';
      el.style.cssText = 'position:fixed;left:14px;top:12px;z-index:99999;pointer-events:none;display:none';
      el.innerHTML = src.map((u, i) => `<img src="${u}" style="position:absolute;left:${i * 16}px;top:${i * 14}px;width:92px;height:72px;object-fit:cover;border-radius:5px;border:3px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,.3)">`).join('') + '<b style="position:absolute;left:104px;top:-8px;min-width:22px;height:22px;border-radius:11px;background:#2f6fde;color:#fff;font:600 13px/22px system-ui;text-align:center">2</b>';
      document.body.append(el);
      addEventListener('pointermove', (e) => { el.style.display = 'block'; el.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    }, ['main.jpg', 'wide.jpg'].map((f) => `data:image/jpeg;base64,${s.app.picture(f).buffer.toString('base64')}`));
    await s.page.mouse.move(790, 540);
    await s.film('files', async () => {
      await s.travel({ x: 790, y: 540 }, { x: 330, y: 190 }, 1300, ({ x, y }) => s.page.mouse.move(x, y));
      await wait(200);
      await s.page.evaluate(([list, x, y]) => {
        document.getElementById('carried').remove();
        const data = new DataTransfer();
        for (const [name, b] of list) data.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], name, { type: 'image/jpeg' }));
        document.querySelector('.canvas').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: data }));
      }, [['main.jpg', 'wide.jpg'].map((f) => [f, s.app.picture(f).buffer.toString('base64')]), 330, 190]);
      await s.page.waitForFunction(() => document.querySelectorAll('.world .card-image img').length === 2);
      await wait(1000);
    });
  },
  async saved(s) {
    await s.board([picture('main', 'main', 0, 0, s.pick(150, 170))], {
      before: async () => {
        await s.app.save(s.boardId, { kind: 'text', text: s.say('Mạch rây đưa đường đi nuôi cây', 'Phloem carries sugar to the plant'), page_url: 'https://biology.example/phloem' });
        for (const f of ['side.jpg', 'detail.jpg', 'wide.jpg']) await s.app.save(s.boardId, { kind: 'image', picture: f, page_url: 'https://biology.example/leaves' });
      },
      whole: true, y: s.pick(60, 20),
    });
    const panel = s.page.locator('.saved-panel');
    await panel.waitFor();
    await wait(600);
    if (s.touch) await s.button('Close saved items').tap();
    await wait(400);
    await s.film('saved', async () => {
      if (s.touch) {
        await s.press(s.button('Saved items'), { rest: 700 });
        await s.press(panel.locator('.saved-item').first().locator('.icon-btn').first(), { rest: 600 });
        await s.press(s.button('Close saved items'), { rest: 700 });
        return;
      }
      // The browser's own drag: the page gets no pointer, so the hand follows it.
      const item = panel.locator('.saved-item').first();
      await s.go(item);
      await s.page.mouse.down();
      const from = await s.point(item);
      await s.travel(from, { x: 300, y: 150 }, 1100, ({ x, y }) => s.page.mouse.move(x, y));
      await s.page.mouse.up();
      await wait(700);
    });
  },
  async search(s) {
    await s.board([picture('main', 'main', 0, 0, s.pick(200, 150)), note('a', s.pick(240, 170), 0, s.pick(200, 160), s.say('Quang hợp cần ánh sáng', 'Photosynthesis needs light'), 'yellow'), note('b', s.pick(480, 10), s.pick(60, 260), 200, s.say('Mạch gỗ dẫn nước lên', 'Xylem brings water up'), 'blue')], { whole: true, y: 20 });
    await s.film('search', async () => {
      await s.press(s.button('Search'), { rest: 500 });
      await s.type(s.say('quang', 'photo'), 130);
      await s.page.locator('.search-results li').first().waitFor();
      await wait(700);
      await s.press(s.page.locator('.search-results li').first(), { rest: 1100 });
    });
  },
  async undo(s) {
    await s.board([picture('main', 'main', 0, 0, s.pick(280, 180)), note('n', s.pick(330, 90), s.pick(40, 262), s.pick(230, 190), s.say('Đừng xóa cái này', 'Don’t lose this one'), 'yellow')]);
    await s.film('undo', async () => {
      await menu(s, await s.point(s.card('main'), 0.5, 0.1), 'Delete');
      await s.press(s.page.locator('.tb-tools').getByRole('button', { name: s.tr('Undo'), exact: true }), { rest: 900 });
    });
  },
  async history(s) {
    await s.board([picture('main', 'main', 0, 0, s.pick(250, 180)), note('n', s.pick(300, 10), s.pick(10, 196), 200, s.say('Mạch gỗ: nước', 'Xylem: water'), 'yellow')], { whole: true, y: 60 });
    await s.twice(s.card('n'));
    await s.page.keyboard.press('Control+a');
    await s.type(s.say('Mạch gỗ: nước và muối', 'Xylem: water, salts'), 5);
    await s.page.keyboard.press('Escape');
    await wait(900);
    await s.film('history', async () => {
      if (await s.button('History').isVisible()) await s.press(s.button('History'), { rest: 900 });
      else {
        await s.press(s.button('Menu'), { rest: 700 });
        await s.press(s.page.locator('.menu-panel').getByRole('button', { name: s.tr('History') }), { rest: 900 });
      }
      await s.press(s.page.locator('.hist-line').first(), { rest: 1100 });
    });
  },
  async colour(s) {
    await s.board([picture('main', 'main', 0, 0, s.pick(270, 170)), note('n', s.pick(330, 10), s.pick(40, 246), s.pick(250, 200), s.say('Học thuộc phần này', 'Learn this by heart'))]);
    await s.film('colour', async () => {
      await s.press(s.card('n'));
      await s.press(s.button('Colour'));
      await s.press(s.page.locator('.cp-grid .cp-swatch').nth(6), { rest: 700 });
      await away(s);
      await away(s);
    });
  },
  async label(s) {
    const text = s.say('Lá cây', 'Leaves');
    await s.board([picture('main', 'wide', 0, 0, s.pick(290, 200)), note('n', s.pick(340, 10), s.pick(40, 285), 200, s.say('Có trong đề năm ngoái', 'It was in last year’s exam'), 'blue')]);
    await s.film('label', async () => {
      await s.press(s.card('main'));
      await s.press(s.button('Labels'));
      await s.type(text, 70);
      await wait(300);
      await s.page.keyboard.press('Enter');
      await wait(700);
      await away(s);
      await away(s);
    });
  },
  async text(s) {
    await s.board([picture('main', 'main', 0, 0, s.pick(270, 150)), note('n', s.pick(330, 10), s.pick(60, 220), s.pick(280, 220), `<div>${s.say('Quang hợp', 'Photosynthesis')}</div><div>${s.say('Nước + CO₂ thành đường', 'Water + CO₂ make sugar')}</div>`, 'yellow')]);
    await s.film('text', async () => {
      await s.twice(s.card('n'));
      await wait(600);
      await s.page.evaluate(() => { const el = document.querySelector('.card.editing [contenteditable]'); getSelection().setBaseAndExtent(el.firstChild, 0, el.firstChild, el.firstChild.childNodes.length); });
      await wait(400);
      await s.press(s.button('Heading'), { rest: 600 });
      await s.page.evaluate(() => { const el = document.querySelector('.card.editing [contenteditable]'); getSelection().setBaseAndExtent(el.lastChild, 0, el.lastChild, el.lastChild.childNodes.length); });
      await wait(400);
      await s.press(s.button('Bold'), { rest: 600 });
      await away(s);
      await away(s);
    });
  },
  async todo(s) {
    const items = [s.say('Đọc chương 4', 'Read chapter 4'), s.say('Vẽ lại lát cắt', 'Redraw the section'), s.say('Học từ mới', 'Learn the new words')].map((text, i) => ({ id: `i${i}`, text, done: false }));
    await s.board([picture('main', 'detail', 0, 0, s.pick(270, 170)), { type: 'todo', id: 't', x: s.pick(330, 20), y: s.pick(10, 145), w: s.pick(260, 230), data: { title: s.say('Trước ngày thi', 'Before the exam'), items } }], { y: s.pick(30, 14) });
    await s.film('todo', async () => {
      const boxes = s.card('t').locator('input[type=checkbox]');
      await s.press(boxes.nth(0), { rest: 350 });
      await s.press(boxes.nth(1), { rest: 350 });
      await s.press(s.card('t').getByText(s.tr('Add item')), { rest: 400 });
      await s.type(s.say('Làm đề năm ngoái', 'Try an old test'), 60);
      await wait(400);
      await away(s);
    });
  },
  async column(s) {
    await s.board([
      { type: 'column', id: 'c', x: s.pick(400, 175), y: 0, w: s.pick(220, 165), data: { title: s.say('Cần ôn', 'To revise') } },
      note('in', 0, 0, 200, s.say('Quang hợp', 'Photosynthesis'), 'yellow', { column_id: 'c', sort: 1 }),
      note('a', s.pick(40, 0), s.pick(10, 20), s.pick(210, 145), s.say('Mạch gỗ', 'Xylem'), 'blue'), picture('p', 'detail', s.pick(40, 0), s.pick(120, 130), s.pick(210, 145)),
    ]);
    await s.film('column', async () => {
      const into = async () => { const b = await s.card('c').boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height - 12 }; };
      await s.drag(s.card('a'), await into(), { hold: 650, ms: 900 });
      await s.drag(s.card('p'), await into(), { hold: 650, ms: 900, rest: 700 });
    });
  },
  async board(s) {
    await s.board([{ type: 'board', id: 'b', x: s.pick(440, 210), y: s.pick(60, 30), title: s.say('Chương 4', 'Chapter 4') }, picture('p', 'main', 0, 10, s.pick(230, 170)), note('n', s.pick(0, 0), s.pick(330, 262), s.pick(230, 170), s.say('Lá thở qua khí khổng', 'Leaves breathe here'), 'blue')], { before: async () => {
      await s.app.addCards(s.app.inside(s.made.b), [picture('x', 'side', s.pick(300, 185), 0, s.pick(220, 150)), note('y', s.pick(560, 0), 0, 180, s.say('Ôn phần này trước', 'Revise this first'), 'yellow')].map(({ id, picture: name, ...c }) => (name ? { ...c, data: { fileId: s.files[name].id } } : { ...c, y: s.pick(0, 250) })));
      await s.page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [s.app.viewKey(s.app.inside(s.made.b)), { x: s.pick(26, 14), y: 30, s: 1 }]);
    } });
    await s.film('board', async () => {
      await s.drag(s.card('p'), await s.point(s.card('b'), 0.5, 0.4), { hold: 650, ms: 1000, rest: 800 });
      await s.twice(await s.point(s.card('b'), 0.5, 0.4));
      await wait(1100);
    });
  },
  async cover(s) {
    await s.board([{ type: 'board', id: 'b', x: s.pick(80, 10), y: s.pick(40, 10), title: s.say('Sinh học', 'Biology') }, picture('p', 'main', s.pick(420, 150), s.pick(0, 130), s.pick(230, 170))]);
    await s.film('cover', async () => {
      await s.press(s.card('b'));
      await s.press(s.act('Cover'), { rest: 600 });
      await s.press(s.page.locator('.cover-icons button').nth(9), { rest: 500 });
      await s.press(s.page.locator('.cover-swatches .swatch').nth(4), { rest: 500 });
      await s.press(s.page.locator('.cover-close'), { rest: 500 });
      await away(s);
    });
  },
  async line(s) {
    await s.board([note('n', 0, s.pick(20, 6), s.pick(220, 180), s.say('Gân lá dẫn nước', 'Veins carry water'), 'yellow'), picture('main', 'main', s.pick(370, 140), s.pick(120, 160), s.pick(250, 170))], { arrows: [{ from: 'n', to: 'main' }] });
    await s.film('line', async () => {
      const b = await s.page.locator('[data-arrow-id] .arrow-line').first().boundingBox();
      await s.press({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
      await s.press(s.button('Arrow colour'));
      await s.press(s.page.locator('.pop-swatches .swatch').nth(2), { rest: 450 });
      await s.press(s.button('Label'));
      await s.type(s.say('chỗ này', 'here'), 80);
      await s.page.keyboard.press('Enter');
      await wait(400);
      await away(s);
    });
  },
  async layers(s) {
    await s.board([picture('a', 'main', s.pick(100, 20), 0, s.pick(290, 190), { z: 1 }), picture('b', 'wide', s.pick(270, 110), s.pick(120, 110), s.pick(320, 200), { z: 2 })]);
    await s.film('layers', async () => {
      await menu(s, await s.point(s.card('a'), 0.2, 0.2), 'Bring to front');
      await away(s);
    });
  },
};

// A PDF of two pages to draw on.
export async function makeGuide(browser, art, lang) {
  const say = (vi, en) => (lang === 'vi' ? vi : en);
  const img = (name) => `data:image/jpeg;base64,${fs.readFileSync(new URL(name, art)).toString('base64')}`;
  const page = await browser.newPage();
  await page.setContent(`<style>body{margin:0;font:19px/1.55 system-ui;color:#23221f}section{padding:54px;height:1010px;box-sizing:border-box;break-after:page}h1{font-size:44px;margin:0 0 6px}img{width:100%;height:470px;object-fit:cover;border-radius:6px;margin:22px 0}</style>
    <section><h1>${say('Chương 4: Lá cây', 'Chapter 4: Leaves')}</h1><div>${say('Bốn điều cần nhớ trước ngày thi', 'Four things to know before the exam')}</div><img src="${img('wide.jpg')}"><ol><li>${say('Lá tạo ra đường nhờ ánh sáng', 'A leaf makes sugar with light')}</li><li>${say('Mạch gỗ dẫn nước lên', 'Xylem brings water up')}</li><li>${say('Mạch rây đưa đường đi nuôi cây', 'Phloem carries sugar to the plant')}</li><li>${say('Khí khổng cho khí ra vào', 'Stomata let air in and out')}</li></ol></section>
    <section><h1>${say('Gân lá', 'The veins of a leaf')}</h1><img src="${img('main.jpg')}"></section>`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  const pdf = await page.pdf({ width: '816px', height: '1056px', printBackground: true });
  await page.close();
  return pdf;
}
