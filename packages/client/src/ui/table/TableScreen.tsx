/**
 * The table with the people around it and a panel beside it: where a game is set up, where friends
 * meet, and where everybody finds themselves when a match is over. On a large screen the people sit
 * around the table in 3D; on a phone they are a row of cards. Solo.tsx and Friends.tsx fill it in.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { WIND_KANJI, type PlayerView, type Seat } from '@mahjong/engine';
import { t, tr } from '../../i18n/index.ts';
import type { ChatLine } from '../../net/online.ts';
import { roomById } from '../../scene/rooms.ts';
import { relSeat } from '../../scene/layout.ts';
import type { Spots } from '../../scene/stage.ts';
import { atlas } from '../../state/app.ts';
import { settings } from '../../state/settings.ts';
import { lineText } from '../../state/talk.ts';
import { CHAIR, figure, portrait, ROOM_ART } from '../art.ts';
import { Icon } from '../icons.tsx';
import { ROOMY, useMedia } from '../media.ts';
import { borrowStage } from '../stage.ts';

/** A seat at the table and who is in it. */
export interface Place {
  seat: Seat;
  wind: number;
  dealer: boolean;
  kind: 'you' | 'friend' | 'house' | 'open';
  /** Whose picture to show. An open seat has a chair. */
  who?: string;
  name: string;
  /** For a phone, where there is room for a word. */
  brief?: string;
  note: ComponentChildren;
  briefNote?: ComponentChildren;
  /** Here, but out of reach at the moment. */
  away?: boolean;
  /** What a click on them opens. */
  pick?: { label: string; go: () => void };
}

export const WINDS = ['East', 'South', 'West', 'North'] as const;
export const seatTitle = (wind: number): string => t('{wind} seat', { wind: tr(WINDS[wind]!) });

/** The width the panel takes of a large screen, as in `styles.css` (`.table-panel`). */
const PANEL = { least: 340, share: 0.28, most: 410, edge: 24 };
const panelSide = (w: number): number => Math.min(PANEL.most, Math.max(PANEL.least, w * PANEL.share)) + PANEL.edge;
const CARD = 240;

interface Props {
  title: string;
  onBack: () => void;
  places: Place[];
  /** What lies on the table. */
  view: PlayerView;
  /** What somebody has just said, by seat. */
  said?: Map<number, ChatLine>;
  /** Beside the title. */
  aside?: ComponentChildren;
  /** The sections of the panel. */
  children: ComponentChildren;
  foot: ComponentChildren;
  /** In place of the table: a choice that needs the room. */
  over?: ComponentChildren;
}

export function TableScreen({ title, onBack, places, view, said, aside, children, foot, over }: Props) {
  const roomy = useMedia(ROOMY);
  const room = roomById(settings.value.room);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // what had the focus went with the last screen
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main class={`table-screen${over ? ' choosing' : ''}`} aria-labelledby="table-title">
      <div class="backdrop" style={{ backgroundImage: `url(${ROOM_ART[room.id]})` }} />
      {roomy ? <Around places={places} view={view} said={said} away={!!over} /> : null}
      <header class="table-head">
        <button class="btn icon-only" aria-label={t('Back')} onClick={onBack}><Icon name="back" /></button>
        <h1 id="table-title" ref={heading} tabIndex={-1}>{title}</h1>
        {aside}
      </header>
      {over}
      <aside class="table-panel">
        <div class="table-body">
          {roomy ? null : (
            <div class="places" style={{ '--places': places.length }}>
              {places.map((p) => <SmallSeat key={p.seat} p={p} said={said?.get(p.seat)} />)}
            </div>
          )}
          {children}
        </div>
        <footer class="table-foot">{foot}</footer>
      </aside>
    </main>
  );
}

/** A section of the panel. */
export function Section({ title, tool, kind = '', children }: { title?: string; tool?: ComponentChildren; kind?: string; children?: ComponentChildren }) {
  return (
    <section class={`table-part ${kind}`}>
      {title ? <div class="part-head"><h2>{title}</h2>{tool}</div> : null}
      {children}
    </section>
  );
}

const Wind = ({ p }: { p: Pick<Place, 'wind' | 'dealer'> }) => <span class={`seat-wind${p.dealer ? ' dealer' : ''}`} lang="zh-Hant" aria-hidden="true">{WIND_KANJI[p.wind]}</span>;
export { Wind };

const spoken = (p: Place) => `${seatTitle(p.wind)}: ${p.name}`;

function SmallSeat({ p, said }: { p: Place; said?: ChatLine }) {
  const inner = (
    <>
      <span class="seat-face"><img src={p.who ? figure(p.who) : CHAIR} alt="" draggable={false} /></span>
      <Wind p={p} />
      {p.pick ? <span class="seat-more"><Icon name="down" size={15} /></span> : null}
      <b>{p.brief ?? p.name}</b>
      <small>{p.briefNote ?? p.note}</small>
    </>
  );
  const cls = `small-seat ${p.kind}${p.away ? ' away' : ''}`;
  return (
    <div class="small-place">
      {p.pick ? <button class={cls} aria-label={`${spoken(p)}. ${p.pick.label}`} onClick={p.pick.go}>{inner}</button> : <div class={cls}>{inner}</div>}
      {said ? <p key={said.id} class="say" role="status">{lineText(said)}</p> : null}
    </div>
  );
}

interface Box { left: number; top: number; size: number }

/** Where the people at the sides and across sit, in pixels, for the table as it stands on the screen. */
function seating(spots: Spots, w: number, h: number): { box: Record<1 | 2 | 3, Box>; card: Record<0 | 1 | 2 | 3, { left: number; top: number }> } {
  const size = Math.min(0.285 * h, 0.25 * w);
  const { far, near } = spots;
  /** How far down the sides they sit, and the edge of the table there. */
  const down = 0.4, foot = far.y + (near.y - far.y) * down;
  const edge = (a: number, b: number) => a + (b - a) * down;
  const left = Math.max(size / 2 + 8, edge(far.left, near.left) - size * 0.35);
  const right = Math.min(w - size / 2 - 8, edge(far.right, near.right) + size * 0.35);
  const middle = (far.left + far.right) / 2;
  const box = (x: number, bottom: number): Box => ({ left: x - size / 2, top: bottom - size, size });
  return {
    box: { 1: box(right, foot), 2: box(middle, far.y + size * 0.12), 3: box(left, foot) },
    card: {
      0: { left: middle - CARD / 2, top: Math.min(near.y - 44, h - 92) },
      1: { left: w - CARD - 14, top: foot + 4 },
      2: { left: middle - CARD / 2, top: far.y + 26 },
      3: { left: 24, top: foot + 4 },
    },
  };
}

function Around({ places, view, said, away }: { places: Place[]; view: PlayerView; said?: Map<number, ChatLine>; away: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<(ReturnType<typeof seating> & { full: number }) | null>(null);
  /** People sit down once the table stands still (ms). */
  const [after, setAfter] = useState(0);
  const { quality } = settings.value, faces = atlas.value;
  const [table, setTable] = useState<ReturnType<typeof borrowStage>>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el || !faces) return;
    const still = () => {};
    const lent = borrowStage(el, 'room', { onHover: still, onClick: still }, panelSide(el.clientWidth));
    if (!lent) return;
    const { stage } = lent;
    const place = () => {
      const side = panelSide(el.clientWidth);
      stage.setSide(side);
      setAt({ ...seating(stage.spots(), el.clientWidth - side, el.clientHeight), full: el.clientWidth });
    };
    stage.onFrame = place;
    place();
    setTable(lent);
    setAfter(stage.arriving);
    const timer = setTimeout(() => setAfter(0), stage.arriving);
    return () => {
      clearTimeout(timer);
      lent.release();
    };
  }, [quality, !faces]);
  useLayoutEffect(() => void table?.stage.update(view, [], true), [table, view]);
  const sitting = places.map((p) => ({ p, rel: relSeat(view, p.seat) as 0 | 1 | 2 | 3 }));
  const person = ({ p, rel }: (typeof sitting)[number]) => {
    if (!at || rel === 0) return null;
    const { left, top, size } = at.box[rel];
    return (
      <div key={p.seat} class={`person ${p.kind}${p.away ? ' away' : ''}`} style={{ left: `${left}px`, top: `${top}px`, width: `${size}px`, height: `${size}px` }}>
        <img key={p.who ?? 'chair'} src={p.who ? figure(p.who) : CHAIR} alt="" draggable={false} />
      </div>
    );
  };
  return (
    <div class="around" inert={away} style={{ '--after': `${after}ms` }}>
      <div class="people">{sitting.filter((x) => x.rel === 2).map(person)}</div>
      <div class="stage-host" ref={host} />
      <div class="people near">{sitting.filter((x) => x.rel !== 2).map(person)}</div>
      {at ? sitting.map(({ p, rel }) => <SeatCard key={p.seat} p={p} own={rel === 0} style={{ left: `${at.card[rel].left}px`, top: `${at.card[rel].top}px`, width: `${CARD}px` }} />) : null}
      {at ? sitting.map(({ p, rel }) => {
        const line = said?.get(p.seat);
        if (!line || rel === 0) return null;
        const { left, top, size } = at.box[rel];
        // to the side of the speaker where the table is
        const style = { top: `${top + size * 0.3}px`, ...(rel === 1 ? { right: `${at.full - left + 2}px` } : { left: `${left + size * 0.9}px` }) };
        return <p key={line.id} class={`say ${rel === 1 ? 'from-right' : 'from-left'}`} style={style} role="status">{lineText(line)}</p>;
      }) : null}
    </div>
  );
}

function SeatCard({ p, own, style }: { p: Place; own: boolean; style: Record<string, string> }) {
  const cls = `seat-card ${p.kind}${p.away ? ' away' : ''}`;
  const inner = (
    <>
      <Wind p={p} />
      {/* everybody else is there to see */}
      {own && p.who ? <img class="seat-portrait" src={portrait(p.who)} alt="" draggable={false} /> : null}
      <span class="seat-words"><b>{p.name}</b><small>{p.note}</small></span>
      {p.pick ? <span class="seat-more"><Icon name="down" size={18} /></span> : null}
    </>
  );
  return p.pick ? <button class={cls} style={style} aria-label={`${spoken(p)}. ${p.pick.label}`} onClick={p.pick.go}>{inner}</button> : <div class={cls} style={style}>{inner}</div>;
}
