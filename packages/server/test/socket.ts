/** A real WebSocket peer that queues incoming messages in order, including room snapshots. */
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '@mahjong/protocol';

export async function join(url: string, name: string, token?: string) {
  const socket = new WebSocket(url);
  const reader = new ReadableStream<ServerMessage>({
    start(c) {
      socket.onmessage = (e) => c.enqueue(JSON.parse(String(e.data)));
      socket.onclose = () => c.close();
      socket.onerror = () => c.error(new Error('Socket error'));
    },
  }).getReader();
  async function next<K extends ServerMessage['t']>(t: K): Promise<Extract<ServerMessage, { t: K }>> {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error('Socket closed waiting for ' + t);
      if (value.t === t) return value as Extract<ServerMessage, { t: K }>;
      if (value.t === 'error') throw new Error(value.code + ' ' + value.message);
    }
  }
  const send = (m: ClientMessage) => socket.send(JSON.stringify(m));
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve();
    socket.addEventListener('error', () => reject(new Error('WebSocket could not open')));
  });
  send({ t: 'hello', protocol: PROTOCOL_VERSION, name, avatar: 'owl', token });
  const welcome = await next('welcome');
  const room = (await next('room')).room;
  return { socket, next, send, room, token: welcome.token };
}
