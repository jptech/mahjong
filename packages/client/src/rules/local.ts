/**
 * The rule book as the player reads it: the chapters of `content.ts` in the language in use, and
 * the section on match formats, which is written from the engine's own options.
 */
import { getVariant, type OptionDef, type VariantId } from '@mahjong/engine';
import { listed, pack, para, patternName, perLanguage, t, tr } from '../i18n/index.ts';
import type { GuideText, SectionText } from '../i18n/types.ts';
import { matchFacts } from '../state/match.ts';
import { BASICS, CONTROLS, GUIDES, type RuleSection, type VariantGuide } from './content.ts';

const section = (s: RuleSection, text: SectionText | undefined): RuleSection => (text ? { ...s, ...text } : s);

function translated(g: VariantGuide, text: GuideText): VariantGuide {
  return {
    ...g,
    name: tr(g.name),
    summary: text.summary,
    facts: text.facts,
    houseRules: text.houseRules,
    sections: g.sections.map((s) => section(s, text.sections[s.id])),
    scoring: g.scoring.map((group, i) => {
      const own = text.scoring[i];
      return {
        title: own?.title ?? group.title,
        intro: own?.intro ?? group.intro,
        items: group.items.map((item) => ({
          ...item,
          name: patternName(item),
          native: undefined,
          value: tr(item.value),
          description: own?.items[item.name] ?? item.description,
        })),
      };
    }),
  };
}

/** One ruleset's chapter. */
export const guide = perLanguage((id: VariantId): VariantGuide => {
  const text = pack()?.guides[id];
  const g = text ? translated(GUIDES[id], text) : GUIDES[id];
  return { ...g, sections: [...g.sections, matchSection(id)] };
});

const chapter = (list: RuleSection[], of: 'basics' | 'controls') => perLanguage((_: 'all') => list.map((s) => section(s, pack()?.[of][s.id])));
const allBasics = chapter(BASICS, 'basics');
const allControls = chapter(CONTROLS, 'controls');
export const basics = (): RuleSection[] => allBasics('all');
export const controls = (): RuleSection[] => allControls('all');

/** The match options and formats, read from the engine so the numbers cannot drift from the game. */
function matchSection(id: VariantId): RuleSection {
  const v = getVariant(id);
  const def = (...keys: string[]) => v.optionDefs.find((d) => d.group === 'match' && keys.includes(d.key));
  /** "1,000, 2,000 or 5,000. Default: 2,000." */
  const choices = (d: OptionDef) => {
    const labels = d.choices!.map((c) => tr(c.label));
    return t('{list} or {last}. Default: {normal}.', {
      list: listed(labels.slice(0, -1)),
      last: labels.at(-1)!,
      normal: tr(d.choices!.find((c) => c.value === d.default)!.label),
    });
  };
  const length = def('length', 'hands')!, points = def('startingPoints'), stakes = def('stakes'), money = def('money')!;
  const broke = def('bust', 'tobi');
  const { exact } = v.matchHands(Object.fromEntries(v.optionDefs.map((d) => [d.key, d.default])));
  return {
    id: 'match',
    title: t('Match formats'),
    body: [
      points
        ? t('The format decides how long you play and for how many points. It never changes how a hand scores. Pick one below, or set each part yourself.')
        : t('The format decides how long you play. It never changes how a hand scores. Pick one below, or set each part yourself.'),
      para(t('Length: {choices}', { choices: choices(length) }), ...(exact ? [] : [t('A dealer who keeps the deal plays another hand, so the number of hands is a minimum.')])),
      ...(points ? [t('Starting points: {choices}', { choices: choices(points) })] : []),
      ...(stakes ? [para(t('Stakes: {choices}', { choices: choices(stakes) }), t('Every payment between players is multiplied, for wins, kongs and draws alike. The values in this rule book are for ordinary stakes.'))] : []),
      para(t('Play for: {choices}', { choices: choices(money) }), t('Money is another way to read the same scores. Every point stands for a fixed sum, kept to a round number, so a stack can come out a little above or below the one named. Against the house, what you win and lose adds up from match to match on this device, and being down never closes a table to you. It is play money. It has no real value and can’t be bought or cashed in.')),
      ...(broke ? [para(
        t('Going broke: if the option is on, the match ends after a hand that leaves anyone below zero. Exactly zero plays on, and so does a player who is below zero in the middle of a hand but recovers by the end. Payments are always made in full.'),
        broke.default ? t('It is on by default.') : t('It is off by default.'),
      )] : []),
    ],
    table: {
      head: [t('Format'), t('What you play'), t('In numbers')],
      rows: v.formats.map((f) => [tr(f.name), tr(f.description), matchFacts(id, f.opts).join(' · ')]),
    },
  };
}
