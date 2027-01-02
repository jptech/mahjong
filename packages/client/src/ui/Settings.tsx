import { useEffect, useState } from 'preact/hooks';
import { FELTS } from '../scene/table.ts';
import { THEMES } from '../scene/tiles.ts';
import { settings, updateSettings } from '../state/settings.ts';
import { settingsOpen } from '../state/app.ts';
import { sound } from '../audio/sfx.ts';
import { ROOMS } from '../scene/rooms.ts';
import { AVATAR_IDS, portrait, ROOM_ART } from './art.ts';
import { persona } from '@mahjong/ai';
import { setWinnings, standing, winnings } from '../state/winnings.ts';
import { saveLevel } from '../scene/quality.ts';

const SPEEDS: [number, string][] = [
  [0.75, 'Relaxed'],
  [1, 'Normal'],
  [1.5, 'Brisk'],
  [2.5, 'Fast'],
];

const TILE_NAMES: Record<string, string> = { jade: 'Jade', indigo: 'Indigo', amber: 'Amber', rose: 'Rose' };

export function Settings() {
  const s = settings.value;
  const [clearing, setClearing] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (settingsOpen.value = false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const toggle = (key: 'coach' | 'tileNames' | 'discardMarks' | 'hints' | 'confirmDiscard' | 'labels' | 'reducedMotion' | 'muted' | 'ambience', label: string, help: string) => (
    <label class="switch">
      <input type="checkbox" checked={s[key]} onChange={(e) => updateSettings({ [key]: (e.target as HTMLInputElement).checked })} />
      <span class="text">
        <b>{label}</b>
        <small>{help}</small>
      </span>
    </label>
  );
  return (
    <div class="overlay" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.target === e.currentTarget && (settingsOpen.value = false)}>
      <div class="sheet plaque" style={{ width: 'min(720px, 100%)' }}>
        <div class="sheet-head">
          <h2 id="settings-title">Settings</h2>
          <span class="spacer" />
          <button class="btn quiet small" onClick={() => (settingsOpen.value = false)}>
            Done
          </button>
        </div>
        <div class="sheet-body">
          <div class="settings-body">
            <section>
              <h3>You</h3>
              <label class="field">
                <span>Name shown to other players online</span>
                <input class="input" maxLength={20} value={s.name} placeholder="Player" onInput={(e) => updateSettings({ name: (e.target as HTMLInputElement).value })} />
              </label>
              <div class="persona-strip" role="group" aria-label="Portrait">
                {AVATAR_IDS.map((id) => (
                  <button key={id} class="persona-chip" aria-pressed={s.avatar === id} onClick={() => updateSettings({ avatar: id })}>
                    <img src={portrait(id)} alt="" />
                    {persona(id).name.split(' ').slice(-1)[0]}
                  </button>
                ))}
              </div>
            </section>
            <section>
              <h3>Room</h3>
              <div class="rooms" role="group" aria-label="Room">
                {ROOMS.map((r) => (
                  <button key={r.id} class="room-card" aria-pressed={s.room === r.id} onClick={() => updateSettings({ room: r.id })}>
                    <img src={ROOM_ART[r.id]} alt="" />
                    <b>{r.name}</b>
                    <small>{r.blurb}</small>
                  </button>
                ))}
              </div>
              {toggle('ambience', 'Room sounds', 'Quiet sounds that go with the room while you play.')}
            </section>
            <section>
              <h3>Table</h3>
              <div class="swatches" role="group" aria-label="Felt">
                {FELTS.map((f) => (
                  <button key={f.id} class="swatch" aria-pressed={s.felt === f.id} onClick={() => updateSettings({ felt: f.id })}>
                    <i style={{ background: `radial-gradient(circle at 40% 35%, ${f.fiber}, ${f.felt})` }} />
                    {f.name}
                  </button>
                ))}
              </div>
              <div class="swatches" role="group" aria-label="Tile backs">
                {Object.entries(THEMES).map(([id, t]) => (
                  <button key={id} class="swatch" aria-pressed={s.tiles === id} onClick={() => updateSettings({ tiles: id })}>
                    <i style={{ background: `linear-gradient(180deg, ${t.face} 0 55%, ${t.back} 55% 100%)` }} />
                    {TILE_NAMES[id] ?? id} tiles
                  </button>
                ))}
              </div>
              {toggle('labels', 'Index marks on tiles', 'Small labels such as 5m or E help while you learn the tiles.')}
            </section>
            <section>
              <h3>Play</h3>
              <div class="field">
                <span>Pace of play</span>
                <div class="segmented" role="group" aria-label="Pace of play">
                  {SPEEDS.map(([v, l]) => (
                    <button key={v} aria-pressed={s.speed === v} onClick={() => updateSettings({ speed: v })}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              {toggle('tileNames', 'Name tiles', 'Hover to see a larger face and its name. On a touch screen, hold a tile in your hand or tap a discard.')}
              {toggle('discardMarks', 'Shade drawn discards', 'A shaded discard was thrown away as soon as it was drawn. An unshaded one came out of the hand.')}
              {toggle('hints', 'Hand hints', 'Hovering one of your tiles shows what discarding it would leave you waiting on. Once you are ready, a card by your name shows the tiles that win and how many are still unseen.')}
              {toggle('confirmDiscard', 'Confirm discards', 'The first click raises a tile; a second click discards it.')}
              {toggle('coach', 'Coach', 'In games against the house, a coach suggests a move at each decision and explains why.')}
            </section>
            <section>
              <h3>Sound and motion</h3>
              {toggle('muted', 'Mute', 'Silence every sound.')}
              <label class="field">
                <span>Volume</span>
                <input
                  class="range"
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={s.volume}
                  onInput={(e) => updateSettings({ volume: Number((e.target as HTMLInputElement).value) })}
                  onChange={() => sound.play('discard')}
                />
              </label>
              {toggle('reducedMotion', 'Reduce motion', 'Show tiles, buttons and scores instantly.')}
              <label class="switch">
                <input type="checkbox" checked={s.quality === 'low'} onChange={(e) => {
                  // start afresh from the player's choice, whatever this device had settled on
                  saveLevel(null);
                  updateSettings({ quality: (e.target as HTMLInputElement).checked ? 'low' : 'high' });
                }} />
                <span class="text">
                  <b>Battery saver</b>
                  <small>Use a smaller canvas and simpler shadows. By default, the table adjusts automatically if play slows down.</small>
                </span>
              </label>
            </section>
            {winnings.value ? (
              <section>
                <h3>Winnings</h3>
                <div class="winnings-row">
                  <p>
                    {standing(winnings.value)} in play money against the house, over {winnings.value.matches === 1 ? 'one match' : `${winnings.value.matches} matches`}.
                  </p>
                  <button class="btn small quiet" onClick={() => (clearing ? (setWinnings(null), setClearing(false)) : setClearing(true))}>
                    {clearing ? 'Yes, clear it' : 'Clear the record'}
                  </button>
                </div>
              </section>
            ) : null}
            <small class="font-credit">Kaisei Decol and Alegreya Sans typefaces licensed under the SIL Open Font License.</small>
          </div>
        </div>
      </div>
    </div>
  );
}
