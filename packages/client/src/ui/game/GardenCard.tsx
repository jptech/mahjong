/** An in-hand reference for this table's card. Target diagrams are the engine's own. */
import { useMemo, useRef, useState } from 'preact/hooks';
import { AMERICAN_CARD, americanPlan, type PlayerView } from '@mahjong/engine';
import { stakesOf } from '../../state/match.ts';
import { dollars, pointValueOf } from '../../state/money.ts';
import { settings } from '../../state/settings.ts';
import { Tile, TileString } from '../Tile.tsx';

const categories = [...new Set(AMERICAN_CARD.map(line => line.category))];

export function GardenCard({ view }: { view: PlayerView }) {
  const ref = useRef<HTMLDialogElement>(null);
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
        <Tile kind={42} size={22} /> Garden card
      </button>
      <dialog ref={ref} class="plaque garden-card" aria-labelledby="garden-title" onClose={() => setOpen(false)}
        onKeyDown={e => e.stopPropagation()}>
        {open ? <>
          <header>
            <div class="row">
              <h2 id="garden-title">Garden card</h2>
              <button class="btn small quiet" onClick={() => ref.current?.close()}>Back to play</button>
            </div>
            {rack.length ? <div class="tiles" aria-label="Your rack">{rack.map(t => <Tile key={t} id={t} redFives={false} hl={plan?.keep.includes(t)} />)}</div> : null}
            <select value={filter} aria-label="Card category" onChange={e => {
              setFilter(e.currentTarget.value);
              ref.current?.scrollTo(0, 0);
            }}>
              <option value="">All {AMERICAN_CARD.length} hands</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </header>
          <div class="garden-lines">
            {plan && !filter && !plan.blocked ? <section class="garden-plan">
              <h3>Rack suggestion · {plan.name}</h3>
              <TileString notation={plan.example} />
              <p>Highlighted tiles fit this pattern. The picture shows the groups needed on your rack, excluding exposures.</p>
            </section> : null}
            <p>Original house card. Each line shows one example. Use jokers only in identical groups of three or more. A concealed hand may call only to win.{stakes > 1 ? ` The values are for ordinary stakes. Payments here are ×${stakes}.` : ''}{each ? ` A point is worth ${dollars(each)}.` : ''}</p>
            {AMERICAN_CARD.filter(line => !filter || line.category === filter).map(line =>
              <section key={line.key}>
                <h3>{line.name} <small>{line.concealed ? 'Concealed' : 'Open'} · {line.value} points</small></h3>
                <TileString notation={line.example} />
                <p>{line.description}</p>
              </section>
            )}
          </div>
        </> : null}
      </dialog>
    </>
  );
}
