import { useEffect, useState } from 'preact/hooks';
import { getVariant, kindOf, type HandResult, type Meld, type PlayerView, type WinRecord } from '@mahjong/engine';
import type { GameSession } from '../../state/session.ts';
import { seatName } from '../../state/session.ts';
import { portrait } from '../art.ts';
import { Tile } from '../Tile.tsx';
import { LessonDone } from './Coach.tsx';

const ABORT_TEXT: Record<string, string> = {
  kyuushu: 'Nine different terminals and honors were declared, so the hand is redealt.',
  suufon: 'All four players discarded the same wind on the first turn.',
  suucha: 'All four players declared riichi.',
  suukaikan: 'Four kans were declared by different players.',
  sanchahou: 'Three players called ron on the same tile.',
};

function MeldTiles({ m, redFives, owner }: { m: Meld; redFives: boolean; owner: number }) {
  const rel = m.from !== undefined ? (m.from - owner + 4) % 4 : -1;
  const tiles = m.tiles.slice().sort((a, b) => a - b);
  return (
    <span class="tiles">
      {tiles.map((t, i) => (
        <Tile
          key={t}
          id={t}
          redFives={redFives}
          back={m.type === 'ankan' && (i === 0 || i === 3)}
          side={m.called === t && rel >= 0}
        />
      ))}
    </span>
  );
}

function WinHand({ w, redFives }: { w: WinRecord; redFives: boolean }) {
  const concealed = w.hand.filter((t) => t !== w.tile).sort((a, b) => kindOf(a) - kindOf(b) || a - b);
  return (
    <div class="result-hand">
      <span class="tiles">
        {concealed.map((t) => (
          <Tile key={t} id={t} redFives={redFives} />
        ))}
        <span class="gap" />
        <Tile id={w.tile} redFives={redFives} hl />
        {w.melds.map((m, i) => (
          <>
            <span class="gap" />
            <MeldTiles key={i} m={m} redFives={redFives} owner={w.seat} />
          </>
        ))}
        {w.flowers.length ? (
          <>
            <span class="gap" />
            {w.flowers.map((t) => (
              <Tile key={t} id={t} size={26} />
            ))}
          </>
        ) : null}
      </span>
      {w.doraIndicators.length ? (
        <div class="result-dora">
          <span>Dora indicators</span>
          <span class="tiles">
            {w.doraIndicators.map((t) => (
              <Tile key={t} id={t} size={24} redFives={redFives} />
            ))}
          </span>
          {w.uraIndicators.length ? (
            <>
              <span class="ura">Ura dora indicators</span>
              <span class="tiles">
                {w.uraIndicators.map((t) => (
                  <Tile key={t} id={t} size={24} redFives={redFives} />
                ))}
              </span>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function itemValue(value: number, unit: string, limit?: boolean): string {
  if (unit === '×') return value > 1 ? `Yakuman ×${value}` : 'Yakuman';
  if (limit && unit === 'pts') return 'Limit';
  if (limit) return `${value} ${unit} (limit)`;
  return `${value} ${unit}`;
}

function WinDetail({ s, view, w }: { s: GameSession; view: PlayerView; w: WinRecord }) {
  const v = getVariant(view.variant);
  const redFives = v.coreRules(view.config.opts).redFives;
  const gained = w.transfers.filter((t) => t.to === w.seat).reduce((a, t) => a + t.amount, 0);
  const how = w.tsumo ? 'Self-drawn' : `On ${seatName(s, w.from!)}'s discard`;
  const fu = w.evaluation.summary['fu'];
  const han = w.evaluation.summary['han'];
  return (
    <>
      <div class="result-head">
        <img src={portrait(s.seats.value[w.seat]?.avatar)} alt="" />
        <div>
          <h2>{seatName(s, w.seat) === 'You' ? 'You win' : `${seatName(s, w.seat)} wins`}</h2>
          <p>
            {how}
            {view.variant === 'riichi' && han !== undefined && fu !== undefined && !w.evaluation.items.some((i) => i.unit === '×') ? `, ${han} han ${fu} fu` : ''}
          </p>
        </div>
        <div class="value">
          <b class="num">{gained.toLocaleString('en-US')}</b>
          <small>{w.evaluation.title}</small>
        </div>
      </div>
      <WinHand w={w} redFives={redFives} />
      <dl class="yaku">
        {w.evaluation.items.map((it) => (
          <>
            <dt key={`${it.key}-t`}>
              <span>{it.name}</span>
              {it.native ? <span class="native">{it.native}</span> : null}
            </dt>
            <dd key={`${it.key}-d`} class="num">
              {itemValue(it.value, it.unit, it.limit)}
            </dd>
          </>
        ))}
      </dl>
    </>
  );
}

function Payments({ s, view, result }: { s: GameSession; view: PlayerView; result: HandResult }) {
  return (
    <div class="payments">
      {view.players.map((p) => {
        const d = result.deltas[p.seat] ?? 0;
        return (
          <div key={p.seat}>
            <img src={portrait(s.seats.value[p.seat]?.avatar)} alt="" />
            <span class="n">{seatName(s, p.seat)}</span>
            <span class="p num">
              {(result.points[p.seat] ?? p.points).toLocaleString('en-US')}{' '}
              {d !== 0 ? <span class={`delta ${d > 0 ? 'up' : 'down'}`}>{d > 0 ? `+${d.toLocaleString('en-US')}` : d.toLocaleString('en-US')}</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ContinueButton({ s, label }: { s: GameSession; label: string }) {
  const o = s.options.value;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && s.options.value?.kind === 'continue') {
        e.preventDefault();
        s.act({ type: 'continue' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s]);
  if (o?.kind !== 'continue') return <span class="note">Waiting for the other players…</span>;
  return (
    <button class="btn primary" autoFocus onClick={() => s.act({ type: 'continue' })}>
      {label}
    </button>
  );
}

export function ResultOverlay({ s, view }: { s: GameSession; view: PlayerView }) {
  const result = view.lastResult;
  const [tab, setTab] = useState(0);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setTab(0);
    setHidden(false);
  }, [result]);
  if (!result || !s.showResult.value || view.phase !== 'handEnd') return null;
  if (hidden) {
    return (
      <div class="banner plaque" style={{ top: 'auto', bottom: '24px' }}>
        <button class="btn small primary" onClick={() => setHidden(false)}>
          Show results
        </button>
      </div>
    );
  }
  const wins = result.wins;
  const w = wins[Math.min(tab, wins.length - 1)];
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Hand result">
      <div class="result plaque">
        {result.kind === 'win' && w ? (
          <>
            {wins.length > 1 ? (
              <div class="result-tabs segmented" role="tablist">
                {wins.map((x, i) => (
                  <button key={i} role="tab" aria-pressed={i === tab} onClick={() => setTab(i)}>
                    {seatName(s, x.seat)}
                  </button>
                ))}
              </div>
            ) : null}
            <WinDetail s={s} view={view} w={w} />
          </>
        ) : (
          <div class="result-head">
            <div>
              <h2>{result.kind === 'abortive' ? 'Hand abandoned' : 'Exhaustive draw'}</h2>
              <p>
                {result.kind === 'abortive'
                  ? ABORT_TEXT[result.abortive ?? ''] ?? 'The hand ends without a winner.'
                  : result.tenpai.length
                    ? `Ready: ${result.tenpai.map((x) => seatName(s, x)).join(', ')}.`
                    : 'Nobody was ready.'}
              </p>
            </div>
          </div>
        )}
        {result.notes.length ? (
          <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--ivory-2)' }}>
            {result.notes.map((n, i) => (
              <li key={i}>{n.seat !== null ? `${seatName(s, n.seat)}: ${n.text}` : n.text}</li>
            ))}
          </ul>
        ) : null}
        <Payments s={s} view={view} result={result} />
        <div class="result-foot">
          <span class="note">{result.dealerRepeats ? 'The dealer keeps the deal.' : ''}</span>
          <button class="btn quiet small" onClick={() => setHidden(true)}>
            View table
          </button>
          {s.tutorial ? null : <ContinueButton s={s} label={view.over ? 'See final standings' : 'Next hand'} />}
        </div>
        {s.tutorial?.complete.value ? (
          <div class="result-lesson">
            <LessonDone t={s.tutorial} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function GameOver({ s, view, onLeave, onRematch }: { s: GameSession; view: PlayerView; onLeave: () => void; onRematch?: () => void }) {
  const st = view.standings;
  if (!st || view.phase !== 'gameEnd') return null;
  const scored = view.variant === 'riichi';
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Final standings">
      <div class="result plaque">
        <div class="result-head">
          <div>
            <h2>Final standings</h2>
            <p>
              {getVariant(view.variant).name}, {view.handsPlayed} hands played
            </p>
          </div>
        </div>
        <div class="standings">
          {st
            .slice()
            .sort((a, b) => a.rank - b.rank)
            .map((x) => (
              <div key={x.seat} class={`standing${x.rank === 1 ? ' first' : ''}`}>
                <span class="rank">{x.rank}</span>
                <img src={portrait(s.seats.value[x.seat]?.avatar)} alt="" />
                <b>{seatName(s, x.seat)}</b>
                <span class="final num">
                  {x.points.toLocaleString('en-US')}
                  {scored ? <small>{x.score > 0 ? `+${x.score.toFixed(1)}` : x.score.toFixed(1)} after uma</small> : null}
                </span>
              </div>
            ))}
        </div>
        <div class="result-foot">
          <button class="btn quiet" onClick={onLeave}>
            Back to the title
          </button>
          {onRematch ? (
            <button class="btn primary" onClick={onRematch}>
              Play again
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
