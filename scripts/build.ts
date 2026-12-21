/**
 * Static production build of the browser client: `bun run build` → dist/.
 *
 * The output plays fully offline against the house from any static host. Online play needs the
 * game server (`bun run start`), which serves this same client itself, bundled on the fly, so
 * dist/ is only for static hosting.
 */
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');
const outdir = resolve(root, 'dist');

await rm(outdir, { recursive: true, force: true });

const started = performance.now();
const result = await Bun.build({
  entrypoints: [resolve(root, 'packages/client/index.html')],
  outdir,
  minify: true,
  sourcemap: 'linked',
  target: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

let total = 0;
const rows = result.outputs
  .map((o) => {
    total += o.size;
    return { path: o.path.slice(outdir.length + 1), kb: o.size / 1024 };
  })
  .filter((r) => !r.path.endsWith('.map'))
  .sort((a, b) => b.kb - a.kb);
for (const r of rows) console.log(`  ${r.kb.toFixed(1).padStart(8)} KB  ${r.path}`);
console.log(`\nBuilt ${rows.length} files (${(total / 1024 / 1024).toFixed(2)} MB with source maps) into dist/ in ${Math.round(performance.now() - started)} ms.`);
