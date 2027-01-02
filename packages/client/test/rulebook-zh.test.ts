/**
 * The rule book in Chinese has the same parts as the English, and the same tiles and numbers in
 * each of them. Wording is for a reader to judge; losing a fact is for this test to catch.
 */
import { describe, expect, test } from 'bun:test';
import { VARIANT_LIST } from '@mahjong/engine';
import type { SectionText } from '../src/i18n/types.ts';
import { ZH } from '../src/i18n/zh/index.ts';
import { BASICS, CONTROLS, GUIDES, type RuleSection } from '../src/rules/content.ts';
import { faults } from './zh-check.ts';

/** Problems with one translated text, with where it is. */
const check = (where: string, en: string | undefined, zh: string | undefined): string[] => {
  if (en === undefined && zh === undefined) return [];
  if (!en || !zh) return [`${where}: ${zh ? 'has no English' : 'missing'}`];
  return faults(en, zh).map((f) => `${where}: ${f}\n    ${en}\n    ${zh}`);
};
const list = (where: string, en: readonly string[], zh: readonly string[] = []): string[] =>
  en.length === zh.length ? en.flatMap((s, i) => check(`${where}[${i}]`, s, zh[i])) : [`${where}: ${en.length} in English, ${zh.length} in Chinese`];

function sections(where: string, en: readonly RuleSection[], zh: Record<string, SectionText>): string[] {
  const extra = Object.keys(zh).filter((id) => !en.some((s) => s.id === id)).map((id) => `${where}.${id}: has no English`);
  return [...extra, ...en.flatMap((s) => {
    const z = zh[s.id], at = `${where}.${s.id}`;
    if (!z) return [`${at}: missing`];
    return [
      ...check(`${at}.title`, s.title, z.title),
      ...list(`${at}.body`, s.body, z.body),
      ...check(`${at}.caption`, s.table?.caption, z.table?.caption),
      ...list(`${at}.head`, s.table?.head ?? [], z.table?.head),
      ...((s.table?.rows.length ?? 0) === (z.table?.rows.length ?? 0) ? [] : [`${at}.rows: ${s.table?.rows.length} in English, ${z.table?.rows.length} in Chinese`]),
      ...(s.table?.rows ?? []).flatMap((r, i) => list(`${at}.rows[${i}]`, r, z.table?.rows[i])),
    ];
  })];
}

test('basics', () => expect(sections('basics', BASICS, ZH.basics).join('\n')).toBe(''));
test('controls', () => expect(sections('controls', CONTROLS, ZH.controls).join('\n')).toBe(''));

describe('chapters', () => {
  for (const { id } of VARIANT_LIST) {
    test(id, () => {
      const en = GUIDES[id], zh = ZH.guides[id];
      expect([
        ...check('summary', en.summary, zh.summary),
        ...list('facts', en.facts, zh.facts),
        ...sections('sections', en.sections, zh.sections),
        ...list('houseRules', en.houseRules, zh.houseRules),
        ...(en.scoring.length === zh.scoring.length ? [] : [`scoring: ${en.scoring.length} groups in English, ${zh.scoring.length} in Chinese`]),
        ...en.scoring.flatMap((g, i) => {
          const z = zh.scoring[i];
          if (!z) return [`scoring[${i}]: missing`];
          const extra = Object.keys(z.items).filter((name) => !g.items.some((x) => x.name === name)).map((name) => `scoring[${i}].${name}: has no English`);
          return [
            ...check(`scoring[${i}].title`, g.title, z.title),
            ...check(`scoring[${i}].intro`, g.intro, z.intro),
            ...g.items.flatMap((x) => check(`scoring[${i}].${x.name}`, x.description, z.items[x.name])),
            ...extra,
          ];
        }),
      ].join('\n')).toBe('');
    });
  }
});
