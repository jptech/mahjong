/** How friends get to the table: its code, a link and a QR code, always in the same ivory card. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import encodeQR from 'qr';
import type { RoomInfo } from '@mahjong/protocol';
import { t } from '../../i18n/index.ts';
import type { OnlineClient } from '../../net/online.ts';
import { updateSettings } from '../../state/settings.ts';
import { hosted, inviteLink } from '../../state/tables.ts';
import { copyText } from '../copy.ts';
import { Icon } from '../icons.tsx';
import { Sheet } from '../Sheet.tsx';
import { Section } from './TableScreen.tsx';

/** "ABC 234": easier to read out. */
export const spaced = (code: string): string => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);

const Code = ({ code }: { code: string }) => <strong class="room-code" aria-label={[...code].join(' ')}>{spaced(code)}</strong>;

/** `full`: nobody has come yet, so getting them here is what the page is for. */
export function Invite({ c, room, full, pair }: { c: OnlineClient; room: RoomInfo; full: boolean; pair: () => void }) {
  const [copied, setCopied] = useState(false);
  /** The browser does not let the page copy: show the link to be copied by hand. */
  const [byHand, setByHand] = useState(false);
  const [large, setLarge] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const link = inviteLink(room.code);
  const qr = useMemo(() => encodeQR(link, 'data-url', { ecc: 'medium', border: 2, scale: 6 }), [link]);
  useEffect(() => field.current?.focus(), [byHand]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const offline = (hosted()?.reach.value ?? 'open') === 'offline';
  const shares = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  const copy = async () => ((await copyText(link)) ? setCopied(true) : setByHand(true));
  const share = () => void navigator.share({ title: t('Mahjong'), url: link }).catch(() => {});
  const done = <span class="sr-only" role="status">{copied ? t('Link copied') : ''}</span>;
  return (
    <Section kind="invite" {...(full ? { title: t('Invite friends') } : {})}>
      <div class={`ticket${full ? '' : ' line'}${shares ? ' shares' : ''}`}>
        <div class="ticket-code"><small>{full ? t('Table code') : t('Code')}</small><Code code={room.code} /></div>
        {shares ? <button class="btn primary" onClick={share}><Icon name="share" />{full ? t('Share link') : t('Invite')}</button> : null}
        {shares && !full ? null : (
          <button class={`btn${shares || !full ? ' paper' : ' primary'} copy-link`} onClick={() => void copy()}>
            <Icon name={copied ? 'check' : 'copy'} />{copied ? t('Link copied') : full && !shares ? t('Copy invite link') : t('Copy link')}
          </button>
        )}
        <button class="btn paper icon-only show-qr" aria-label={t('Show QR code')} onClick={() => setLarge(true)}><Icon name="qr" size={full ? 28 : 20} /></button>
        {full ? <img class="ticket-qr" src={qr} alt={t('QR code of the invite link')} /> : null}
        {done}
      </div>
      {byHand ? <input class="input invite-link" ref={field} readOnly value={link} aria-label={t('Invite link')} onFocus={(e) => e.currentTarget.select()} /> : null}
      {offline ? (
        <p class="warning" role="alert">
          {t('The services that connect players cannot be reached right now, so the code will not work.')}{' '}
          <button class="link" onClick={pair}>{t('Pair devices by hand')}</button>
        </p>
      ) : null}
      {room.youAreHost ? (
        <label class="toggle">
          <Icon name="wifi" />
          <span>{t('Friends on your Wi-Fi can see this table')}</span>
          <input type="checkbox" role="switch" checked={room.listed} onChange={(e) => {
            updateSettings({ listed: e.currentTarget.checked });
            c.send({ t: 'setListed', listed: e.currentTarget.checked });
          }} />
        </label>
      ) : null}
      {large ? (
        <Sheet title={t('Scan to join')} kind="qr-sheet" onClose={() => setLarge(false)}>
          <img src={qr} alt={t('QR code of the invite link')} />
          <p>{t('Or type the code under “Join a table”.')} <Code code={room.code} /></p>
        </Sheet>
      ) : null}
    </Section>
  );
}
