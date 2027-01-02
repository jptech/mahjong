/** An in-hand reference for this table's card. Target diagrams are the engine's own. */
import { para, patternName, t } from '../../i18n/index.ts';
import { useMemo, useRef, useState } from 'preact/hooks';
import { AMERICAN_CARD, americanPlan, type PlayerView } from '@mahjong/engine';
import { stakesOf } from '../../state/match.ts';
import { dollars, pointValueOf } from '../../state/money.ts';
import { guide } from '../../rules/local.ts';
import { patternDescription } from '../../rules/scoring.ts';
import { settings } from '../../state/settings.ts';
import { Tile, TileString } from '../Tile.tsx';

const categories = [...new Set(AMERICAN_CARD.map(line => line.category))];

export function GardenCard({ view }: { view: PlayerView }) {
  const ref = useRef<HTMLDialogElement>(null);
  // the rule book has a group for each category, in the same order
  const cardTitles = guide('american').scoring;
  const stakes = stakesOf(view);
  const each = pointValueOf(view);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(false);
  const rack = useMemo(() => view.drawn === null ? view.hand : [...view.hand, view.drawn], [view]);
  const hints = settings.value.hints || settings.value.coach;
  const plan = useMemo(() => open && hints && view.seat !== null ? americanPlan(view, rack) : null, [view, rack, open, hints]);
  return (
    <>
      <button class="dora-card plaque garden-open" onClick={() => { setOpen(true); ref.current?.showModal(); }}>
        <Tile kind={42} size={22} /> {t('Garden card')}
      </button>
      <dialog ref={ref} class="plaque garden-card" aria-labelledby="garden-title" onClose={() => setOpen(false)}
        onKeyDown={e => e.stopPropagation()}>
        {open ? <>
          <header>
            <div class="row">
              <h2 id="garden-title">{t('Garden card')}</h2>
              <button class="btn small quiet" onClick={() => ref.current?.close()}>{t('Back to play')}</button>
            </div>
            {rack.length ? <div class="tiles" aria-label={t('Your rack')}>{rack.map(id => <Tile key={id} id={id} redFives={false} hl={plan?.keep.includes(id)} />)}</div> : null}
            <select value={filter} aria-label={t('Card category')} onChange={e => {
              setFilter(e.currentTarget.value);
              ref.current?.scrollTo(0, 0);
            }}>
              <option value="">{t('All {count} hands', { count: AMERICAN_CARD.length })}</option>
              {categories.map((c, i) => <option key={c} value={c}>{cardTitles[i]?.title ?? c}</option>)}
            </select>
          </header>
          <div class="garden-lines">
            {plan && !filter && !plan.blocked ? <section class="garden-plan">
              <h3>{t('Rack suggestion')} · {patternName(plan)}</h3>
              <TileString notation={plan.example} />
              <p>{t('Highlighted tiles fit this pattern. The picture shows the groups needed on your rack, excluding exposures.')}</p>
            </section> : null}
            <p>{para(
              t('Original house card. Each line shows one example. Use jokers only in identical groups of three or more. A concealed hand may call only to win.'),
              stakes > 1 && t('The values are for ordinary stakes. Payments here are ×{stakes}.', { stakes }),
              each > 0 && t('A point is worth {sum}.', { sum: dollars(each) }),
            )}</p>
            {AMERICAN_CARD.filter(line => !filter || line.category === filter).map(line =>
              <section key={line.key}>
                <h3>{patternName(line)} <small>{line.concealed ? t('Concealed') : t('Open##card')} · {t('{n} point|{n} points', { n: line.value })}</small></h3>
                <TileString notation={line.example} />
                <p>{patternDescription('american', line) ?? line.description}</p>
              </section>
            )}
          </div>
        </> : null}
      </dialog>
    </>
  );
}
