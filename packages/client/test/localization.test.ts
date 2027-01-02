/**
 * The game in Chinese: nothing left in English, nothing lost on the way. Fixed text is compared
 * with its English one by one (the rule book in rulebook-zh.test.ts). What the coach, the hints and
 * the result sheet put together is read off real hands in both languages and compared as well.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { Game, getVariant, projectView, Rng, VARIANT_LIST, type VariantId } from '@mahjong/engine';
import { decide, LEVELS, persona, PERSONAS } from '@mahjong/ai';
import { detectLang } from '../src/i18n/detect.ts';
import { both, listed, patternName, setLang, t, tr } from '../src/i18n/index.ts';
import { DATA } from '../src/i18n/zh/data.ts';
import { LESSONS as ZH_LESSONS } from '../src/i18n/zh/lessons.ts';
import { MESSAGES } from '../src/i18n/zh/messages.ts';
import { GUIDES, SOURCES } from '../src/rules/content.ts';
import { guide } from '../src/rules/local.ts';
import { explainDraw, explainWin, patternDescription, paymentReason } from '../src/rules/scoring.ts';
import { discardHint, finalDiscardNote, handStatus, waitLabel, waysNote } from '../src/state/hints.ts';
import { matchFacts } from '../src/state/match.ts';
import { personaKind, personaName } from '../src/state/people.ts';
import { callWord } from '../src/state/words.ts';
import { tileInfo } from '../src/tiles/names.ts';
import { advise } from '../src/tutorial/coach.ts';
import { LESSONS, TRACKS } from '../src/tutorial/lessons.ts';
import { localLesson } from '../src/tutorial/local.ts';
import { TutorialMatch } from '../src/tutorial/runner.ts';
import type { Lesson } from '../src/tutorial/types.ts';
import { headingChars } from '../../../scripts/assets/zh-chars.ts';
import { faults } from './zh-check.ts';

beforeEach(() => setLang('en'));
afterEach(() => setLang('en'));

/** The same thing said in both languages. */
function said<T>(say: () => T): { en: T; zh: T } {
  setLang('en');
  const en = say();
  setLang('zh');
  const zh = say();
  setLang('en');
  return { en, zh };
}
const problem = (en: string, zh: string): string[] => faults(en, zh).map((f) => `${f}\n    ${en}\n    ${zh}`);

describe('choosing a language', () => {
  test('a new player gets the first language of theirs that the game speaks', () => {
    expect(detectLang(['zh-CN', 'en-US'])).toBe('zh');
    expect(detectLang(['zh-Hant-TW'])).toBe('zh');
    expect(detectLang(['en-GB', 'zh-CN'])).toBe('en');
    expect(detectLang(['fr-FR', 'zh', 'en'])).toBe('zh');
    expect(detectLang(['fr-FR'])).toBe('en');
    expect(detectLang([])).toBe('en');
  });

  test('everything follows a switch at once', () => {
    const say = () => [t('Discard {tile}.', { tile: '[5p]' }), tr('East 3'), tr('East 1 (round 5)'), tr('12 Faan'), tileInfo(4, true).name, callWord('hk', 'pon'), callWord('riichi', 'ron')];
    expect(said(say)).toEqual({
      en: ['Discard [5p].', 'East 3', 'East 1 (round 5)', '12 Faan', 'Red 5 Characters', 'Pung', 'Ron'],
      zh: ['打出[5p]。', '东 3 局', '东 1 局（第 5 圈）', '12 番', '赤五万', '碰', '荣和'],
    });
  });

  test('context after ## is never shown', () => {
    const { en, zh } = said(() => [t('Ready##seat'), t('Right##answer')]);
    expect(en).toEqual(['Ready', 'Right']);
    expect(zh).toEqual(['已准备', '正确']);
  });

  test('a translated sentence spaces names and numbers by what they are', () => {
    setLang('zh');
    expect(t('{name} discards {tile}.', { name: '鹤大师', tile: '五筒' })).toBe('鹤大师打出五筒。');
    expect(t('{name} discards {tile}.', { name: 'Sam', tile: '五筒' })).toBe('Sam 打出五筒。');
    expect(t('{name} has {count} sets showing', { name: 'Sam', count: 3 })).toBe('Sam 已经亮出 3 组牌');
    expect([both(['鹤大师', '狐夫人', '雪兔']), listed(['甲', '乙'])]).toEqual(['鹤大师、狐夫人和雪兔', '甲、乙']);
  });

  test('the same pattern goes by the name it has in each game', () => {
    setLang('zh');
    const pungs = (id: VariantId, name: string) => patternName(GUIDES[id].scoring.flatMap((g) => g.items).find((i) => i.name === name)!);
    expect([pungs('hk', 'All Pungs'), pungs('sichuan', 'All Pungs'), pungs('riichi', 'All Triplets')]).toEqual(['对对糊', '对对胡', '对对和']);
  });
});

describe('fixed text', () => {
  test('every message keeps its blanks, tiles and numbers', () => {
    const names = (s: string) => [...new Set(s.match(/\{\w+\}/g))].sort().join(' ');
    const bad = Object.entries(MESSAGES).flatMap(([key, zh]) => {
      const en = key.replace(/##.*$/, ''), many = en.split('|').at(-1)!;
      // a count of one may be a word in English, and the plural decides what is to be told
      return [...problem(many, zh), ...(names(many) === names(zh) || names(en) === names(zh) ? [] : [`blanks: ${names(en)} / ${names(zh)}\n    ${en}\n    ${zh}`])];
    });
    expect(bad.join('\n')).toBe('');
  });

  test('every message is in use', async () => {
    let source = '';
    for await (const file of new Glob('**/*.{ts,tsx}').scan(`${import.meta.dir}/../src`)) {
      if (!file.startsWith('i18n/')) source += await Bun.file(`${import.meta.dir}/../src/${file}`).text();
    }
    expect(Object.keys(MESSAGES).filter((key) => !source.includes(`'${key}'`))).toEqual([]);
  });

  test('names, options and labels from the engine and the house players', () => {
    const words = new Set<string>();
    const add = (...list: (string | undefined)[]) => list.forEach((s) => s && words.add(s));
    for (const v of VARIANT_LIST) {
      add(v.tagline, v.description);
      expect(said(() => tr(v.name)).zh).toMatch(/^\p{Script=Han}[\p{Script=Han}（）]+$/u);
      for (const p of [...v.presets, ...v.formats]) add(p.name, p.description);
      for (const d of v.optionDefs) add(d.label, d.description, ...(d.choices ?? []).map((c) => c.label));
      for (const item of GUIDES[v.id].scoring.flatMap((g) => g.items)) add(item.value);
    }
    for (const p of PERSONAS) add(p.name, p.title, p.blurb);
    for (const l of LEVELS) add(l.name, l.blurb);
    add(...TRACKS.map((x) => x.name).filter((name) => !VARIANT_LIST.some((v) => v.name === name)));
    setLang('zh');
    // amounts of money are written the Chinese way, and "4 han 30 fu" is counted elsewhere
    const bad = [...words].flatMap((s) => problem(/\$/.test(s) ? '' : s, tr(s).replace(/\$\d+/g, '$')));
    expect(bad.join('\n')).toBe('');
    for (const p of PERSONAS) expect(faults('', personaName(p.id) + personaKind(p.id))).toEqual([]);
    for (const s of SOURCES) expect(tr(s.label)).not.toBe(s.label);
  });

  test('every title, note and reason in the engine and every plan of the house players', async () => {
    const words = new Set<string>();
    const root = `${import.meta.dir}/../..`;
    for (const folder of ['engine/src/variants', 'engine/src/core']) for await (const name of new Glob('*.ts').scan(`${root}/${folder}`)) {
      const file = `${folder}/${name}`;
      const source = await Bun.file(`${root}/${file}`).text();
      for (const m of source.matchAll(/(?:\binvalidReason:|const invalidReason =|const reason =|\btitle:|const title =|\btext:|addFu\()[^;\n]*(?:\n\s+[:?][^;\n]*)*/g)) {
        for (const q of m[0].matchAll(/'([A-Z][^']+)'|`([A-Z×$][^`]*)`/g)) {
          if (!/Unexpected|stack/.test(q[0])) words.add((q[1] ?? q[2]!).replace(/\$\{op\.flowers[^`]*$/, '').replace(/\$\{s\.open \? [^}]+\} \$\{tiles\} \$\{group\}/, 'Open honor kan').replace(/\$\{[^}]*\? '[^}]*\}/g, 'points').replace(/\$\{[^}]+\}/g, '8'));
        }
      }
    }
    const bot = await Bun.file(`${root}/ai/src/bot.ts`).text();
    for (const m of bot.matchAll(/label: '([^']+)'/g)) words.add(m[1]!);
    for (const open of ['Open', 'Concealed']) for (const of of ['simple', 'terminal', 'honor']) for (const set of ['triplet', 'kan']) words.add(`${open} ${of} ${set}`);
    expect(words.size).toBeGreaterThan(70);
    setLang('zh');
    // the numbers were made up above, so only the words are looked at
    const bad = [...words].flatMap((s) => faults('', tr(s).replace(/\d/g, '')).map((f) => `${f}: ${s} / ${tr(s)}`));
    expect(bad.join('\n')).toBe('');
  });

  test('every tile has a name, a category and its notes', () => {
    setLang('zh');
    for (let kind = 0; kind <= 42; kind++) for (const red of kind < 27 ? [false, true] : [false]) {
      if (red && kind % 9 !== 4) continue;
      const info = tileInfo(kind, red);
      expect(faults('', [info.name, tr(info.category), (info.note ?? '').replace(/\d/g, '')].join('；').replace(/\s/g, ''))).toEqual([]);
    }
  });

  test('no entry is there twice under different words', () => {
    // a listed string that is the same as its key was forgotten
    expect(Object.entries(DATA).filter(([en, zh]) => en === zh && /[A-Za-z]/.test(en))).toEqual([]);
  });
});

test('only words are translated, never the names styles and code go by', async () => {
  const bad: string[] = [];
  const src = `${import.meta.dir}/../src`;
  for await (const f of new Bun.Glob('**/*.tsx').scan(src)) {
    for (const [hit] of (await Bun.file(`${src}/${f}`).text()).matchAll(/\b(?:class|id|key|type|name|for)=\{tr?\(.*/g)) bad.push(`${f}: ${hit}`);
  }
  expect(bad).toEqual([]);
});

test('the heading font has every character that headings and buttons use', async () => {
  const has = new Set(await Bun.file(`${import.meta.dir}/../../../assets/fonts/noto-serif-sc-700.txt`).text());
  // if this fails: bun scripts/assets/fetch-fonts.ts zh
  expect([...headingChars()].filter((c) => !has.has(c)).join('')).toBe('');
});

describe('lessons', () => {
  for (const lesson of LESSONS) {
    test(lesson.id, () => {
      expect(ZH_LESSONS[lesson.id]).toBeDefined();
      const text = (l: Lesson): string[] => [
        l.title, l.blurb, l.done,
        ...l.beats.flatMap((b) => [
          b.say, ...(b.wait ? [b.wait] : []),
          ...(b.expect.do === 'decide' ? [...b.expect.choices.map((c) => c.say), b.expect.other] : []),
          ...(b.expect.do === 'ask' ? b.expect.answers.flatMap((a) => [a.label, a.say]) : []),
        ]),
      ];
      const { en, zh } = said(() => text(localLesson(lesson)));
      expect(ZH_LESSONS[lesson.id]!.beats).toHaveLength(lesson.beats.length);
      expect(zh).toHaveLength(en.length);
      expect(en.flatMap((s, i) => problem(s, zh[i]!)).join('\n')).toBe('');
      // the script itself is the original
      const script = (l: Lesson) => l.beats.map((b) => ({ ...b, say: '', wait: '', expect: b.expect.do === 'ask' ? b.expect.answers.map((a) => a.right) : b.expect.do === 'decide' ? b.expect.choices.map((c) => [c.move, c.right]) : b.expect }));
      expect(said(() => script(localLesson(lesson))).zh).toEqual(script(lesson));
    });
  }

  test('a lesson under way changes its words with the language', () => {
    const lesson = LESSONS.find((l) => l.beats[0]!.expect.do === 'next')!;
    const m = new TutorialMatch({ lesson }).start();
    m.next();
    while (m.beat && m.beat.expect.do === 'next') m.next();
    const { en, zh } = said(() => m.waiting.value);
    m.close();
    if (en) expect(problem(en, zh)).toEqual([]);
  });
});

/** What a player is told through a whole match, in both languages. */
function* told(id: VariantId, opts: Record<string, string | number | boolean>, seed: string, hands: number): Generator<{ en: string; zh: string }> {
  const game = Game.create({ variant: id, opts }, seed);
  game.start();
  const rules = getVariant(id);
  // the same match every time
  const rng = new Rng(seed);
  const pair = (say: () => string | null | undefined) => {
    const { en, zh } = said(say);
    return en && zh ? [{ en, zh }] : en || zh ? [{ en: en ?? '', zh: zh ?? '(missing)' }] : [];
  };
  while (!game.over && game.state.handsPlayed < hands) {
    const { seat } = game.decisions()[0]!;
    const view = projectView(game, seat);
    yield* pair(() => tr(view.handLabel));
    const o = view.options!;
    if (o.kind !== 'continue') {
      yield* pair(() => advise(view, (s) => personaName(PERSONAS[s]!.id))?.say);
      if (o.kind === 'turn') {
        for (const tile of o.discard.slice(0, 4)) {
          const hint = discardHint(view, tile);
          yield* pair(() => finalDiscardNote(view, tile));
          if (!hint) continue;
          yield* pair(() => waysNote(hint));
          for (const w of hint.waits.slice(0, 3)) yield* pair(() => waitLabel(hint, w));
        }
      }
      yield* pair(() => handStatus(view)?.note);
    }
    const last = game.state.lastResult;
    if (o.kind === 'continue' && last) {
      for (const w of last.wins) {
        yield* pair(() => tr(w.evaluation.title));
        const lines = said(() => explainWin(view, w));
        expect(lines.zh).toHaveLength(lines.en.length);
        for (let i = 0; i < lines.en.length; i++) yield { en: lines.en[i]!, zh: lines.zh[i]! };
        for (const item of w.evaluation.items) {
          const count = (s: string) => s.replace(/ ×\d+$/, '');
          yield { en: '', zh: said(() => count(patternName(item))).zh };
          // whatever the English explains, the Chinese explains
          const why = said(() => patternDescription(id, item));
          expect(!!why.zh).toBe(!!why.en);
        }
      }
      for (const x of [...last.transfers, ...last.wins.flatMap((w) => w.transfers)]) yield* pair(() => paymentReason(x.reason));
      const draw = said(() => explainDraw(last.transfers));
      for (let i = 0; i < draw.en.length; i++) yield { en: draw.en[i]!, zh: draw.zh[i]! };
      for (const n of last.notes) yield* pair(() => tr(n.text));
    }
    game.act(seat, decide(view, persona(PERSONAS[(seat + game.state.handsPlayed) % PERSONAS.length]!.id), () => rng.next()));
  }
  expect(rules.id).toBe(id);
}

test('every reason the engine gives for a payment has its Chinese', async () => {
  const dir = `${import.meta.dir}/../../engine/src`;
  const reasons = new Set<string>();
  for await (const f of new Bun.Glob('{core,variants}/*.ts').scan(dir)) {
    for (const line of (await Bun.file(`${dir}/${f}`).text()).split('\n')) {
      // the last of an event's fields, not a payment's
      const at = line.includes("type: 'payment'") ? -1 : line.search(/\breason: /);
      // the values, not what they are chosen by
      if (at >= 0) for (const [, s] of line.slice(at).matchAll(/(?:reason:|\?| :) '([^']+)'/g)) reasons.add(s!);
    }
  }
  expect(reasons.size).toBeGreaterThan(20);
  expect([...reasons].filter((r) => faults('', said(() => paymentReason(r)).zh).length)).toEqual([]);
});

describe('what the coach, the hints and the results say', () => {
  for (const v of VARIANT_LIST) {
    test(v.id, () => {
      const shapes = new Map<string, string>();
      const games = [v.presets[0]!, v.presets.at(-1)!].map((p, i) => ({ opts: { ...p.opts, ...(i && v.optionDefs.some((d) => d.key === 'money') ? { money: v.optionDefs.find((d) => d.key === 'money')!.choices![1]!.value } : {}) }, seed: `words-${i}` }));
      for (const g of games) for (const { en, zh } of told(v.id, g.opts, g.seed, 6)) {
        const shape = en.replace(/\[[^\]]+\]/g, '▢').replace(/\d[\d,.]*/g, '#');
        if (shapes.has(shape)) continue;
        // sums of money may be written in other units
        const bad = /\$/.test(en) ? faults('', zh.replace(/\[[^\]]+\]/g, '').replace(/[\d.,]+/g, '')) : en ? faults(en.replace(/\b(only|have|and) one (more copy|more joker|tile)/g, '$1 1 $2').replace('a single unseen', '1 unseen').replace('All 2-5-8', 'All of a row'), zh) : faults('', zh);
        shapes.set(shape, bad.length ? `${bad.join('; ')}\n    ${en}\n    ${zh}` : '');
      }
      expect([...shapes.values()].filter(Boolean).slice(0, 12).join('\n')).toBe('');
      expect(shapes.size).toBeGreaterThan(15);
    }, 30_000);
  }

  test('match formats in the rule book', () => {
    for (const v of VARIANT_LIST) {
      const { en, zh } = said(() => guide(v.id).sections.find((s) => s.id === 'match')!);
      expect(zh.body).toHaveLength(en.body.length);
      expect(zh.table!.rows).toHaveLength(en.table!.rows.length);
      for (const text of [...zh.body, ...zh.table!.rows.flat()]) expect(faults('', text.replace(/\$?[\d.,]+/g, '').replace(/\s/g, ''))).toEqual([]);
      for (const f of v.formats) expect(said(() => matchFacts(v.id, f.opts).length).zh).toBeGreaterThan(0);
    }
  });
});
