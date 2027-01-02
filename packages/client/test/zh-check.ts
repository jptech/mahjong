/** What a machine can find wrong with a Chinese text beside its English: lost facts, stray script. */

/** GB2312 is the standard set of simplified characters, so anything outside it is traditional, Japanese or rare. */
const SIMPLE = new Set<string>();
for (let hi = 0xb0; hi <= 0xf7; hi++) for (let lo = 0xa1; lo <= 0xfe; lo++) SIMPLE.add(new TextDecoder('gbk').decode(new Uint8Array([hi, lo])));
export const notSimplified = (zh: string): string[] => [...new Set(zh)].filter((c) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(c) && !SIMPLE.has(c));

/** The tiles shown, in any order: a sentence may be turned around. */
const tiles = (s: string): string[] => [...s.matchAll(/\[[^\]]+\]/g)].map((m) => m[0]).sort();
/** Numbers written as digits, outside tiles and message parameters. Each counts once: Chinese may say one again or leave out a repeat. */
const numbers = (s: string): string[] => [...new Set(s.replace(/\[[^\]]+\]|\{\w+\}/g, ' ').match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? [])].sort();

/** Latin words that belong in Chinese text. */
const LATIN = /\b(?:Wi-Fi|Alan Kwan|WebRTC|Kaisei Decol|Noto Serif SC|Alegreya Sans|SIL Open Font License|Esc|Enter|Tab|W|P|B|J|C|A|N|D|K|R|m|p|s|E|T|WMO|SIL|OFL)\b/g;

export function faults(en: string, zh: string): string[] {
  const out: string[] = [];
  const same = (what: string, a: string[], b: string[]) => {
    if (a.join(' ') !== b.join(' ')) out.push(`${what} differ: ${a.join(' ') || 'none'} / ${b.join(' ') || 'none'}`);
  };
  same('tiles', tiles(en), tiles(zh));
  same('numbers', numbers(en), numbers(zh));
  const odd = notSimplified(zh);
  if (odd.length) out.push(`not simplified: ${odd.join('')}`);
  const plain = zh.replace(/\[[^\]]+\]|\{\w+\}/g, ' ');
  const latin = plain.replace(LATIN, '').match(/[A-Za-z]{2,}|\b[a-z]\b/g);
  if (latin) out.push(`left in English: ${latin.join(' ')}`);
  const ascii = zh.match(/\p{Script=Han}[,.:;?!()"']|[,:;?!()"']\p{Script=Han}/gu);
  if (ascii) out.push(`half-width punctuation: ${ascii.join(' ')}`);
  const tight = zh.replace(/\[[^\]]+\]/g, '▢').match(/\p{Script=Han}[0-9A-Za-z]|[0-9A-Za-z]\p{Script=Han}/gu);
  if (tight) out.push(`needs a space: ${tight.join(' ')}`);
  if (/\p{Script=Han} \[|\] \p{Script=Han}/u.test(zh)) out.push('space beside a tile');
  if (/\p{Script=Han} \p{Script=Han}/u.test(zh)) out.push('space between characters');
  return out;
}
