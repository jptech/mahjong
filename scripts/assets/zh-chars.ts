/**
 * Every character the Chinese interface can show in the heading face (`--display`): all short text, and
 * the titles of the long. `fetch-fonts.ts` puts them in the font and `localization.test.ts` checks that
 * none has been added since.
 */
import { AMERICAN_CARD, VARIANT_LIST } from '@mahjong/engine';
import { ZH } from '../../packages/client/src/i18n/zh/index.ts';
import { GUIDES } from '../../packages/client/src/rules/content.ts';

/** What goes between words and sentences, and the strokes drawn with them. */
const MARKS = '，。、；：？！“”‘’（）《》—…·￥％';

export function headingChars(): string {
  const text = [
    ...Object.values(ZH.messages), ...Object.values(ZH.data),
    ...[...Object.values(ZH.basics), ...Object.values(ZH.controls)].map((s) => s.title),
    ...Object.values(ZH.guides).flatMap((g) => [...Object.values(g.sections).map((s) => s.title), ...g.scoring.map((s) => s.title)]),
    ...Object.values(GUIDES).flatMap((g) => g.scoring.flatMap((s) => s.items.map(ZH.pattern))),
    ...AMERICAN_CARD.map(ZH.pattern),
    ...Object.values(ZH.lessons).map((l) => l.title),
    ...VARIANT_LIST.flatMap((v) => (['pon', 'chi', 'kan', 'ron', 'tsumo', 'riichi', 'reveal', 'pass', 'kyuushu'] as const).map((k) => ZH.call(v.id, k)).concat(ZH.wild(v.id))),
  ].join('');
  return [...new Set([...text].filter((c) => /\p{Script=Han}/u.test(c)).concat([...MARKS]))].sort().join('');
}
