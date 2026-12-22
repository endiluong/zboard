import { expect, test } from 'vitest';
import { checkImports } from './check-imports.mjs';

const one = (file: string, code: string) => checkImports({ [file]: code });

test('each package may import only what is below it', () => {
  expect(one('packages/board-core/src/a.ts', `import { b } from './store/b.ts';`)).toEqual([]);
  expect(one('packages/board-core/src/a.ts', `import React from 'react';`)).toHaveLength(1);
  expect(one('packages/board-core/src/a.ts', `import { x } from '@scope/board-dom';`)).toHaveLength(1);
  expect(one('packages/board-dom/src/a.ts', `import { createBoard } from '@scope/board-core';`)).toEqual([]);
  expect(one('packages/board-dom/src/a.ts', `const r = await import("react-dom/client");`)).toHaveLength(1);
  expect(one('packages/board-react/src/a.tsx', `import { useRef } from 'react';\nimport '@scope/board-dom';`)).toEqual([]);
  expect(one('packages/board-react/src/a.tsx', `export { ref } from 'vue';`)).toHaveLength(1);
});

test('packages are used by name, not by a path into their files', () => {
  expect(one('web/src/Board.jsx', `import { createBoard } from '@scope/board-core';`)).toEqual([]);
  expect(one('web/src/Board.jsx', `import { a } from '@scope/board-core/src/a.ts';`)).toHaveLength(1);
  expect(one('web/src/Board.jsx', `import { a } from '../../packages/board-core/src/a.ts';`)).toHaveLength(1);
  expect(one('packages/board-dom/src/a.ts', `import { a } from '../../board-core/src/a.ts';`)).toHaveLength(1);
});

test('a package without rules is an error, and comments are not imports', () => {
  expect(one('packages/board-new/src/a.ts', '')).toHaveLength(1);
  expect(one('packages/board-core/src/a.ts', `// taken from 'react'\n/* import 'vue' */`)).toEqual([]);
});
