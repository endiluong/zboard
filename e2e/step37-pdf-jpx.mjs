// PDFs with JPEG 2000 pictures (common in exports from Photoshop/InDesign): pdf.js decodes them with
// its openjpeg wasm, which it finds through wasmUrl (src/pdf.js) in /pdfjs/wasm/ (pdf-assets.mjs).
// Without it those pictures were drawn as empty grey boxes, in the reader and in the card preview.
// Needs a server on ZB_URL.
import { api, BASE, check, done, launch, login, sleep } from './lib.mjs';

// A 64×48 picture, all one blue (40, 120, 200), as JPEG 2000 (made with Pillow/OpenJPEG).
const JP2 = Buffer.from(
  'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAMAAAAEAAAwcHAAAAAAAPY29scgEAAAAAABAAAAC4anAyY/9P/1EALwAAAAAAQAAAADAAAAAAAAAAAAAAAEAAAAAwAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAUEBAAB/1wAE0BASEhQSEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAMQAB/5PPtBQIjORQf8HyAgiQz7QQAdeJQ4CAgICAgICAgICAgICAgP/Z',
  'base64'
);

// One page: the JPEG 2000 picture drawn over most of it.
function jpxPdf() {
  const content = 'q 532 0 0 712 40 40 cm /Im1 Do Q';
  const parts = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>',
    null, // the picture, binary
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  const chunks = [Buffer.from('%PDF-1.5\n', 'latin1')];
  let size = chunks[0].length;
  const offsets = [];
  parts.forEach((p, i) => {
    offsets.push(size);
    const body =
      p === null
        ? Buffer.concat([
            Buffer.from(`<< /Type /XObject /Subtype /Image /Width 64 /Height 48 /Filter /JPXDecode /Length ${JP2.length} >>\nstream\n`, 'latin1'),
            JP2,
            Buffer.from('\nendstream', 'latin1'),
          ])
        : Buffer.from(p, 'latin1');
    const obj = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
    chunks.push(obj);
    size += obj.length;
  });
  let tail = `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) tail += `${String(o).padStart(10, '0')} 00000 n \n`;
  tail += `trailer\n<< /Size ${parts.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`;
  chunks.push(Buffer.from(tail, 'latin1'));
  return Buffer.concat(chunks);
}

const blue = ([r, g, b]) => Math.abs(r - 40) < 30 && Math.abs(g - 120) < 30 && Math.abs(b - 200) < 30;

await api('GET', '/api/me');
const board = (await api('POST', '/api/boards/root/cards', { cards: [{ type: 'board', title: 'JPX PDF', x: 40, y: 40 }] })).cards[0].data.boardId;

const browser = await launch();
const { page } = await login(browser, { width: 1280, height: 860 });
const warnings = [];
page.on('console', (m) => /JpxError|wasmUrl|OpenJPEG/.test(m.text()) && warnings.push(m.text()));
await page.goto(`${BASE}/#/b/${board}`);
await page.waitForSelector('.canvas');
await sleep(300);

await page.mouse.click(640, 500, { button: 'right' });
const chooser = page.waitForEvent('filechooser');
await page.getByRole('menuitem', { name: 'File', exact: true }).click();
await (await chooser).setFiles({ name: 'JPEG 2000 guide.pdf', mimeType: 'application/pdf', buffer: jpxPdf() });
await page.waitForSelector('.card-file .file-page img[data-img="loaded"]', { timeout: 20000 });

// The card preview (drawn by this browser, kept by the server): the middle of the page is the picture.
const preview = await page.locator('.card-file .file-page img').evaluate(async (img) => {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  return [...g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data];
});
check(blue(preview), 'the card preview shows the JPEG 2000 picture', preview.join(','));
await page.screenshot({ path: `${process.env.SHOT_DIR || '.'}/step37-card.png` });

// The reader.
await page.locator('.card-file').first().dblclick();
await page.waitForSelector('.pdf-page[data-page="1"] canvas', { timeout: 15000 });
await sleep(1500);
const drawn = await page.locator('.pdf-page[data-page="1"] canvas').first().evaluate((c) => [...c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data]);
check(blue(drawn), 'the reader draws the JPEG 2000 picture', drawn.join(','));
check(!warnings.length, 'pdf.js has its JPEG 2000 decoder (no wasmUrl/OpenJPEG warnings)', warnings[0]);
await page.screenshot({ path: `${process.env.SHOT_DIR || '.'}/step37-reader.png` });

await browser.close();
done();
