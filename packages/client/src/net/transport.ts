import type { Action } from '@mahjong/engine';
import type { GameUpdate } from '@mahjong/protocol';

/** A connection to one match, local or online. The UI only talks to matches through this. */
export interface MatchTransport {
  readonly kind: 'local' | 'online' | 'tutorial';
  subscribe(fn: (u: GameUpdate) => void): () => void;
  submit(decisionId: string, action: Action): void;
  /** Ask for a full snapshot (e.g. after the tab was hidden). */
  resync(): void;
  close(): void;
}
