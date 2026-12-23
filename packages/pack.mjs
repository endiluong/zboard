// Builds the packages the way npm would get them: plain JavaScript with types, one .tgz each. ZBoard itself
// never needs this: its builds read the TypeScript source.
//   node packages/pack.mjs [folder]     the .tgz files go there (default: packages/dist)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const home = path.dirname(fileURLToPath(import.meta.url));
// Each is built against the ones before it as they were just built, so their published types are checked too.
export const PACKAGES = ['board-core', 'board-dom', 'board-react', 'board-vue'];

const run = (file, args, cwd) => execFileSync(process.execPath, [file, ...args], { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
const TSC = path.join(home, '../node_modules/typescript/bin/tsc');

/** The package.json for npm: without what only this repo understands (the source condition, development tools). */
export function published({ devDependencies, exports, ...rest }) {
  const { 'zb-source': source, ...entry } = exports['.'];
  return { ...rest, exports: { '.': entry } };
}

export function pack(to) {
  fs.rmSync(to, { recursive: true, force: true });
  return PACKAGES.map((name) => {
    const from = path.join(home, name);
    const dist = path.join(from, 'dist');
    fs.rmSync(dist, { recursive: true, force: true });
    const flags = { noEmit: false, declaration: true, rewriteRelativeImportExtensions: true, rootDir: path.join(from, 'src'), outDir: dist, customConditions: '' };
    run(TSC, ['-p', from, ...Object.entries(flags).flatMap(([k, v]) => [`--${k}`, String(v)])], home);

    const stage = path.join(to, name);
    fs.cpSync(dist, path.join(stage, 'dist'), { recursive: true });
    fs.copyFileSync(path.join(from, 'README.md'), path.join(stage, 'README.md'));
    fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(published(JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8'))), null, 2) + '\n');
    const [{ filename, size, files }] = Object.values(JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', to], { cwd: stage, encoding: 'utf8', shell: process.platform === 'win32' })));
    fs.rmSync(stage, { recursive: true });
    return { name, file: path.join(to, filename), size, files: files.map((f) => f.path) };
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  for (const { name, file, size, files } of pack(path.resolve(process.argv[2] ?? path.join(home, 'dist')))) console.log(`${name}: ${file} (${(size / 1024).toFixed(1)} kB, ${files.length} files)`);
}
