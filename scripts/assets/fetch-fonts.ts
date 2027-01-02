/**
 * Fetches the webfonts used by the client from Google Fonts (subset where possible) into assets/fonts.
 *   bun scripts/assets/fetch-fonts.ts
 * Kaisei Decol (SIL OFL) — display & CJK; Alegreya Sans (SIL OFL) — interface text.
 */
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
export const TILE_CJK = '一二三四五六七八九萬東南西北中發白梅蘭菊竹春夏秋冬';
export const UI_CJK = '學麻將雀局本場立直碰吃槓和胡自摸缺換花季荘親流満貫跳倍役数点番風圈门門清筒索紅財板赤香港古典川血战到底上海将台灣十張廣推倒庸國三人標美式抜きドラ杭州武漢卡五星神爆頭飄開七對豪華屁一色全求硬口中賴子襄陽明亮搶撈四歸阳手抓归暗小元大对龙双杠开炮抢捞平';
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') + '’‘“”–—…·×±°½¼¾→←↑↓';

async function css(family: string, text?: string): Promise<string> {
  const url = `https://fonts.googleapis.com/css2?family=${family}${text ? `&text=${encodeURIComponent(text)}` : ''}&display=swap`;
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.text();
}
async function save(url: string, out: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  await Bun.write(out, await r.arrayBuffer());
  console.log(out, (await Bun.file(out).size) >> 10, 'KB');
}
const first = (s: string) => s.match(/url\((https:[^)]+)\)/)![1]!;

for (const w of [500, 700]) {
  await save(first(await css(`Kaisei+Decol:wght@${w}`, ASCII + TILE_CJK + UI_CJK)), `assets/fonts/kaisei-decol-${w}.woff2`);
}
// Tile glyph source (outlines extracted by glyphs.py)
await save(first(await css('Kaisei+Decol:wght@700', TILE_CJK)), 'scripts/assets/tile-glyphs.woff2');
// Alegreya Sans: take the "latin" unicode-range block of each weight
for (const spec of ['400', '500', '700', '800', '1,400']) {
  const ital = spec.startsWith('1,');
  const w = ital ? spec.slice(2) : spec;
  const text = await css(`Alegreya+Sans:${ital ? 'ital,wght@1,' + w : 'wght@' + w}`);
  const blocks = text.split('/*').filter((b) => b.startsWith(' latin */'));
  await save(first(blocks[0]!), `assets/fonts/alegreya-sans-${w}${ital ? 'i' : ''}.woff2`);
}
