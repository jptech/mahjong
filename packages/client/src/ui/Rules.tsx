import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { getVariant, VARIANT_LIST } from '@mahjong/engine';
import { label, lang, pack, t, tr, type MessageKey } from '../i18n/index.ts';
import { SOURCES, type RuleSection, type ScoringGroup } from '../rules/content.ts';
import { basics, controls, guide as guideOf } from '../rules/local.ts';
import { KEYART } from './art.ts';
import { go, returnTo, rulesPage, type RulesPage } from '../state/app.ts';
import { RichText, TileString } from './Tile.tsx';
import { RULE_ART } from './ruleArt.ts';

function Section({ sec }: { sec: RuleSection }) {
  return (
    <section id={sec.id}>
      <h3>{sec.title}</h3>
      {sec.id === 'tiles' && <SuitChart />}
      {sec.body.map((p, i) => (
        <p key={i}>
          <RichText text={p} />
        </p>
      ))}
      {sec.table ? (
        <div class="rule-table"><table>
          {sec.table.caption ? <caption>{sec.table.caption}</caption> : null}
          <thead>
            <tr>
              {sec.table.head.map((h, i) => (
                <th key={i} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sec.table.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>
                    <RichText text={c} size={18} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : null}
    </section>
  );
}

function Scoring({ group, id }: { group: ScoringGroup; id: string }) {
  return (
    <section id={id}>
      <h4>{group.title}</h4>
      {group.intro ? (
        <p>
          <RichText text={group.intro} />
        </p>
      ) : null}
      {group.items.map((it, i) => (
        <div key={i} class="score-item">
          <span>
            <b>{it.name}</b>
            {it.native ? <span class="native">{it.native}</span> : null}
          </span>
          <span class="v">{it.value}</span>
          <p>
            <RichText text={it.description} />
          </p>
          {it.example ? (
            <div class="ex">
              <TileString notation={it.example} />
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}

/** Names cut short so that they fit the chapter menu on a phone. */
const shortNames: Partial<Record<RulesPage, MessageKey>> = { basics: 'Basics', controls: 'Controls', hk: 'Hong Kong', sichuan: 'Sichuan' };
const chapterIds: RulesPage[] = ['basics', ...VARIANT_LIST.map((v) => v.id), 'controls'];

/** A chapter's name, the line under it and the tiles beside it. */
function chapterOf(id: RulesPage): { name: string; note: string; art: string } {
  if (id === 'basics') return { name: t('Mahjong basics'), note: t('The essentials'), art: '1m1s1p' };
  if (id === 'controls') return { name: t('Playing in this app'), note: t('Table controls'), art: '123z' };
  const v = getVariant(id);
  return { name: tr(v.name), note: pack() ? '' : v.native, art: RULE_ART[id] };
}

const tileRows = [
  ['Characters', '123456789m'],
  ['Dots', '123456789p'],
  ['Bamboo', '123456789s'],
  ['Winds', '1234z'],
  ['Dragons', '567z'],
] as const satisfies [MessageKey, string][];

function SuitChart() {
  return (
    <div class="suit-chart">
      {tileRows.map(([title, tiles]) => (
        <div key={title}>
          <b>{label(title)}</b>
          <TileString notation={tiles} />
        </div>
      ))}
    </div>
  );
}

export function Rules() {
  const page = rulesPage.value;
  const chapter = chapterOf(page);
  const guide = page === 'basics' || page === 'controls' ? null : guideOf(page);
  const sections = guide?.sections ?? (page === 'basics' ? basics() : controls());
  const article = useRef<HTMLElement>(null);
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const matches = (...parts: (string | undefined)[]) => parts.join(' ').toLowerCase().includes(term);
  const visible = sections.filter((sec) => matches(sec.title, ...sec.body, sec.table?.caption,
    ...(sec.table?.head ?? []), ...(sec.table?.rows.flat() ?? [])));
  const groups = (guide?.scoring ?? []).map((group) => ({
    ...group,
    items: group.items.filter((it) => matches(group.title, group.intro, it.name, it.native, it.description, it.value)),
  })).filter((g) => g.items.length);
  const scoring = groups.length > 0 && (
    <>
      <h3>{t('Scoring')}</h3>
      {groups.map((g, i) => <Scoring key={g.title} group={g} id={`patterns-${i}`} />)}
    </>
  );
  const house = guide?.houseRules.filter((h) => matches(t('House rules'), h));
  const facts = guide?.facts.filter((f) => matches(f));
  const overview = guide && matches(guide.name, chapter.note, guide.summary);
  const sources = page === 'basics' ? SOURCES.filter((s) => matches(t('Further reading'), tr(s.label))) : [];
  const empty = !visible.length && !groups.length && !house?.length && !facts?.length && !overview && !sources.length;
  const changeChapter = (id: RulesPage) => {
    rulesPage.value = id;
    setQuery('');
    article.current?.scrollTo(0, 0);
  };
  useLayoutEffect(() => {
    article.current?.scrollTo(0, 0);
  }, [page, term, lang.value]);
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (query) setQuery('');
      else go(returnTo.value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [query]);

  return (
    <div class="sheet-screen book-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${KEYART})` }} />
      <div class="sheet plaque book" role="dialog" aria-labelledby="rules-title">
        <header class="book-head">
          <button class="icon-btn" aria-label={returnTo.value === 'game' ? t('Back to the table') : t('Back')} onClick={() => go(returnTo.value)}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 4l-6 6 6 6M3 10h14" />
            </svg>
          </button>
          <h2 id="rules-title">{t('Rule book')}</h2>
          <select class="input chapter-select" aria-label={t('Chapter')} value={page} onChange={(e) => changeChapter(chapterIds[e.currentTarget.selectedIndex]!)}>
            {chapterIds.map((id) => <option key={id} value={id}>
              {shortNames[id] ? label(shortNames[id]) : chapterOf(id).name}
            </option>)}
          </select>
          <label class="book-search">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
              <circle cx="8" cy="8" r="5.5" /><path d="M12 12l6 6" />
            </svg>
            <input type="search" placeholder={t('Search this chapter')} aria-label={t('Search this chapter')} value={query}
              onInput={(e) => setQuery(e.currentTarget.value)} />
          </label>
          <select class="input book-jump" aria-label={t('Jump to section')} value="" disabled={!!term}
            onChange={(e) => {
              const id = e.currentTarget.value;
              const target = id === 'top' ? null : article.current?.querySelector(`#${id}`);
              if (target) target.scrollIntoView({ block: 'start' });
              else article.current?.scrollTo(0, 0);
              e.currentTarget.value = '';
            }}>
            <option value="" disabled>{t('Sections')}</option>
            <option value="top">{t('Top of chapter')}</option>
            {sections.map((sec) => <option key={sec.id} value={sec.id}>{sec.title}</option>)}
            {guide && <optgroup label={t('Scoring')}>
              {guide.scoring.map((g, i) => <option key={i} value={`patterns-${i}`}>{g.title}</option>)}
            </optgroup>}
            {guide && <option value="house">{t('House rules')}</option>}
            {page === 'basics' && <option value="sources">{t('Further reading')}</option>}
          </select>
        </header>
        <div class="rules">
          <nav aria-label={t('Rule books')}>
            {chapterIds.map((id, i) => {
              const { name, note, art } = chapterOf(id);
              return (
                <div key={id}>
                  {i === 1 && <h3>{t('Regional rules')}</h3>}
                  <button aria-current={page === id} onClick={() => changeChapter(id)}>
                    <span aria-hidden="true"><TileString notation={art.slice(-2)} size={26} /></span>
                    <span>{name}{note && <small>{note}</small>}</span>
                  </button>
                </div>
              );
            })}
          </nav>
          <article ref={article} tabIndex={0} aria-label={chapter.name}>
            <div class="book-banner">
              <div>
                <small>{guide ? t('Regional rules') : chapter.note}</small>
                <h2>{chapter.name}</h2>
              </div>
              <span aria-hidden="true"><TileString notation={chapter.art} /></span>
            </div>
            {term && <div class="search-note" role="status">
              {empty ? t('No matches in this chapter.') : t('Showing matches in {chapter}', { chapter: chapter.name })}
              <button class="btn quiet small" onClick={() => setQuery('')}>{t('Clear search')}</button>
            </div>}
            {term && scoring}
            {overview && <p>{guide.summary}</p>}
            {!!facts?.length && <ul class="facts">{facts.map((f) => <li key={f}><RichText text={f} /></li>)}</ul>}
            {visible.map((sec) => <Section key={sec.id} sec={sec} />)}
            {!term && scoring}
            {!!house?.length && <section id="house">
              <h3>{t('House rules')}</h3>
              <ul class="facts">{house.map((h) => <li key={h}><RichText text={h} /></li>)}</ul>
            </section>}
            {!!sources.length && <section id="sources">
              <h3>{t('Further reading')}</h3>
              <ul class="facts">{sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{tr(s.label)}</a></li>)}</ul>
            </section>}
          </article>
        </div>
      </div>
    </div>
  );
}
