/** DOM tiles and compact notation for the rule book, action buttons, hints and the coach. */
import { Fragment } from 'preact';
import { t } from '../i18n/index.ts';
import { isRedId, kindOf } from '@mahjong/engine';
import { atlas } from '../state/app.ts';
import { tileInfo } from '../tiles/names.ts';

interface TileProps {
  /** Tile id (preferred) or kind. */
  id?: number;
  kind?: number;
  red?: boolean;
  redFives?: boolean;
  size?: number;
  side?: boolean;
  back?: boolean;
  hl?: boolean;
  title?: string;
}


/** A tile face in the interface. Hovering it names it (see TileNameLayer). */
export function Tile({ id, kind, red, redFives = true, size, side, back, hl, title }: TileProps) {
  const a = atlas.value;
  const k = kind ?? (id !== undefined && id >= 0 ? kindOf(id) : -1);
  const r = red ?? (id !== undefined && id >= 0 ? isRedId(id, redFives) : false);
  const shown = k >= 0 && !back;
  const label = title ?? (shown ? tileInfo(k, r).name : t('Hidden tile'));
  const cls = `tile${side ? ' side' : ''}${back || k < 0 ? ' back' : ''}${hl ? ' hl' : ''}`;
  const style = size ? { '--w': `${size}px` } : undefined;
  return (
    <span class={cls} style={style as never} role="img" aria-label={label} data-kind={shown ? k : undefined} data-red={shown && r ? '1' : undefined}>
      {a && shown ? <img src={a.faceUrl(k, r)} alt="" draggable={false} /> : null}
    </span>
  );
}

/** Parse "123m0p55z1f" into kinds with red flags. */
export function parseNotation(s: string): { kind: number; red: boolean }[] {
  const out: { kind: number; red: boolean }[] = [];
  let digits: string[] = [];
  for (const ch of s.replace(/\s+/g, '')) {
    if (/[0-9]/.test(ch)) digits.push(ch);
    else {
      const base = { m: 0, p: 9, s: 18, z: 27, f: 34, y: 38, j: 42 }[ch as 'm'];
      if (base === undefined) continue;
      for (const d of digits) {
        const n = Number(d);
        if (ch === 'm' || ch === 'p' || ch === 's') out.push({ kind: base + (n === 0 ? 4 : n - 1), red: n === 0 });
        else if (n > 0 && n <= (ch === 'j' ? 1 : ch === 'z' ? 7 : 4)) out.push({ kind: base + n - 1, red: false });
      }
      digits = [];
    }
  }
  return out;
}

export function TileString({ notation, size }: { notation: string; size?: number }) {
  return (
    <span class="tiles" aria-label={notation}>
      {notation.split(/\s+/).map((group, gi) => (
        <>
          {gi > 0 ? <span class="gap" /> : null}
          {parseNotation(group).map(({ kind, red }, i) => (
            <Tile key={`${gi}-${i}`} kind={kind} red={red} size={size} />
          ))}
        </>
      ))}
    </span>
  );
}

/** Render text with [notation] segments as inline tiles. */
export function RichText({ text, size = 22 }: { text: string; size?: number }) {
  // a mark that follows a tile stays on its line: browsers break after an image, whatever comes next
  const parts = text.split(/(\[[0-9mpszfyj ]+\][，。、；：！？）”’.,;:!?)]*)/g);
  return (
    <>
      {parts.map((p, i) => {
        const [, notation, mark] = /^\[([^\]]+)\](.*)$/.exec(p) ?? [];
        if (!notation) return p;
        const tiles = <TileString key={i} notation={notation} size={size} />;
        // a long row of tiles has to be free to wrap
        return mark && notation.length <= 6 ? <span key={i} class="keep">{tiles}{mark}</span> : mark ? <Fragment key={i}>{tiles}{mark}</Fragment> : tiles;
      })}
    </>
  );
}
