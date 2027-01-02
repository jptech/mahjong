/**
 * Static production build of the browser client: `bun run build` → dist/.
 *
 * Static hosts support solo and nearby tables. The Bun server also enables WebSocket rooms.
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
  sourcemap: 'none',
  target: 'browser',
  define: { __STATIC_BUILD__: 'true', 'process.env.NODE_ENV': '"production"' },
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
console.log(`\nBuilt ${rows.length} files (${(total / 1024 / 1024).toFixed(2)} MB) into dist/ in ${Math.round(performance.now() - started)} ms.`);

// Keep the original copyright notices with redistributed code and embedded fonts.
const notices = [
  ['Mahjong', 'LICENSE'],
  ['Alegreya Sans', 'assets/fonts/AlegreyaSans-OFL.txt'],
  ['Kaisei Decol', 'assets/fonts/KaiseiDecol-OFL.txt'],
  ['Noto Serif SC', 'assets/fonts/NotoSerifSC-OFL.txt'],
  ['Preact', 'packages/client/node_modules/preact/LICENSE'],
  ['Preact Signals and Signals Core', 'packages/client/node_modules/@preact/signals/LICENSE'],
  ['Three.js', 'packages/client/node_modules/three/LICENSE'],
  ['QR', 'packages/client/node_modules/qr/LICENSE-MIT'],
] as const;
const licenses = await Promise.all(notices.map(async ([name, path]) => name + '\n\n' + (await Bun.file(resolve(root, path)).text()).trim()));
await Bun.write(resolve(outdir, 'licenses.txt'), licenses.join('\n\n') + '\n');
