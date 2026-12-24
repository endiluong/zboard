import { Fragment, createContext, createElement as h, useContext, useMemo, type ReactNode } from 'react';
import { checkLayout, type Layout } from '@scope/board-core';

type Parts = Readonly<Record<string, ReactNode>>;
const HostContext = createContext<{ layout: Layout; parts: Parts } | null>(null);

/** Puts the parts of a screen in their places: `layout` says which part goes in which <Slot>. */
export function Host({ layout, parts, children }: { layout: Layout; parts: Parts; children?: ReactNode }) {
  const names = Object.keys(parts).join();
  useMemo(() => {
    const wrong = checkLayout(layout, Object.keys(parts));
    if (wrong.length) throw new Error(`Layout: ${wrong.join('; ')}`);
  }, [layout, names]);
  return h(HostContext.Provider, { value: { layout, parts } }, children);
}

/** One place of the layout, with its parts in order. */
export function Slot({ name }: { name: string }) {
  const host = useContext(HostContext);
  if (!host) throw new Error('No layout here: put the <Slot> inside a <Host>');
  return h(Fragment, null, ...(host.layout[name] ?? []).map((part) => h(Fragment, { key: part }, host.parts[part])));
}
