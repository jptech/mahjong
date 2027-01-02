/**
 * Static production build of the browser client: `bun run build` → dist/ (or OUT_DIR).
 *
 * A static site has everything: games with friends run in the host's browser (docs/multiplayer.md).
 * The public services that connect them can be replaced, each by a JSON array:
 *   BROKERS='["wss://user:password@host/mqtt"]' TRACKERS='["wss://…"]' ICE='[{"urls":"stun:…"}]' bun run build
 */
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');
const outdir = resolve(root, process.env['OUT_DIR'] ?? 'dist');

await rm(outdir, { recursive: true, force: true });

/** A JSON array from the environment, as source text. */
function list(name: string): string {
  const text = process.env[name];
  if (!text) return 'null';
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value)) throw new Error(`${name} must be a JSON array`);
  return JSON.stringify(value);
}

const started = performance.now();
const result = await Bun.build({
  entrypoints: [resolve(root, 'packages/client/index.html')],
  outdir,
  minify: true,
  sourcemap: 'none',
  target: 'browser',
  define: {
    __STATIC_BUILD__: 'true',
    __BROKERS__: list('BROKERS'),
    __TRACKERS__: list('TRACKERS'),
    __ICE__: list('ICE'),
    'process.env.NODE_ENV': '"production"',
  },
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
console.log(`\nBuilt ${rows.length} files (${(total / 1024 / 1024).toFixed(2)} MB) into ${outdir.slice(outdir.lastIndexOf('/') + 1)}/ in ${Math.round(performance.now() - started)} ms.`);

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
