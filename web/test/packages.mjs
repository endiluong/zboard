// Checks that the web app's builds can use the engine packages from source: a small entry that imports
// board-core is built the way vite.config.js, the demo app and the demo's server are, then run in Node.
//   node web/test/packages.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-packages-'));
// Inside web/, so the import is looked up as the app's own imports are.
const entry = path.join(web, 'test', `.packages-entry-${process.pid}.js`);
fs.writeFileSync(entry, "import { createBoard } from '@scope/board-core';\nconst b = createBoard({ elements: [{ id: 'a' }] });\nb.selectAll();\nexport const selected = [...b.getState().selection].join();\n");

let fails = 0;
const check = async (name, config) => {
  let got;
  try {
    const outDir = path.join(tmp, name);
    await build({ root: web, logLevel: 'error', publicDir: false, ...config, build: { outDir, emptyOutDir: true, lib: { entry, formats: ['es'], fileName: () => 'out.mjs' } } });
    got = (await import(pathToFileURL(path.join(outDir, 'out.mjs')))).selected;
  } catch (e) {
    got = e.message;
  }
  if (got !== 'a') fails++;
  console.log(`${got === 'a' ? 'PASS' : 'FAIL'} ${name}: board-core builds from source and runs${got === 'a' ? '' : ` (${got})`}`);
};
try {
  const { packageSource } = await import('../packages.mjs');
  await check('demo', { configFile: false, plugins: [packageSource()] });
  // The app's config has plugins that expect the app's own files in the output: only its settings are used.
  const { default: app } = await import('../vite.config.js');
  await check('app', { configFile: false, plugins: app.plugins.flat().filter((p) => p.name === 'zboard-package-source') });
} finally {
  fs.rmSync(entry, { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`FAILS=${fails}`);
process.exitCode = fails ? 1 : 0;
