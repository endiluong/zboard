// The packages' import rules (docs/engine-extract-plan.md, 3.1 rule 6). Dependencies go one way:
//   board-react, board-vue -> board-dom -> board-core
// so the core has no DOM library and neither it nor board-dom can depend on React or Vue. A package is
// used by its name only, never by a path into its files, by the other packages and by the web app.
//   node packages/check-imports.mjs     exit code 1 and one line per broken rule
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCOPE = '@scope/';
// What each package's src/ may import, besides its own files. A new package needs a line here.
export const MAY_IMPORT = {
  'board-core': [],
  'board-dom': ['@scope/board-core'],
  'board-react': ['@scope/board-core', '@scope/board-dom', 'react', 'react-dom'],
  'board-vue': ['@scope/board-core', '@scope/board-dom', 'vue'],
};

// import ... from 'x', export ... from 'x', import 'x', import('x'), require('x')
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])([^'"`\n]+)\1/g;
const importsOf = (code) => [...code.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1').matchAll(IMPORT)].map((m) => m[2]);
const nameOf = (spec) => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');

/** files: { 'packages/board-core/src/a.ts': code, 'web/src/b.jsx': code }. Answers the broken rules. */
export function checkImports(files) {
  const broken = [];
  for (const [file, code] of Object.entries(files)) {
    const pkg = /^packages\/([^/]+)\/src\//.exec(file)?.[1];
    if (pkg && !MAY_IMPORT[pkg]) {
      broken.push(`${file}: ${pkg} has no line in MAY_IMPORT (packages/check-imports.mjs)`);
      continue;
    }
    for (const spec of importsOf(code)) {
      if (spec.startsWith('.')) {
        const to = path.posix.join(path.posix.dirname(file), spec);
        const home = pkg ? `packages/${pkg}/src/` : null;
        if (home ? !to.startsWith(home) : to.startsWith('packages/')) broken.push(`${file}: "${spec}" reaches into another folder; import the package by its name`);
      } else if (spec.startsWith(SCOPE) && spec !== nameOf(spec)) broken.push(`${file}: "${spec}" is not public; import from "${nameOf(spec)}"`);
      else if (pkg && !MAY_IMPORT[pkg].includes(nameOf(spec))) broken.push(`${file}: ${pkg} may not import "${spec}"`);
    }
  }
  return broken;
}

function sources(root, dir) {
  const at = path.join(root, dir);
  if (!fs.existsSync(at)) return [];
  return fs
    .readdirSync(at, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.(m?[jt]s|[jt]sx|vue)$/.test(f.name))
    .map((f) => path.join(f.parentPath, f.name));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const packages = fs.readdirSync(path.join(root, 'packages'), { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(root, 'packages', d.name, 'package.json')));
  const files = [...packages.flatMap((d) => sources(root, `packages/${d.name}/src`)), ...sources(root, 'web/src')];
  const broken = checkImports(Object.fromEntries(files.map((f) => [path.relative(root, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')])));
  for (const b of broken) console.error(b);
  console.log(`${files.length} files checked, ${broken.length} broken import rules`);
  process.exitCode = broken.length ? 1 : 0;
}
