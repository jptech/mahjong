/** Getting to a table with friends, in a panel on the title screen: your name, a code, a table nearby. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { effect, signal } from '@preact/signals';
import { getVariant } from '@mahjong/engine';
import type { TableInfo } from '@mahjong/protocol';
import type { PersistedRoom } from '@mahjong/server/persist';
import { CODE_LENGTH } from '@mahjong/server/util';
import { t, tr } from '../i18n/index.ts';
import { useBus } from '../net/bus.ts';
import { netConfig, serverEnabled } from '../net/config.ts';
import { savedSeat } from '../net/links.ts';
import { lookAround } from '../net/neighbours.ts';
import type { OnlineClient } from '../net/online.ts';
import { online } from '../state/app.ts';
import { settings, updateSettings } from '../state/settings.ts';
import { createTable, joinTable, keptTable, reopenTable, server, trouble } from '../state/tables.ts';
import { AVATAR_IDS, portrait } from './art.ts';
import { Icon } from './icons.tsx';
import { Faces } from './table/SeatSheet.tsx';
import { spaced } from './table/Invite.tsx';

/** What is in the code field. It stays there when a table was not found: one letter may be wrong. */
export const typed = signal('');

const Trouble = () => (trouble.value ? <p class="warning" role="alert">{trouble.value}</p> : null);

/** A face nobody chose: friends who have just arrived should not all look alike. */
const anyone = () => AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)]!;

/** The name and the character the others will see. Asked once. */
export function NameGate({ next, lede, onDone }: { next: string; lede: string; onDone: () => void }) {
  const [name, setName] = useState(settings.value.name);
  const [avatar, setAvatar] = useState(anyone);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        updateSettings({ name: name.trim(), avatar });
        onDone();
      }}
    >
      <p class="soft">{lede}</p>
      <label class="field">
        <span>{t('Your name')}</span>
        <input class="input" autoFocus maxLength={20} value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <div class="field">
        <span>{t('Your character')}</span>
        <Faces chosen={avatar} taken={[]} label={t('Your character')} onPick={(id) => id && setAvatar(id)} />
      </div>
      <button class="btn primary big" type="submit" disabled={!name.trim()}>{next}</button>
    </form>
  );
}

/** Tables on this network, while the panel is open. Null until there has been time for an answer. `cut`: nobody can be asked. */
function useNeighbours(): { tables: TableInfo[] | null; cut: boolean } {
  const [found, setFound] = useState<TableInfo[] | null>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    if (serverEnabled) {
      const ask = () => server().send({ t: 'browse' });
      server();
      // nothing can be asked before the server has answered
      const stop = effect(() => void (online.value?.state.value === 'open' && ask()));
      const timer = setInterval(ask, 4000);
      return () => {
        stop();
        clearInterval(timer);
      };
    }
    const quiet = setTimeout(() => setFound((f) => f ?? []), 7000);
    const { bus, release } = useBus();
    const stop = lookAround(bus, netConfig().ice, setFound);
    const watch = bus.reach.subscribe((r) => setCut(r === 'offline'));
    return () => {
      clearTimeout(quiet);
      stop();
      watch();
      release();
    };
  }, []);
  return { tables: serverEnabled ? (online.value?.tables.value ?? null) : found, cut };
}

function tableNote(x: TableInfo): string {
  const style = tr(getVariant(x.variant).name);
  if (x.phase === 'playing') return t('{ruleset}, match under way', { ruleset: style });
  return x.open ? t('{ruleset}, {n} open seat|{ruleset}, {n} open seats', { ruleset: style, n: x.open }) : t('{ruleset}, no open seat', { ruleset: style });
}

/** Six boxes to read a code into, with one field behind them: it can be typed, pasted or be a whole link. */
function CodeField() {
  const field = useRef<HTMLInputElement>(null);
  const code = typed.value;
  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches) field.current?.focus();
  }, []);
  const full = code.length === CODE_LENGTH;
  return (
    <form
      class="join"
      onSubmit={(e) => {
        e.preventDefault();
        if (code) joinTable(code);
      }}
    >
      <div class="code-field">
        <input
          ref={field}
          class="code"
          aria-label={t('Table code')}
          maxLength={200}
          value={code}
          autoComplete="off"
          autoCapitalize="characters"
          spellcheck={false}
          enterkeyhint="go"
          onInput={(e) => {
            const raw = e.currentTarget.value;
            // a whole link, which also says whose table it is
            if (/[#=/]/.test(raw)) return joinTable(raw);
            const clean = raw.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, CODE_LENGTH);
            e.currentTarget.value = typed.value = clean;
            if (clean.length === CODE_LENGTH && clean !== code) joinTable(clean);
          }}
        />
        <div class="code-boxes" aria-hidden="true">
          {Array.from({ length: CODE_LENGTH }, (_, i) => <i key={i} class={i === Math.min(code.length, CODE_LENGTH - 1) ? 'next' : undefined}>{code[i] ?? ''}</i>)}
        </div>
      </div>
      {full ? <button class="btn primary" type="submit">{t('Join')}</button> : null}
    </form>
  );
}

export function JoinPanel({ pair }: { pair: () => void }) {
  const { tables, cut } = useNeighbours();
  const mine = serverEnabled ? undefined : savedSeat()?.code;
  return (
    <>
      <div class="panel-part">
        <p class="soft">{t('Type the six characters your friend gave you, or open their link.')}</p>
        <CodeField />
        <Trouble />
      </div>
      <div class="panel-part nearby">
        <h3><Icon name="wifi" />{t('On your Wi-Fi')}</h3>
        {tables?.length ? (
          <ul class="tables">
            {tables.map((x) => (
              <li key={x.code}>
                <img src={portrait(x.avatar)} alt="" />
                <span><b>{t('{name}’s table', { name: x.host })}</b><small>{tableNote(x)}</small></span>
                {x.code === mine ? <button class="btn primary" aria-label={t('Return to {name}’s table', { name: x.host })} onClick={() => joinTable(x.code)}>{t('Return##table')}</button>
                  : x.phase === 'playing' || !x.open ? <button class="btn" aria-label={t('Watch {name}’s table', { name: x.host })} onClick={() => joinTable(x.code)}>{t('Watch')}</button>
                  : <button class="btn primary" aria-label={t('Join {name}’s table', { name: x.host })} onClick={() => joinTable(x.code)}>{t('Join')}</button>}
              </li>
            ))}
          </ul>
        ) : (
          <p class="soft" role="status">{cut ? t('The services that connect players cannot be reached. Check your internet connection.')
            : tables ? t('No table yet. One opened on this Wi-Fi shows up here by itself.')
            : t('Looking for tables on this network…')}</p>
        )}
      </div>
      {serverEnabled ? null : <p class="panel-part soft by-hand">{t('No internet here?')} <button class="link" onClick={pair}>{t('Pair two devices by hand')}</button></p>}
    </>
  );
}

/** The table this browser was hosting, if it is closed and can be opened again. */
export function useKept(): { kept: PersistedRoom | null | undefined; look: () => void } {
  const [kept, setKept] = useState<PersistedRoom | null | undefined>(undefined);
  const look = () => void keptTable().then(setKept);
  useEffect(() => {
    look();
    // it may have been opened or closed in another tab meanwhile
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  return { kept, look };
}

/** Only seen when there is something to decide first: a table that is still there, or trouble. */
export function HostPanel() {
  const { kept, look } = useKept();
  const begun = useRef(false);
  /** Longer than a server takes to answer. */
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (kept !== null || trouble.value || begun.current) return;
    begun.current = true;
    void createTable();
  }, [kept]);
  if (!kept && !trouble.value && !slow) return <p class="panel-part soft" role="status">{t('Setting up your table…')}</p>;
  return (
    <div class="panel-part">
      <Trouble />
      {kept ? (
        <>
          <p class="soft">{kept.match
            ? t('Your table {code} closed in the middle of a game. Open it again and the others can return to their seats.', { code: spaced(kept.code) })
            : t('Your table {code} is still set up as you left it.', { code: spaced(kept.code) })}</p>
          <button class="btn primary big" onClick={() => void reopenTable().then((ok) => ok || look())}>{t('Open it again')}</button>
          <button class="btn" onClick={() => void createTable()}>{t('Start a new table')}</button>
        </>
      ) : <button class="btn primary big" onClick={() => void createTable()}>{t('Open a table')}</button>}
    </div>
  );
}

/** On the way to a table in someone's browser. */
export function Connecting({ c, cancel }: { c: OnlineClient; cancel: () => void }) {
  const code = spaced(c.link.code ?? '');
  const step = c.step.value;
  const back = c.state.value === 'reconnecting';
  const words = c.link.kind !== 'code' ? t('Connecting to the table…')
    : back ? t('Waiting for table {code} to come back…', { code })
    : step === 'looking' ? t('Looking for table {code}…', { code })
    : step === 'connecting' ? t('Found table {code}. Connecting…', { code })
    : t('There is no direct way between your networks. Going through a relay…');
  return (
    <div class="panel-part connecting" role="status">
      <span class="thinking" aria-hidden="true"><i /><i /><i /></span>
      <p>{words}</p>
      <button class="btn" onClick={cancel}>{t('Cancel')}</button>
    </div>
  );
}
