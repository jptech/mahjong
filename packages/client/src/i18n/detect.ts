/** The languages on offer, and which of them a new player's browser asks for. */

export type Lang = 'en' | 'zh';

export const LANGUAGES: readonly { id: Lang; /** In the language itself, so its readers find it. */ name: string; /** For `<html lang>`. */ tag: string }[] = [
  { id: 'en', name: 'English', tag: 'en' },
  { id: 'zh', name: '中文', tag: 'zh-Hans' },
];

/** The first language the browser lists that the game speaks. English if it speaks none of them. */
export function detectLang(wanted: readonly string[]): Lang {
  for (const w of wanted) {
    const found = LANGUAGES.find((l) => l.id === w.toLowerCase().split(/[-_]/)[0]);
    if (found) return found.id;
  }
  return 'en';
}
