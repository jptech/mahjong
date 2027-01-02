import { pack, t, tr } from '../../i18n/index.ts';
import { useEffect, useState } from 'preact/hooks';
import { online } from '../../state/app.ts';
import { WIND_KANJI, type PlayerView, type Seat } from '@mahjong/engine';
import type { DeadlineInfo } from '@mahjong/protocol';
import type { GameSession } from '../../state/session.ts';
import { portrait } from '../art.ts';
import { CountUp } from '../CountUp.tsx';
import { nameOfSeat } from '../../state/people.ts';
import { SUIT_NAMES, suitName } from '../../tiles/names.ts';
import { settings } from '../../state/settings.ts';
import { change, LONG, sum, TIGHT, unitOf, worth, writer } from '../../state/money.ts';
import { relSeat } from '../../scene/layout.ts';
import { lineText } from '../../state/talk.ts';
import { Signal, useSpeech } from '../Chat.tsx';
import { HandStatus } from './HandStatus.tsx';
import { Tile } from '../Tile.tsx';



function TimerRing({ deadline }: { deadline: DeadlineInfo }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [deadline]);
  // the server clock may differ slightly; measure from when we received it
  const [t0] = useState(Date.now());
  const used = now - t0;
  const base = deadline.base;
  const total = base + deadline.bank;
  const inBank = used > base;
  const left = Math.max(0, total - used);
  const frac = inBank ? Math.max(0, (total - used) / Math.max(1, deadline.bank)) : Math.max(0, (base - used) / base);
  const C = 2 * Math.PI * 29;
  return (
    <svg class="ring" viewBox="0 0 64 64" aria-label={t('{n} second left|{n} seconds left', { n: Math.ceil(left / 1000) })}>
      <circle class="track" cx="32" cy="32" r="29" />
      <circle class={`fill${inBank ? ' bank' : ''}`} cx="32" cy="32" r="29" stroke-dasharray={`${C * frac} ${C}`} />
    </svg>
  );
}

export function Plates({ s, view }: { s: GameSession; view: PlayerView }) {
  const seats = s.seats.value;
  const me = view.seat ?? 0;
  const deadline = s.deadline.value;
  const result = view.phase === 'handEnd' || view.phase === 'gameEnd' ? view.lastResult : null;
  const unit = unitOf(view);
  // a big screen has the room to show a fortune in full
  const roomy = innerWidth >= 1200 && innerHeight >= 640;
  const cut = roomy ? Infinity : LONG;
  const write = writer(view, cut);
  const friends = s.transport.kind === 'online' ? online.value : null;
  const speech = useSpeech(friends);
  return (
    <>
      {view.players.map((p) => {
        const rel = relSeat(view, p.seat);
        const d = seats[p.seat];
        const isYou = view.seat === p.seat;
        const active = (view.phase === 'turn' || view.phase === 'claim') && view.turn === p.seat;
        const thinking = active && !isYou && view.phase === 'turn';
        const delta = result?.deltas[p.seat] ?? 0;
        const name = isYou ? t('You') : nameOfSeat(d, p.seat);
        const said = speech.get(p.seat);
        const rtt = !friends || friends.link.kind === 'table' && isYou ? undefined : isYou ? friends.latency.value : d?.rtt;
        const prefix = d?.kind === 'bot' ? name.indexOf(' ') + 1 : 0;
        return (
          <div key={p.seat} class={`plate rel${rel}${active ? ' active' : ''}`} aria-label={t('{name}, {wind} seat, {sum}', { name, wind: tr(['East', 'South', 'West', 'North'][p.wind]!), sum: worth(view, p.points) })}>
            <div class="face">
              <img src={portrait(d?.avatar)} alt="" />
              <span class={`wind${p.seat === view.dealer ? ' dealer' : ''}`} title={p.seat === view.dealer ? t('Dealer') : undefined}>
                {WIND_KANJI[p.wind]}
              </span>
              {isYou && deadline && s.decisionId.value ? <TimerRing deadline={deadline} /> : null}
            </div>
            <div class="player-info">
              <div class="who">
                <span>{prefix > 0 && <span class="honorific">{name.slice(0, prefix)}</span>}{name.slice(prefix)}</span>
                {thinking ? (
                  <span class={t('thinking')} aria-label={t('thinking')}>
                    <i />
                    <i />
                    <i />
                  </span>
                ) : null}
                {d?.kind === 'human' && d.connected && typeof rtt === 'number' ? <Signal rtt={rtt} /> : null}
              </div>
              <div class="score num" style={{ '--chars': sum(view, p.points, cut).length }}>
                <CountUp value={p.points * unit} format={write} />
                {result && delta !== 0 ? <span class={`delta ${delta > 0 ? 'up' : 'down'}`}>{change(view, delta, roomy ? LONG : TIGHT)}</span> : null}
              </div>
            </div>
            {said ? <div key={said.id} class="speech" role="status">{lineText(said)}</div> : null}
            {isYou && settings.value.hints && !s.tutorial?.guide.value.quiet ? <HandStatus view={view} /> : null}
            <div class="chips">
              {p.riichi ? <span class="chip riichi">{p.riichi.double ? t('Double riichi') : t('Riichi##declared')}</span> : null}
              {p.reveal ? (
                <span class="chip reveal" title={t('This hand lies open. Every payment to or from it is doubled.')}>
                  {t('Revealed')}
                  {isYou || result ? null : <span class="tiles" aria-label={t('waiting on')}>{p.reveal.waits.map((k) => <Tile key={k} kind={k} size={18} />)}</span>}
                </span>
              ) : null}
              {p.won ? <span class="chip won">{t('Won')}</span> : null}
              {p.missingSuit !== null ? (
                <span class="chip que" title={t('Missing suit: {suit}', { suit: suitName(p.missingSuit).toLowerCase() })}>
                  {pack() ? t('Missing suit: {suit}', { suit: suitName(p.missingSuit) }) : `缺 ${SUIT_NAMES[p.missingSuit]!.glyph}`}
                </span>
              ) : null}
              {d && d.kind === 'human' && !d.connected ? <span class="chip away">{t('Reconnecting')}</span> : null}
              {view.phase === 'handEnd' && view.lastResult?.tenpai.includes(p.seat as Seat) && view.lastResult.kind === 'exhaustive' && !p.reveal ? <span class="chip">{t('Ready')}</span> : null}
            </div>
          </div>
        );
      })}
    </>
  );
}
