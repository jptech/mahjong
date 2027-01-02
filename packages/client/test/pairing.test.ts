/** Invitations made by hand: what they carry, and that only the matching reply is taken. */
import { expect, test } from 'bun:test';
import encodeQR from 'qr';
import decodeQR from 'qr/decode.js';
import { nonce, pack, unpack } from '../src/net/pairing.ts';

test('pairing preserves the Pages path and accepts only a matching reply', async () => {
  const details = { id: nonce(), table: nonce(), code: 'ABC234' };
  const sdp = 'v=0\r\ns=Mahjong\r\n';
  const offer = 'https://example.org/mahjong/' + (await pack(details, { type: 'offer', sdp }));
  const cells = encodeQR(offer, 'raw', { scale: 5, border: 4 });
  const pixels = Uint8Array.from(cells.flatMap((row) => row.flatMap((on) => (on ? [0, 0, 0] : [255, 255, 255]))));
  const decoded = decodeQR({ width: cells.length, height: cells.length, data: pixels });
  expect(await unpack(decoded)).toEqual({ ...details, sdp });
  const reply = await pack(details, { type: 'answer', sdp });
  expect(await unpack(reply, details)).toEqual({ ...details, sdp });
  for (const change of [{ table: nonce() }, { id: nonce() }, { code: 'ABC235' }]) {
    await expect(unpack(reply, { ...details, ...change })).rejects.toThrow();
  }
  await expect(unpack(reply)).rejects.toThrow();
  await expect(unpack(offer, details)).rejects.toThrow();
  await expect(unpack('#nearby=broken')).rejects.toThrow();
  const oversized = await pack(details, { type: 'offer', sdp: sdp + ' '.repeat(20000) });
  await expect(unpack(oversized)).rejects.toThrow();
});
