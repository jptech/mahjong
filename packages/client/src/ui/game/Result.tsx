/** The hand, scoring breakdown and settlement at the end of play. */
import { useEffect, useState } from 'preact/hooks';
import { doraFromIndicator, getVariant, kindOf, type Transfer, type HandResult, type Meld, type PlayerView, type Seat, type WinRecord } from '@mahjong/engine';
import type { GameSession } from '../../state/session.ts';
import { seatName } from '../../state/session.ts';
import { portrait } from '../art.ts';
import { go, returnTo, rulesPage, screen } from '../../state/app.ts';
import { settings } from '../../state/settings.ts';
import { brokeSeats, stakesOf } from '../../state/match.ts';
import { change, pointValueOf, sum, unitOf, worth, writer } from '../../state/money.ts';
import { standing, winnings } from '../../state/winnings.ts';
import { callWord } from '../../state/words.ts';
import { scoredSplit } from '../../rules/split.ts';
import { explainDraw, explainWin, patternDescription } from '../../rules/scoring.ts';
import { kindName } from '../../tiles/names.ts';
import { RichText, Tile } from '../Tile.tsx';
import { CountUp } from '../CountUp.tsx';
import { LessonDone } from './Coach.tsx';

const ABORT_TEXT: Record<string, string> = {
  kyuushu: 'Nine different terminals and honors were declared, so the hand is redealt.',
  suufon: 'All four players discarded the same wind on the first turn.',
  suucha: 'All four players declared riichi.',
  suukaikan: 'Four kans were declared by different players.',
  sanchahou: 'Three players called ron on the same tile.',
};

/** In a bloody battle some have already won when the wall runs out. The notes below name the others who were ready. */
function stillIn(result: HandResult): string {
  const others = result.wins.length === 2 ? 'two' : 'three';
  const none = result.wins.length === 2 ? ', and neither was ready' : ', and none of them was ready';
  return `The wall ran out with ${others} players still in${result.tenpai.length ? '' : none}.`;
}

function MeldTiles({ m, redFives, owner, players }: { m: Meld; redFives: boolean; owner: number; players: number }) {
  const offset = m.from !== undefined ? (m.from - owner + players) % players : -1;
  const rel = offset === players - 1 ? 3 : offset;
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

function Indicator({ id, redFives, kita }: { id: number; redFives: boolean; kita: boolean }) {
  return (
    <span class="tiles">
      <Tile id={id} size={22} redFives={redFives} />
      <span aria-label="indicates">→</span>
      <Tile kind={doraFromIndicator(kindOf(id), kita)} size={22} />
    </span>
  );
}

/** Is this tile of the hand standing in for another? */
interface Stand { id: number; win: boolean; as?: number }

function WinHand({ w, redFives, view }: { w: WinRecord; redFives: boolean; view: PlayerView }) {
  const split = scoredSplit(w);
  const concealed = w.hand.filter((t) => t !== w.tile).sort((a, b) => kindOf(a) - kindOf(b) || a - b);
  return (
    <div class="result-hand">
      <span class={`tiles${split ? ' grouped' : ''}`} aria-label={split ? 'The winning hand, in the sets it was scored as' : 'The winning hand'}>
        {split ? (
          split.map((g, i) => (
            <span class="tiles" key={i}>
              {g.map((t: Stand) => (
                <span key={t.id} class={t.as === undefined ? undefined : 'stands-in'}>
                  <Tile id={t.id} redFives={redFives} hl={t.win} title={t.as === undefined ? undefined : `${kindName(kindOf(t.id))}, wild, as ${kindName(t.as)}`} />
                  {t.as === undefined ? null : <Tile kind={t.as} redFives={redFives} size={13} />}
                </span>
              ))}
            </span>
          ))
        ) : (
          <>
            {concealed.map((t) => (
              <Tile key={t} id={t} redFives={redFives} />
            ))}
            <span class="gap" />
            <Tile id={w.tile} redFives={redFives} hl />
          </>
        )}
        {w.melds.map((m, i) => (
          <MeldTiles players={view.players.length} key={i} m={m} redFives={redFives} owner={w.seat} />
        ))}
        {w.flowers.length ? (
          <span class="tiles">
            {w.flowers.map((t) => (
              <Tile key={t} id={t} size={26} />
            ))}
          </span>
        ) : null}
      </span>
      {w.wild !== undefined && w.hand.some((t) => kindOf(t) === w.wild) ? (
        <div class="result-dora"><span class="tiles">Wild tile <Tile kind={w.wild} size={22} /></span></div>
      ) : null}
      {w.doraIndicators.length ? (
        <div class="result-dora">
          {[w.doraIndicators, w.uraIndicators].map((ids, i) => ids.length > 0 && (
            <span class="tiles" key={i}>
              {i === 0 ? 'Indicator → Dora' : 'Hidden → Ura dora'}
              {ids.map((id) => <Indicator kita={view.players.length === 3} key={id} id={id} redFives={redFives} />)}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function itemValue(value: number, unit: string, limit?: boolean): string {
  if (value === 1 && unit === 'units') return '1 unit';
  if (value === 1 && unit === 'doubles') return '1 double';
  if (unit === 'times') return `×${value}`;
  if (unit === '×') return value > 1 ? `Yakuman ×${value}` : 'Yakuman';
  if (unit === 'flowers' && value === 1) return '1 flower';
  if (limit && unit === 'pts') return 'Limit';
  if (limit) return `${value} ${unit} (limit)`;
  return `${value} ${unit}`;
}

const reasons: Record<string, string> = {
  tsumo: 'Self-draw', ron: 'Discard', 'self-drawn': 'Self-draw', discard: 'Discard', share: 'Shared payment',
  base: 'Base payment', pao: 'Liability', honba: 'Repeat bonus', 'riichi sticks': 'Riichi sticks', 'call transfer': 'Kong income',
  'noten penalty': 'Not ready', 'nagashi mangan': 'Nagashi mangan', 'flower pig': 'Missing suit penalty',
  'not ready': 'Not ready', 'kong refund': 'Kong refund', kong: 'Kong', 'robbed kong': 'Robbed kong',
  'everyone pays': 'Everyone pays', 'score difference': 'Score difference', 'hand value': 'Hand value', responsibility: 'Responsibility',
  'revealed liability': 'For the other opponent', 'first reveal': 'Revealed first',
};

function Transfers({ s, view, transfers, showRecipient, robbery }: { s: GameSession; view: PlayerView; transfers: Transfer[]; showRecipient?: boolean; robbery?: string }) {
  const name = (seat: Transfer['from']) => seat === 'pot' ? 'Table' : seatName(s, seat);
  const reason = (t: Transfer) => robbery && (t.reason === 'ron' || t.reason === 'discard') ? robbery : reasons[t.reason] ?? t.reason.charAt(0).toUpperCase() + t.reason.slice(1);
  return (
    <ul class="score-lines">
      {transfers.map((t, i) => (
        <li key={i}>
          <span>{name(t.from)}{showRecipient && ` → ${name(t.to)}`} <small>{reason(t)}</small></span>
          <b class="num">{sum(view, t.amount)}</b>
        </li>
      ))}
    </ul>
  );
}

function WinDetail({ s, view, w }: { s: GameSession; view: PlayerView; w: WinRecord }) {
  const v = getVariant(view.variant);
  const redFives = v.coreRules(view.config.opts).redFives;
  const [expanded, setExpanded] = useState(!!s.tutorial || settings.value.coach);
  const stakes = stakesOf(view);
  const gained = w.transfers.filter((t) => t.to === w.seat).reduce((a, t) => a + t.amount, 0);
  const scores = w.evaluation.extra?.scores;
  const differences = w.transfers.filter(t => t.to !== w.seat);
  const kong = callWord(view.variant, 'kan').toLowerCase();
  const owner = w.from === view.seat ? 'your' : w.from !== null ? `${seatName(s, w.from)}’s` : '';
  const how = w.tsumo ? 'Self-drawn' : w.robbedKita ? `On ${owner} North extraction` : w.robbedKong ? `Robbed ${owner} ${kong}` : `On ${owner} discard`;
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
            {getVariant(view.variant).coreRules(view.config.opts).riichi && han !== undefined && fu !== undefined && !w.evaluation.title.includes('han') ? ` · ${han} han ${fu} fu` : ''}
          </p>
        </div>
        <div class="value">
          <b class="num">
            <CountUp value={gained * unitOf(view)} from={0} ms={(pointValueOf(view) ? 1100 : 650) + w.evaluation.grade * 250} prefix="+" format={writer(view)} />
          </b>
          <small>{w.evaluation.title}{stakes > 1 ? ` · ×${stakes} stakes` : ''}</small>
        </div>
      </div>
      <WinHand view={view} w={w} redFives={redFives} />
      <div class="score-guide">
        <button class="score-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span>How this hand scored</span>
          <small>{expanded ? 'Hide details' : 'Show details'} <span aria-hidden="true">{expanded ? '−' : '+'}</span></small>
        </button>
        <div class={expanded ? 'score-columns' : ''}>
          <ul class="score-lines patterns">
            {w.evaluation.items.map((it) => {
              const description = expanded && patternDescription(view.variant, it);
              return (
                <li key={it.key}>
                  <span>{it.name} <small>{it.native}</small></span>
                  <b class="num">{itemValue(it.value, it.unit, it.limit)}</b>
                  {description && <p><RichText text={description} size={16} /></p>}
                </li>
              );
            })}
            {!w.evaluation.items.length && w.evaluation.summary.tai !== undefined ? (
              <li><span>Base payment only</span><b class="num">0 tai</b></li>
            ) : !w.evaluation.items.length && (
              <li>
                <span>Plain hand <small>雞糊</small></span>
                <b class="num">0 faan</b>
                <p>A complete hand with no scoring pattern. It wins only where the minimum is set to 0 faan.</p>
              </li>
            )}
          </ul>
          {expanded && (
            <div class="score-math">
              {explainWin(view, w).map((line) => <p key={line}>{line}</p>)}
              <h3>{w.seat === view.seat ? 'Payments to you' : `Payments to ${seatName(s, w.seat)}`}</h3>
              <Transfers s={s} view={view} transfers={w.transfers.filter(t => t.to === w.seat)} robbery={w.robbedKong ? `Robbed ${kong}` : undefined} />
              <div class="score-sum">Total received <b class="num">{change(view, gained)}</b></div>
              {Array.isArray(scores) && <>
                <h3>Other hands</h3>
                <p>{view.players.filter(p => p.seat !== w.seat).map(p => `${seatName(s, p.seat)} ${sum(view, scores[p.seat])}`).join(' · ')}</p>
                {!!differences.length && <Transfers s={s} view={view} transfers={differences} showRecipient />}
              </>}
            </div>
          )}
        </div>
      </div>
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
              {sum(view, result.points[p.seat] ?? p.points)}{' '}
              {d !== 0 ? <span class={`delta ${d > 0 ? 'up' : 'down'}`}>{change(view, d)}</span> : null}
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
      if (screen.value !== 'game' || e.target instanceof HTMLButtonElement) return;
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
    <button class="btn primary" onClick={() => s.act({ type: 'continue' })}>
      {label}
    </button>
  );
}

/** "Lady Crane is below zero", "You and Lady Crane are below zero". */
function goneBroke(s: GameSession, seats: Seat[]): string {
  const names = seats.map((x) => seatName(s, x));
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `${list} ${names.length > 1 || names[0] === 'You' ? 'are' : 'is'} below zero`;
}

export function ResultOverlay({ s, view }: { s: GameSession; view: PlayerView }) {
  const result = view.phase === 'handEnd' ? view.lastResult : null;
  const lessonWin = s.tutorial?.complete.value ? s.tutorial.win : null;
  const [tab, setTab] = useState(0);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setTab(0);
    setHidden(false);
  }, [result, s]);
  // The table has a moment to itself before the sheet comes up. Anyone in a hurry can cut it short.
  const waiting = !!result && !s.showResult.value;
  useEffect(() => {
    if (!waiting) return;
    const t0 = performance.now();
    const skip = (e: Event) => {
      if (performance.now() - t0 < 400 || screen.value !== 'game') return;
      if (e instanceof KeyboardEvent && (e.repeat || (e.key !== 'Enter' && e.key !== ' '))) return;
      if (e.target instanceof Element && e.target.closest('button, .drawer, .overlay')) return;
      e.preventDefault();
      s.showResult.value = true;
    };
    window.addEventListener('click', skip);
    window.addEventListener('keydown', skip);
    return () => {
      window.removeEventListener('click', skip);
      window.removeEventListener('keydown', skip);
    };
  }, [waiting, s]);
  if (!s.showResult.value || (!result && !lessonWin)) return null;
  if (hidden) {
    return (
      <div class="banner plaque" style={{ top: 'auto', bottom: '24px' }}>
        <button class="btn small primary" onClick={() => setHidden(false)}>
          Show results
        </button>
      </div>
    );
  }
  const stakes = stakesOf(view);
  const staked = stakes > 1 ? ` These amounts include the ×${stakes} stakes.` : '';
  const broke = result ? brokeSeats(view, result.points) : [];
  const wins = result?.wins ?? (lessonWin ? [lessonWin] : []);
  const w = wins[Math.min(tab, wins.length - 1)];
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Hand result">
      <div class="result plaque">
        {w && (
          <>
            {wins.length > 1 ? (
              <div class="result-tabs segmented" role="tablist">
                {wins.map((x, i) => (
                  <button key={i} role="tab" aria-selected={i === tab} onClick={() => setTab(i)}>
                    {seatName(s, x.seat)}
                  </button>
                ))}
              </div>
            ) : null}
            <WinDetail key={w.seat} s={s} view={view} w={w} />
          </>
        )}
        {result && result.kind !== 'win' && (
          <div class="result-head">
            <div>
              <h2>{result.kind === 'abortive' ? 'Hand abandoned' : 'Exhaustive draw'}</h2>
              <p>
                {result.kind === 'abortive'
                  ? ABORT_TEXT[result.abortive ?? ''] ?? 'The hand ends without a winner.'
                  : !result.wins.length && !result.tenpai.length && !result.transfers.length
                    ? 'The wall ran out without a winner. There is no draw payment.'
                  : result.wins.length
                    ? stillIn(result)
                  : result.tenpai.length
                    ? `The wall ran out with no winner. Ready: ${result.tenpai.map((x) => seatName(s, x)).join(', ')}.`
                    : 'The wall ran out without a winner.'}
              </p>
            </div>
          </div>
        )}
        {result?.notes.length ? (
          <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--ivory-2)' }}>
            {result.notes.map((n, i) => (
              <li key={i}>{n.seat !== null ? `${seatName(s, n.seat)}: ${n.text}` : n.text}</li>
            ))}
          </ul>
        ) : null}
        {result?.kongPayments && (
          <div class="score-math">
            <h3>Kong payments</h3>
            <p>Paid during play and included in the hand totals below.{staked}</p>
            <Transfers s={s} view={view} transfers={result.kongPayments} showRecipient />
          </div>
        )}
        {result && result.transfers.length > 0 && (
          <div class="score-math">
            <h3>Draw payments</h3>
            {explainDraw(result.transfers).map((line) => <p key={line}>{line}</p>)}
            {staked ? <p>{staked.trim()}</p> : null}
            <Transfers s={s} view={view} transfers={result.transfers} showRecipient />
          </div>
        )}
        {result && (
          <div class="hand-net">
            <h3>Scores after the hand</h3>
            {view.players.some((p) => p.riichi?.accepted) && <p>Each riichi declaration costs {worth(view, 1000)}. The hand totals below include that cost.</p>}
            <Payments s={s} view={view} result={result} />
          </div>
        )}
        <div class="result-foot">
          <span class="note">{broke.length ? `${goneBroke(s, broke)}, so the match ends here.` : result?.dealerRepeats ? 'The dealer keeps the deal.' : ''}</span>
          <button class="btn quiet small" onClick={() => {
            rulesPage.value = view.variant;
            returnTo.value = 'game';
            go('rules');
          }}>Rule book</button>
          <button class="btn quiet small" onClick={() => setHidden(true)}>
            View table
          </button>
          {s.tutorial ? null : <ContinueButton s={s} label={view.over || broke.length ? 'See final standings' : 'Next hand'} />}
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
  const rules = getVariant(view.variant).coreRules(view.config.opts);
  const broke = brokeSeats(view, view.players.map((p) => p.points));
  const money = pointValueOf(view) > 0;
  const record = money && s.transport.kind === 'local' ? winnings.value : null;
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Final standings">
      <div class="result plaque">
        <div class="result-head">
          <div>
            <h2>Final standings</h2>
            <p>
              {getVariant(view.variant).name}, {view.handsPlayed === 1 ? 'one hand' : `${view.handsPlayed} hands`} played.
              {broke.length ? ` ${goneBroke(s, broke)}, which ended the match.` : ''}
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
                  {sum(view, x.points)}
                  {/* without a stack to start from, the total already is the change */}
                  {money && rules.startingPoints ? <small class={`delta ${x.points < rules.startingPoints ? 'down' : 'up'}`}>{change(view, x.points - rules.startingPoints)}</small> : null}
                  {rules.riichi ? <small>{x.score > 0 ? `+${x.score.toFixed(1)}` : x.score.toFixed(1)} after uma</small> : null}
                  {rules.placementPoints && <small>{x.score.toLocaleString('en-US', { maximumFractionDigits: 2 })} table {x.score === 1 ? 'point' : 'points'}</small>}
                </span>
              </div>
            ))}
        </div>
        {record ? <p class="winnings">{standing(record)} after {record.matches === 1 ? 'your first match' : `${record.matches} matches`} for money against the house.</p> : null}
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
