/** The style sheet and the components that use it: a class that lost its styles shows as a picture of the wrong size, which no other test sees. */
import { expect, test } from 'bun:test';

const SRC = `${import.meta.dir}/../src/`;
const css = (await Bun.file(`${SRC}styles.css`).text()).replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\([^)]*\)/g, '');
const styled = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!));
/** Names that only say what something is, for a script or a reader, and are styled by another rule. */
const PLAIN = new Set(['book-jump', 'charleston', 'code', 'compare', 'join', 'l', 'nearby', 'patterns', 'que']);

test('every class written in a component has styles', async () => {
  const bare: string[] = [];
  for await (const file of new Bun.Glob('ui/**/*.tsx').scan(SRC)) {
    const src = await Bun.file(SRC + file).text();
    for (const [, names] of src.matchAll(/\bclass="([^"]*)"/g)) {
      for (const name of names!.split(/\s+/)) if (name && !styled.has(name) && !PLAIN.has(name)) bare.push(`${file}: ${name}`);
    }
  }
  expect(bare).toEqual([]);
});
