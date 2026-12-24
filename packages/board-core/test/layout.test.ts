import { expect, test } from 'vitest';
import { checkLayout } from '@scope/board-core';

test('a layout may move parts and leave them out, but not name one that is not there or use one twice', () => {
  const parts = ['zoom', 'toolbar', 'toast'];
  expect(checkLayout({ sidebar: ['toolbar'], bottom: ['zoom'], overlays: [] }, parts)).toEqual([]);
  expect(checkLayout({ top: ['zoom', 'clock'], right: ['zoom'] }, parts)).toEqual([
    '"clock" in "top" is not one of the parts (zoom, toolbar, toast)',
    '"zoom" is in "top" and in "right"',
  ]);
});
