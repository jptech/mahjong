import { useEffect, useRef } from 'preact/hooks';
import { VARIANT_LIST, type VariantId } from '@mahjong/engine';
import { BASICS, CONTROLS, GUIDES, SOURCES, type RuleSection, type ScoringGroup } from '../rules/content.ts';
import { BACKDROP } from './art.ts';
import { go, returnTo, rulesPage } from '../state/app.ts';
import { RichText, TileString } from './Tile.tsx';

function Section({ sec, level = 3 }: { sec: RuleSection; level?: 3 | 4 }) {
  const H = level === 3 ? 'h3' : 'h4';
  return (
    <section id={sec.id}>
      <H>{sec.title}</H>
      {sec.body.map((p, i) => (
        <p key={i}>
          <RichText text={p} />
        </p>
      ))}
      {sec.table ? (
        <table>
          {sec.table.caption ? <caption style={{ textAlign: 'left', color: 'var(--ivory-3)', paddingBottom: '0.3rem' }}>{sec.table.caption}</caption> : null}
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
        </table>
      ) : null}
    </section>
  );
}

function Scoring({ group }: { group: ScoringGroup }) {
  return (
    <section>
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
              <TileString notation={it.example} size={22} />
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}

export function Rules() {
  const page = rulesPage.value;
  const article = useRef<HTMLElement>(null);
  useEffect(() => {
    article.current?.scrollTo({ top: 0 });
  }, [page]);
  const guide = GUIDES[page as VariantId];
  return (
    <div class="sheet-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${BACKDROP})` }} />
      <div class="sheet plaque" style={{ height: '100%' }} role="dialog" aria-labelledby="rules-title">
        <div class="sheet-head">
          <h2 id="rules-title">How to play</h2>
          <span class="spacer" />
          <button class="btn quiet small" onClick={() => go(returnTo.value)}>
            {returnTo.value === 'game' ? 'Back to the table' : 'Back'}
          </button>
        </div>
        <div class="sheet-body" style={{ overflow: 'hidden' }}>
          <div class="rules">
            <nav aria-label="Rule books">
              <button aria-current={page === 'basics'} onClick={() => (rulesPage.value = 'basics')}>
                Mahjong basics
              </button>
              {VARIANT_LIST.map((v) => (
                <button key={v.id} aria-current={page === v.id} onClick={() => (rulesPage.value = v.id)}>
                  {v.name}
                  <span class="native">{v.native}</span>
                </button>
              ))}
              <button aria-current={page === 'controls'} onClick={() => (rulesPage.value = 'controls')}>
                Playing in this app
              </button>
            </nav>
            <article ref={article} tabIndex={-1}>
              {page === 'basics' ? (
                <>
                  <h2>Mahjong basics</h2>
                  {BASICS.map((s) => (
                    <Section key={s.id} sec={s} />
                  ))}
                  <h3>Further reading</h3>
                  <ul class="facts">
                    {SOURCES.map((s) => (
                      <li key={s.url}>
                        <a href={s.url} target="_blank" rel="noreferrer" style={{ color: 'var(--brass-hi)' }}>
                          {s.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </>
              ) : page === 'controls' ? (
                <>
                  <h2>Playing in this app</h2>
                  {CONTROLS.map((s) => (
                    <Section key={s.id} sec={s} />
                  ))}
                </>
              ) : guide ? (
                <>
                  <h2>
                    {guide.name} <span style={{ color: 'var(--ivory-3)', fontWeight: 500 }}>{guide.native}</span>
                  </h2>
                  <p>{guide.summary}</p>
                  <ul class="facts">
                    {guide.facts.map((f, i) => (
                      <li key={i}>
                        <RichText text={f} />
                      </li>
                    ))}
                  </ul>
                  {guide.sections.map((s) => (
                    <Section key={s.id} sec={s} />
                  ))}
                  <h3>Scoring</h3>
                  {guide.scoring.map((g, i) => (
                    <Scoring key={i} group={g} />
                  ))}
                  <h3>Choices this table makes</h3>
                  <ul class="facts">
                    {guide.houseRules.map((h, i) => (
                      <li key={i}>
                        <RichText text={h} />
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </article>
          </div>
        </div>
      </div>
    </div>
  );
}
