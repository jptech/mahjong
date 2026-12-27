/** Camera and text pairing for a single nearby guest. Only the two players exchange codes. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import encodeQR from 'qr';
import decodeQR from 'qr/decode.js';
import { nonce, Peer, unpack, type PairDetails } from '../net/pairing.ts';
import { NearbyGuest, type NearbyHost } from '../net/nearby.ts';

function Scanner({ read, stop }: { read: (s: string) => void; stop: (error?: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    let timer = 0;
    const scan = async () => {
      const camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false,
      });
      if (!active) return camera.getTracks().forEach(t => t.stop());
      stream = camera;
      const el = video.current!;
      el.srcObject = camera;
      await el.play();
      if (!active) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      timer = window.setInterval(() => {
        const side = Math.min(el.videoWidth, el.videoHeight);
        if (!side) return;
        const size = Math.min(960, side);
        if (canvas.width !== size) canvas.width = canvas.height = size;
        ctx.drawImage(el, (el.videoWidth - side) / 2, (el.videoHeight - side) / 2, side, side, 0, 0, size, size);
        let text: string;
        try {
          text = decodeQR(ctx.getImageData(0, 0, size, size));
        } catch {
          return; // no readable QR in this frame
        }
        window.clearInterval(timer);
        read(text);
      }, 220);
    };
    void scan().catch(() => {
      if (active) stop('Camera unavailable. Paste the code instead.');
    });
    return () => {
      active = false;
      window.clearInterval(timer);
      stream?.getTracks().forEach(t => t.stop());
    };
  }, []);
  return (
    <div class="pair-step">
      <video ref={video} muted playsInline aria-label="Scan the square code" />
      <button class="btn small" onClick={() => stop()}>Stop camera</button>
    </div>
  );
}

function Share({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const src = useMemo(() => {
    try {
      return encodeQR(text, 'data-url', { ecc: 'medium', border: 4, scale: 4 });
    } catch {
      return null;
    }
  }, [text]);
  const field = useRef<HTMLInputElement>(null);
  return (
    <div class="pair-step">
      {src ? <img class="pair-code" src={src} alt={label + ' QR code'} /> : <p>Too long for a QR code. Share the text below.</p>}
      <div class="pair-copy">
        <input class="input" ref={field} aria-label={label} readOnly value={text} onFocus={e => e.currentTarget.select()} />
        <button class="btn small" onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            field.current?.focus();
            field.current?.select();
          }
        }}>{copied ? 'Copied' : 'Copy ' + label.toLowerCase()}</button>
      </div>
    </div>
  );
}

interface PairProps {
  host?: NearbyHost;
  code?: string;
  invite?: string;
  joined: (guest?: NearbyGuest) => void;
  cancel: () => void;
}

export function Pairing({ host, code, invite, joined, cancel }: PairProps) {
  const [share, setShare] = useState('');
  const [input, setInput] = useState(invite ?? '');
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(!!host);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const pending = useRef<{ peer: Peer; details: PairDetails } | null>(null);
  const active = useRef(true);
  const root = useRef<HTMLDivElement>(null);
  const timeout = useRef(0);
  const fail = (message: string) => {
    if (!active.current) return;
    setScan(false);
    setFailed(true);
    setBusy(false);
    setError(message);
    dispose();
  };
  const dispose = () => {
    window.clearTimeout(timeout.current);
    const pair = pending.current;
    pending.current = null;
    pair?.peer.close();
  };
  const prepare = async (details: PairDetails, offer?: string) => {
    const peer = new Peer(() => {
      if (pending.current?.peer !== peer) return;
      window.clearTimeout(timeout.current);
      pending.current = null; // ownership passes to the lobby
      if (host) {
        host.attach(peer);
        joined();
      } else joined(new NearbyGuest(peer, details));
    });
    pending.current = { peer, details };
    peer.onClose = () => {
      if (pending.current?.peer === peer) fail('Could not connect. Check that both devices are on the same Wi-Fi and try a new invite.');
    };
    timeout.current = window.setTimeout(() => fail('Pairing expired. Ask for a fresh invite.'), 180000);
    const text = await peer.describe(details, offer);
    if (pending.current?.peer !== peer) return;
    setShare(host ? location.origin + location.pathname + text : text);
    setBusy(false);
    setInput('');
    root.current?.closest('.sheet-body')?.scrollTo(0, 0);
  };
  useEffect(() => {
    root.current?.closest('.sheet-body')?.scrollTo(0, 0);
    if (host && code) {
      void prepare({ table: host.table, code, id: nonce() }).catch(() => fail('Could not create an invite. Check WebRTC access and try again.'));
    }
    return () => {
      active.current = false;
      dispose();
    };
  }, []);

  const submit = async (raw: string) => {
    setScan(false);
    setError('');
    setBusy(true);
    try {
      if (host) {
        const pair = pending.current;
        if (!pair) return;
        await pair.peer.accept(raw.trim(), pair.details);
        if (pending.current !== pair) return;
        window.clearTimeout(timeout.current);
        timeout.current = window.setTimeout(() => fail('Could not reach the guest. Check Wi-Fi and try a new invite.'), 25000);
      } else {
        const { sdp, ...details } = await unpack(raw.trim());
        if (active.current) await prepare(details, sdp);
      }
    } catch {
      if (!active.current) return;
      if (!host) dispose();
      setInput('');
      setError(host ? 'Use the reply for this invite. Ask the guest to try again.' : 'That invite could not be read. Ask the host for a new one.');
      setBusy(false);
    }
  };
  const label = host ? 'reply' : 'invite';
  return (
    <div class="lobby" ref={root}>
      <section class="pair-panel">
        {share && !failed && !scan ? <Share text={share} label={host ? 'Invite' : 'Reply'} /> : null}
        <div class="pair-step">
          <h3>{host ? 'Invite one player' : share ? 'Show the host your reply' : 'Join a nearby table'}</h3>
          {!failed && <p>{host ? 'Have your guest scan the invite or open the link. Then scan their reply here. Each player needs a new invite.'
            : share ? 'Keep this page open. The host can scan this code or paste your reply into the original invite screen.'
            : 'Join the host’s Wi-Fi. Only accept invites from people you trust. The host’s device runs the game.'}</p>}
          {error && <div class="seat-help" role="alert">{error}</div>}
          {busy ? <p role="status">{host && share ? 'Connecting to player…' : 'Preparing connection…'}</p>
            : !failed && (host || !share) ? scan ? <Scanner read={submit} stop={msg => { setScan(false); setError(msg ?? ''); }} />
              : <>
                  {typeof navigator.mediaDevices?.getUserMedia === 'function' && <button class="btn primary" onClick={() => setScan(true)}>Scan {label}</button>}
                  <label class="field">Paste {label}
                    <textarea class="input" rows={2} value={input} maxLength={34000} spellcheck={false}
                      onInput={e => setInput(e.currentTarget.value)} />
                  </label>
                  <button class="btn" disabled={!input.trim()} onClick={() => submit(input)}>{host ? 'Connect player' : 'Create reply'}</button>
                </> : null}
          <button class="link" onClick={cancel}>{failed ? 'Back' : 'Cancel'}</button>
        </div>
      </section>
    </div>
  );
}
