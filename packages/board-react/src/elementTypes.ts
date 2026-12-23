import type { ComponentType } from 'react';

/** What the engine needs to know of a kind of element. An app adds what it wants to know of its own kinds. */
export interface ElementType<Props = any> {
  /** Draws what is in it. */
  Body: ComponentType<Props>;
  /** World px, for an element that has no width of its own. */
  width: number;
}

export interface ElementTypes<T> {
  /** Always an answer: `unknown` for a kind that isn't in the list, such as one made by a newer version of the app. */
  get(type: string | undefined): T;
  has(type: string): boolean;
  readonly names: readonly string[];
}

/** The kinds of elements a board can show, by name. To add or replace one: `{ ...theirs, mine: { Body, width } }`. */
export function defineElementTypes<T extends ElementType>(types: Readonly<Record<string, T>>, unknown: T): ElementTypes<T> {
  // A Map: a kind called "constructor" is not in it.
  const known = new Map(Object.entries(types));
  for (const [name, type] of [...known, ['unknown', unknown] as const]) {
    if (!type.Body) throw new Error(`The element type "${name}" has no Body`);
    if (!(type.width > 0)) throw new Error(`The element type "${name}" needs a width above 0`);
  }
  return { get: (type) => known.get(type!) ?? unknown, has: (type) => known.has(type), names: [...known.keys()] };
}
