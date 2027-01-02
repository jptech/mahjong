/** One ordered, reliable pipe of text frames to a lobby or to a guest, whatever carries it. */
export interface Channel {
  /** How the frames travel: inside the page, over a WebSocket, straight to the other browser, or through a broker. */
  readonly path: 'local' | 'server' | 'direct' | 'relay';
  send(text: string): void;
  close(): void;
  onMessage: (text: string) => void;
  /** The other end is gone, or this one was closed. `code` is a WebSocket's. */
  onClose: (code?: number) => void;
}

/** Larger frames than any view of a table are not ours. */
export const MAX_FRAME = 64 * 1024;
