/** Everything about one seat: who plays there and how well, and for your own, who you are. */
import type { ComponentChildren } from 'preact';
import { LEVELS, persona, type Level } from '@mahjong/ai';
import { WIND_KANJI } from '@mahjong/engine';
import { t, tr } from '../../i18n/index.ts';
import { personaKind } from '../../state/people.ts';
import { AVATAR_IDS, CHAIR, portrait } from '../art.ts';
import { Icon } from '../icons.tsx';
import { Sheet } from '../Sheet.tsx';
import { seatTitle } from './TableScreen.tsx';

/** One level for every house player, or for one of them. `null` when they differ, which a choice here evens out. */
export function LevelPicker({ level, onLevel, blurb = true }: { level: Level | null; onLevel: (l: Level) => void; blurb?: boolean }) {
  return (
    <div class="level-picker">
      <div class="cards three" role="group" aria-label={t('Difficulty')}>
        {LEVELS.map((l) => (
          <button key={l.id} class="card brief" aria-pressed={level === l.id} onClick={() => onLevel(l.id)}><b>{tr(l.name)}</b></button>
        ))}
      </div>
      {blurb ? <p class="soft" aria-live="polite">{level ? tr(LEVELS.find((l) => l.id === level)?.blurb ?? '') : t('Each house player has a level of their own.')}</p> : null}
    </div>
  );
}

/** Faces to choose from. `taken` are somebody else's. */
export function Faces({ chosen, taken, onPick, nobody, label }: { chosen: string | null; taken: readonly string[]; onPick: (id: string | null) => void; /** Offer an empty chair first. */ nobody?: boolean; label: string }) {
  return (
    <div class="faces" role="group" aria-label={label}>
      {nobody ? (
        <button class="card nobody" aria-pressed={chosen === null} onClick={() => onPick(null)}>
          <img class="chair" src={CHAIR} alt="" />
          <span><b>{t('Nobody yet')}{chosen === null ? <Icon name="check" size={18} /> : null}</b>{t('A friend can take this seat. If nobody does, the house plays it.')}</span>
        </button>
      ) : null}
      {AVATAR_IDS.map((id) => (
        <button key={id} class="card face" aria-pressed={chosen === id} disabled={chosen !== id && taken.includes(id)} onClick={() => onPick(id)}>
          <img src={portrait(id)} alt="" />{personaKind(id)}
        </button>
      ))}
    </div>
  );
}

const SeatMark = ({ wind }: { wind: number }) => <span class="seat-wind" lang="zh-Hant" aria-hidden="true">{WIND_KANJI[wind]}</span>;

interface HouseSeat {
  wind: number;
  /** Null while the seat is open. */
  who: string | null;
  /** Of this player, or of whoever fills the open seat. */
  level: Level;
  taken: readonly string[];
  /** Whether the seat may stay open for a friend. */
  opens: boolean;
  /** Whether all house players play alike. */
  alike: boolean;
  onWho: (id: string | null) => void;
  onLevel: (l: Level, everyone: boolean) => void;
  onClose: () => void;
  /** More to do with this seat, before Done. */
  children?: ComponentChildren;
}

export function HouseSheet({ wind, who, level, taken, opens, alike, onWho, onLevel, onClose, children }: HouseSeat) {
  return (
    <Sheet title={seatTitle(wind)} mark={<SeatMark wind={wind} />} onClose={onClose}>
      <div class="sheet-part">
        <h3>{t('Who plays here')}</h3>
        <Faces chosen={who} taken={taken} nobody={opens} label={t('Who plays here')} onPick={onWho} />
        {who ? <p class="soft" aria-live="polite">{tr(persona(who).blurb)}</p> : null}
      </div>
      <div class="sheet-part">
        <h3>{who ? t('How well they play') : t('How well the house plays')}</h3>
        <LevelPicker level={level} onLevel={(l) => onLevel(l, false)} />
        {alike ? null : <button class="link" onClick={() => onLevel(level, true)}>{t('Give every house player this level')}</button>}
      </div>
      <div class="sheet-buttons">
        {children}
        <button class="btn primary" onClick={onClose}>{t('Done')}</button>
      </div>
    </Sheet>
  );
}

/** Your own seat. */
export function YourSheet({ wind, avatar, taken, fixed, onAvatar, onClose, children }: { wind: number; avatar: string; taken: readonly string[]; /** In a game you stay who you are. */ fixed?: boolean; onAvatar: (id: string) => void; onClose: () => void; children?: ComponentChildren }) {
  return (
    <Sheet title={t('Your seat')} mark={<SeatMark wind={wind} />} onClose={onClose}>
      {fixed ? null : (
        <div class="sheet-part">
          <h3>{t('Your character')}</h3>
          <Faces chosen={avatar} taken={taken} label={t('Your character')} onPick={(id) => id && onAvatar(id)} />
        </div>
      )}
      <div class="sheet-buttons">
        {children}
        <button class="btn primary" onClick={onClose}>{t('Done')}</button>
      </div>
    </Sheet>
  );
}
