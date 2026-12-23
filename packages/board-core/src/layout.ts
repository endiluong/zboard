/** Which parts of the screen go where: the names of the parts in each place, in order. The places are the app's own. */
export type Layout = Readonly<Record<string, readonly string[]>>;

/** What is wrong with a layout, in words: a part nobody made, or one that is in it twice. A part that is left out is fine. */
export function checkLayout(layout: Layout, parts: readonly string[]): string[] {
  const known = new Set(parts);
  const seen = new Map<string, string>();
  const wrong: string[] = [];
  for (const [slot, names] of Object.entries(layout)) {
    for (const name of names) {
      if (!known.has(name)) wrong.push(`"${name}" in "${slot}" is not one of the parts (${[...known].join(', ')})`);
      if (seen.has(name)) wrong.push(`"${name}" is in "${seen.get(name)}" and in "${slot}"`);
      seen.set(name, slot);
    }
  }
  return wrong;
}
