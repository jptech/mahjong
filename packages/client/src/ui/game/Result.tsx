/** The hand, scoring breakdown and settlement at the end of play. */
import { both, label, listed, nativeName, pack, para, patternName, t, tr, type MessageKey } from '../../i18n/index.ts';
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
import { callWord, wildWord } from '../../state/words.ts';
import { scoredSplit } from '../../rules/split.ts';
import { explainDraw, explainWin, patternDescription } from '../../rules/scoring.ts';
import { kindName } from '../../tiles/names.ts';
import { RichText, Tile } from '../Tile.tsx';
import { CountUp } from '../CountUp.tsx';
import { LessonDone } from './Coach.tsx';

const ABORT_TEXT: Record<string, MessageKey> = {
  kyuushu: 'Nine different terminals and honors were declared, so the hand is redealt.',
  suufon: 'All four players discarded the same wind on the first turn.',
  suucha: 'All four players declared riichi.',
  suukaikan: 'Four kans were declared by different players.',
  sanchahou: 'Three players called ron on the same tile.',
};

function abortText(result: HandResult): string {
  const why = ABORT_TEXT[result.abortive ?? ''];
  return why ? label(why) : t('The hand ends without a winner.');
}

/** In a bloody battle some have already won when the wall runs out. The notes below name the others who were ready. */
function stillIn(result: HandResult): string {
  if (result.wins.length === 2) {
    return result.tenpai.length ? t('The wall ran out with two players still in.') : t('The wall ran out with two players still in, and neither was ready.');
  }
  return result.tenpai.length ? t('The wall ran out with three players still in.') : t('The wall ran out with three players still in, and none of them was ready.');
}

function MeldTiles({ m, redFives, owner, players }: { m: Meld; redFives: boolean; owner: number; players: number }) {
  const offset = m.from !== undefined ? (m.from - owner + players) % players : -1;
  const rel = offset === players - 1 ? 3 : offset;
  const tiles = m.tiles.slice().sort((a, b) => a - b);
  return (
    <span class="tiles">
      {tiles.map((id, i) => (
        <Tile
          key={id}
          id={id}
          redFives={redFives}
          back={m.type === 'ankan' && (i === 0 || i === 3)}
          side={m.called === id && rel >= 0}
        />
      ))}
    </span>
  );
}

function Indicator({ id, redFives, kita }: { id: number; redFives: boolean; kita: boolean }) {
  return (
    <span class="tiles">
      <Tile id={id} size={22} redFives={redFives} />
      <span aria-label={t('indicates')}>→</span>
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
      <span class={`tiles${split ? ' grouped' : ''}`} aria-label={split ? t('The winning hand, in the sets it was scored as') : t('The winning hand')}>
        {split ? (
          split.map((g, i) => (
            <span class="tiles" key={i}>
              {g.map((x: Stand) => (
                <span key={x.id} class={x.as === undefined ? undefined : 'stands-in'}>
                  <Tile id={x.id} redFives={redFives} hl={x.win} title={x.as === undefined ? undefined : t('{tile}, wild, as {other}', { tile: kindName(kindOf(x.id)), other: kindName(x.as) })} />
                  {x.as === undefined ? null : <Tile kind={x.as} redFives={redFives} size={13} />}
                </span>
              ))}
            </span>
          ))
        ) : (
          <>
            {concealed.map((id) => (
              <Tile key={id} id={id} redFives={redFives} />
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
            {w.flowers.map((id) => (
              <Tile key={id} id={id} size={26} />
            ))}
          </span>
        ) : null}
      </span>
      {w.wild !== undefined && w.hand.some((t) => kindOf(t) === w.wild) ? (
        <div class="result-dora"><span class="tiles">{pack() ? wildWord(view.variant) : 'Wild tile'} <Tile kind={w.wild} size={22} /></span></div>
      ) : null}
      {w.doraIndicators.length ? (
        <div class="result-dora">
          {[w.doraIndicators, w.uraIndicators].map((ids, i) => ids.length > 0 && (
            <span class="tiles" key={i}>
              {i === 0 ? t('Indicator → Dora') : t('Hidden → Ura dora')}
              {ids.map((id) => <Indicator kita={view.players.length === 3} key={id} id={id} redFives={redFives} />)}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function itemValue(value: number, unit: string, limit?: boolean): string {
  if (unit === 'times') return `×${value}`;
  if (unit === '×') return tr(value > 1 ? `Yakuman ×${value}` : 'Yakuman');
  if (limit && unit === 'pts') return t('Limit');
  const amount = tr(`${value} ${value === 1 && ['units', 'doubles', 'flowers'].includes(unit) ? unit.slice(0, -1) : unit}`);
  return limit ? t('{value} (limit)', { value: amount }) : amount;
}

const reasons: Record<string, MessageKey> = {
  tsumo: 'Self-draw', ron: 'Discard', 'self-drawn': 'Self-draw', discard: 'Discard', share: 'Shared payment',
  base: 'Base payment', pao: 'Liability', honba: 'Repeat bonus', 'riichi sticks': 'Riichi sticks', 'call transfer': 'Kong income',
  'noten penalty': 'Not ready', 'nagashi mangan': 'Nagashi mangan', 'flower pig': 'Missing suit penalty',
  'not ready': 'Not ready', 'kong refund': 'Kong refund', kong: 'Kong', 'robbed kong': 'Robbed kong',
  'everyone pays': 'Everyone pays', 'score difference': 'Score difference', 'hand value': 'Hand value', responsibility: 'Responsibility',
  'revealed liability': 'For the other opponent', 'first reveal': 'Revealed first',
};

function Transfers({ s, view, transfers, showRecipient, robbery }: { s: GameSession; view: PlayerView; transfers: Transfer[]; showRecipient?: boolean; robbery?: string }) {
  const name = (seat: Transfer['from']) => seat === 'pot' ? t('Table##pot') : seatName(s, seat);
  const reason = (x: Transfer) => {
    if (robbery && (x.reason === 'ron' || x.reason === 'discard')) return robbery;
    const known = reasons[x.reason];
    return known ? label(known) : tr(x.reason.charAt(0).toUpperCase() + x.reason.slice(1));
  };
  return (
    <ul class="score-lines">
      {transfers.map((x, i) => (
        <li key={i}>
          <span>{name(x.from)}{showRecipient && ` → ${name(x.to)}`} <small>{reason(x)}</small></span>
          <b class="num">{sum(view, x.amount)}</b>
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
  const from = { name: w.from !== null ? seatName(s, w.from) : '' };
  const yours = w.from === view.seat;
  const how = w.from === null ? t('Self-drawn')
    : w.robbedKita ? (yours ? t('On your North extraction') : t('On {name}’s North extraction', from))
    : w.robbedKong ? (yours ? t('Robbed your {kong}', { kong }) : t('Robbed {name}’s {kong}', { ...from, kong }))
    : yours ? t('On your discard') : t('On {name}’s discard', from);
  const title = tr(w.evaluation.title);
  const fu = w.evaluation.summary['fu'];
  const han = w.evaluation.summary['han'];
  return (
    <>
      <div class="result-head">
        <img src={portrait(s.seats.value[w.seat]?.avatar)} alt="" />
        <div>
          <h2>{s.seats.value[w.seat]?.you ? t('You win') : t('{name} wins', { name: seatName(s, w.seat) })}</h2>
          <p>
            {how}
            {getVariant(view.variant).coreRules(view.config.opts).riichi && han !== undefined && fu !== undefined && !w.evaluation.title.includes('han') ? ` · ${tr(`${han} han ${fu} fu`)}` : ''}
          </p>
        </div>
        <div class="value">
          <b class="num">
            <CountUp value={gained * unitOf(view)} from={0} ms={(pointValueOf(view) ? 1100 : 650) + w.evaluation.grade * 250} prefix="+" format={writer(view)} />
          </b>
          <small>{title}{stakes > 1 ? ` · ${t('×{stakes} stakes', { stakes })}` : ''}</small>
        </div>
      </div>
      <WinHand view={view} w={w} redFives={redFives} />
      <div class="score-guide">
        <button class="score-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span>{t('How this hand scored')}</span>
          <small>{expanded ? t('Hide details') : t('Show details')} <span aria-hidden="true">{expanded ? '−' : '+'}</span></small>
        </button>
        <div class={expanded ? 'score-columns' : ''}>
          <ul class="score-lines patterns">
            {w.evaluation.items.map((it) => {
              const description = expanded && patternDescription(view.variant, it);
              return (
                <li key={it.key}>
                  <span>{patternName(it)} <small>{nativeName(it)}</small></span>
                  <b class="num">{itemValue(it.value, it.unit, it.limit)}</b>
                  {description && <p><RichText text={description} size={16} /></p>}
                </li>
              );
            })}
            {!w.evaluation.items.length && w.evaluation.summary.tai !== undefined ? (
              <li><span>{t('Base payment only')}</span><b class="num">{tr('0 tai')}</b></li>
            ) : !w.evaluation.items.length && (
              <li>
                <span>{t('Plain hand')} <small>{nativeName({ native: '雞糊' })}</small></span>
                <b class="num">{tr('0 faan')}</b>
                <p>{t('A complete hand with no scoring pattern. It wins only where the minimum is set to 0 faan.')}</p>
              </li>
            )}
          </ul>
          {expanded && (
            <div class="score-math">
              {explainWin(view, w).map((line) => <p key={line}>{line}</p>)}
              <h3>{w.seat === view.seat ? t('Payments to you') : t('Payments to {name}', { name: seatName(s, w.seat) })}</h3>
              <Transfers s={s} view={view} transfers={w.transfers.filter(t => t.to === w.seat)} robbery={w.robbedKong ? t('Robbed {kong}', { kong }) : undefined} />
              <div class="score-sum">{t('Total received')} <b class="num">{change(view, gained)}</b></div>
              {Array.isArray(scores) && <>
                <h3>{t('Other hands')}</h3>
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
  if (o?.kind !== 'continue') return <span class="note">{t('Waiting for the other players…')}</span>;
  return (
    <button class="btn primary" onClick={() => s.act({ type: 'continue' })}>
      {label}
    </button>
  );
}

/** "Lady Crane is below zero", "You and Lady Crane are below zero". */
function goneBroke(s: GameSession, seats: Seat[]): string {
  const names = seats.map((x) => seatName(s, x));
  if (names.length > 1) return t('{names} are below zero', { names: both(names) });
  return s.seats.value[seats[0]!]?.you ? t('You are below zero') : t('{name} is below zero', { name: names[0]! });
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
          {t('Show results')}
        </button>
      </div>
    );
  }
  const stakes = stakesOf(view);
  const staked = stakes > 1 && t('These amounts include the ×{stakes} stakes.', { stakes });
  const broke = result ? brokeSeats(view, result.points) : [];
  const wins = result?.wins ?? (lessonWin ? [lessonWin] : []);
  const w = wins[Math.min(tab, wins.length - 1)];
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-label={t('Hand result')}>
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
              <h2>{result.kind === 'abortive' ? t('Hand abandoned') : t('Exhaustive draw')}</h2>
              <p>
                {result.kind === 'abortive'
                  ? abortText(result)
                  : !result.wins.length && !result.tenpai.length && !result.transfers.length
                    ? t('The wall ran out without a winner. There is no draw payment.')
                  : result.wins.length
                    ? stillIn(result)
                  : result.tenpai.length
                    ? t('The wall ran out with no winner. Ready: {names}.', { names: listed(result.tenpai.map((x) => seatName(s, x))) })
                    : t('The wall ran out without a winner.')}
              </p>
            </div>
          </div>
        )}
        {result?.notes.length ? (
          <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--ivory-2)' }}>
            {result.notes.map((n, i) => (
              <li key={i}>{n.seat !== null ? t('{name}: {news}', { name: seatName(s, n.seat), news: tr(n.text) }) : tr(n.text)}</li>
            ))}
          </ul>
        ) : null}
        {result?.kongPayments && (
          <div class="score-math">
            <h3>{t('Kong payments')}</h3>
            <p>{para(t('Paid during play and included in the hand totals below.'), staked)}</p>
            <Transfers s={s} view={view} transfers={result.kongPayments} showRecipient />
          </div>
        )}
        {result && result.transfers.length > 0 && (
          <div class="score-math">
            <h3>{t('Draw payments')}</h3>
            {explainDraw(result.transfers).map((line) => <p key={line}>{line}</p>)}
            {staked ? <p>{staked}</p> : null}
            <Transfers s={s} view={view} transfers={result.transfers} showRecipient />
          </div>
        )}
        {result && (
          <div class="hand-net">
            <h3>{t('Scores after the hand')}</h3>
            {view.players.some((p) => p.riichi?.accepted) && <p>{t('Each riichi declaration costs {sum}. The hand totals below include that cost.', { sum: worth(view, 1000) })}</p>}
            <Payments s={s} view={view} result={result} />
          </div>
        )}
        <div class="result-foot">
          <span class="note">{broke.length ? t('{who}, so the match ends here.', { who: goneBroke(s, broke) }) : result?.dealerRepeats ? t('The dealer keeps the deal.') : ''}</span>
          <button class="btn quiet small" onClick={() => {
            rulesPage.value = view.variant;
            returnTo.value = 'game';
            go('rules');
          }}>{t('Rule book')}</button>
          <button class="btn quiet small" onClick={() => setHidden(true)}>
            {t('View table')}
          </button>
          {s.tutorial ? null : <ContinueButton s={s} label={view.over || broke.length ? t('See final standings') : t('Next hand')} />}
        </div>
        {s.tutorial?.complete.value ? (
          <div class="result-lesson">
            <LessonDone m={s.tutorial} />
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
    <div class="overlay" role="dialog" aria-modal="true" aria-label={t('Final standings')}>
      <div class="result plaque">
        <div class="result-head">
          <div>
            <h2>{t('Final standings')}</h2>
            <p>
              {para(
                t('{ruleset}, one hand played.|{ruleset}, {n} hands played.', { ruleset: tr(getVariant(view.variant).name), n: view.handsPlayed }),
                broke.length > 0 && t('{who}, which ended the match.', { who: goneBroke(s, broke) }),
              )}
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
                  {rules.riichi ? <small>{t('{score} after uma', { score: (x.score > 0 ? '+' : '') + x.score.toFixed(1) })}</small> : null}
                  {rules.placementPoints && <small>{t('{n} table point|{n} table points', { n: x.score.toLocaleString('en-US', { maximumFractionDigits: 2 }) })}</small>}
                </span>
              </div>
            ))}
        </div>
        {record ? <p class="winnings">{t('{standing} after your first match for money against the house.|{standing} after {n} matches for money against the house.', { standing: standing(record), n: record.matches })}</p> : null}
        <div class="result-foot">
          <button class="btn quiet" onClick={onLeave}>
            {t('Back to the title')}
          </button>
          {onRematch ? (
            <button class="btn primary" onClick={onRematch}>
              {t('Play again')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
