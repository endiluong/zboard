// Installs the packed packages in an empty project, as a stranger would, and uses them: they load in Node, their
// types work, and the code in the READMEs compiles. Needs the npm registry (for React, Vue and their types).
//   node packages/pack.test.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pack, PACKAGES } from './pack.mjs';

const home = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-pack-'));
let fails = 0;
const check = (ok, name, more = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: ${more}`}`);
};
const attempt = (name, fn) => {
  try {
    fn();
    check(true, name);
  } catch (e) {
    check(false, name, `${e.message}\n${e.stdout ?? ''}`);
  }
};
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const node = (args) => execFileSync(process.execPath, args, { cwd: tmp, encoding: 'utf8', stdio: 'pipe' });

try {
  const packed = pack(path.join(tmp, 'tgz'));
  for (const { name, files } of packed) {
    const odd = files.filter((f) => !/^(package\.json|README\.md|dist\/.+\.(js|d\.ts))$/.test(f));
    check(!odd.length && files.includes('README.md'), `${name}: only its build, README and package.json go to npm`, odd.join());
  }

  const { devDependencies: react } = json(path.join(home, 'board-react/package.json'));
  const { devDependencies: vue } = json(path.join(home, 'board-vue/package.json'));
  fs.writeFileSync(
    path.join(tmp, 'package.json'),
    JSON.stringify({
      private: true,
      type: 'module',
      dependencies: { ...Object.fromEntries(packed.map((p) => [`@scope/${p.name}`, `file:${p.file}`])), ...react, vue: vue.vue },
    })
  );
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', '--prefer-offline'], { cwd: tmp, stdio: 'inherit', shell: process.platform === 'win32' });
  for (const name of PACKAGES) {
    const text = fs.readFileSync(path.join(tmp, 'node_modules/@scope', name, 'package.json'), 'utf8');
    check(!text.includes('zb-source') && !text.includes('devDependencies'), `${name}: its package.json has nothing of this repo in it`);
  }

  attempt('they load in plain Node, and the core works there', () => {
    const code = `import { createBoard } from '@scope/board-core';
      for (const name of ${JSON.stringify(PACKAGES)}) if (!Object.keys(await import('@scope/' + name)).length) throw new Error(name + ' is empty');
      const b = createBoard({ elements: [{ id: 'a' }] });
      b.selectAll();
      if (b.getState().selection.size !== 1) throw new Error('nothing selected');`;
    node(['--input-type=module', '-e', code]);
  });

  // Every ts and tsx block of a README is a file of its own.
  const blocks = PACKAGES.flatMap((name) => [...fs.readFileSync(path.join(home, name, 'README.md'), 'utf8').matchAll(/^```(tsx?)\n([\s\S]*?)^```/gm)].map(([, ext, code], i) => [`${name}-${i}.${ext}`, code]));
  fs.mkdirSync(path.join(tmp, 'readme'));
  for (const [file, code] of blocks) fs.writeFileSync(path.join(tmp, 'readme', file), `${code}\nexport {};\n`);
  fs.writeFileSync(path.join(tmp, 'readme/css.d.ts'), "declare module '*.css';\n");
  check(blocks.length >= 3, 'the READMEs have code in them', String(blocks.length));
  for (const [module, moduleResolution] of [['ESNext', 'Bundler'], ['NodeNext', 'NodeNext']]) {
    fs.writeFileSync(path.join(tmp, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module, moduleResolution, target: 'ES2022', lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: [], jsx: 'react-jsx', strict: true, noEmit: true }, include: ['readme'] }));
    attempt(`the READMEs' code compiles against the published types (${moduleResolution})`, () => node([path.join(home, '../node_modules/typescript/bin/tsc')]));
  }

  // The example app is what the READMEs show, so what e2e/step57-examples.mjs proves of it holds for them.
  for (const [name, file] of [['board-react', 'App.tsx'], ['board-vue', 'App.vue']]) {
    const readme = fs.readFileSync(path.join(home, name, 'README.md'), 'utf8');
    for (const shown of [file, 'board.css']) check(readme.includes(fs.readFileSync(path.join(home, 'example', shown), 'utf8').trim()), `${name}: its README shows example/${shown} as it is`);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`FAILS=${fails}`);
process.exitCode = fails ? 1 : 0;
