/** Nearby invitations and the browser lobby's per-connection privacy boundary. */
import { expect, test } from 'bun:test';
import { VARIANT_LIST, seatCount } from '@mahjong/engine';
import { PROTOCOL_VERSION, UNTIMED, type ClientMessage, type ServerMessage } from '@mahjong/protocol';
import { NearbyHost } from '../src/net/nearby.ts';
import { nonce, pack, unpack } from '../src/net/pairing.ts';
import encodeQR from 'qr';
import decodeQR from 'qr/decode.js';

test('pairing preserves the Pages path and accepts only a matching reply', async () => {
  const details = { id: nonce(), table: nonce(), code: 'ABC34' };
  const sdp = 'v=0\r\ns=Mahjong\r\n';
  const offer = 'https://example.org/mahjong/' + await pack(details, { type: 'offer', sdp });
  const cells = encodeQR(offer, 'raw', { scale: 5, border: 4 });
  const pixels = Uint8Array.from(cells.flatMap(row => row.flatMap(on => on ? [0, 0, 0] : [255, 255, 255])));
  const decoded = decodeQR({ width: cells.length, height: cells.length, data: pixels });
  expect(await unpack(decoded)).toEqual({ ...details, sdp });
  const reply = await pack(details, { type: 'answer', sdp });
  expect(await unpack(reply, details)).toEqual({ ...details, sdp });
  for (const change of [{ table: nonce() }, { id: nonce() }, { code: 'ABCD2' }]) {
    await expect(unpack(reply, { ...details, ...change })).rejects.toThrow();
  }
  await expect(unpack(reply)).rejects.toThrow();
  await expect(unpack(offer, details)).rejects.toThrow();
  await expect(unpack('#nearby=broken')).rejects.toThrow();
  const oversized = await pack(details, { type: 'offer', sdp: sdp + ' '.repeat(20000) });
  await expect(unpack(oversized)).rejects.toThrow();
});

class Guest {
  messages: ServerMessage[] = [];
  onMessage = (_raw: string) => {};
  onClose = () => {};
  close() { this.onClose(); }
  send(raw: string) { this.messages.push(JSON.parse(raw)); }
  submit(m: ClientMessage) { this.onMessage(JSON.stringify(m)); }
}

const hello = { t: 'hello', name: 'Player', avatar: 'cat', protocol: PROTOCOL_VERSION } satisfies ClientMessage;

for (const v of VARIANT_LIST) for (const preset of v.presets) {
  test('Nearby deal, privacy and reconnect for ' + v.id + '/' + preset.id, async () => {
    const host = new NearbyHost();
    const local: ServerMessage[] = [];
    host.receive = raw => local.push(JSON.parse(raw));
    try {
      const config = { variant: v.id, opts: preset.opts };
      host.send(hello);
      host.send({ t: 'createRoom', config, timing: UNTIMED });
      await Promise.resolve();
      const code = local.findLast(m => m.t === 'room')?.room?.code;
      if (!code) throw Error('No room');
      const n = seatCount(config);
      const guests = Array.from({ length: n }, (_, i) => {
        const guest = new Guest();
        host.attach(guest);
        guest.submit(hello);
        guest.submit({ t: 'joinRoom', code });
        if (i < n - 1) {
          guest.submit({ t: 'takeSeat', seat: i + 1 });
          guest.submit({ t: 'ready', ready: true });
        }
        return guest;
      });
      host.send({ t: 'start' });
      await Promise.resolve();
      [local, ...guests.map(g => g.messages)].forEach((messages, seat) => {
        const game = messages.find(m => m.t === 'game')?.update;
        if (!game) throw Error('No deal');
        expect(game.view.seat).toBe(seat < n ? seat : null);
        expect(game.view.hand.length > 0).toBe(seat < n);
        const deal = game.events.find(e => e.type === 'handStart');
        if (!deal) throw Error('Missing deal');
        deal.hands.forEach((hand, i) => expect(hand.every(tile => i === seat ? tile >= 0 : tile === -1)).toBeTrue());
        for (const e of game.events) if (e.type === 'draw' && e.seat !== seat) expect(e.tile).toBe(-1);
        expect(game.view).not.toHaveProperty('seed');
        expect(game.view.wall).not.toHaveProperty('tiles');
      });
      const guest = guests[0]!;
      const token = guest.messages.find(m => m.t === 'welcome')?.token;
      expect(token).toMatch(/^[\w-]{32}$/);
      guest.close();
      const resume = new Guest();
      host.attach(resume);
      resume.submit({ ...hello, token });
      const snapshot = resume.messages.find(m => m.t === 'game')?.update;
      expect(snapshot?.snapshot).toBeTrue();
      expect(snapshot?.view.seat).toBe(1);
      expect(snapshot?.view.hand).toEqual(guest.messages.find(m => m.t === 'game')?.update.view.hand);
    } finally {
      host.close();
    }
  });
}
