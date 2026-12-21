/**
 * The cast. Each opponent has a distinct temperament expressed through the bot's parameters.
 * Portrait ids refer to images in the client's asset folder.
 */
export interface Persona {
  id: string;
  name: string;
  title: string;
  portrait: string;
  blurb: string;
  /** 0..1 — efficiency accuracy (low values make occasional suboptimal discards). */
  skill: number;
  /** 0..1 — willingness to push against threats. */
  aggression: number;
  /** 0..1 — willingness to call tiles. */
  calls: number;
  /** 0..1 — attention to deal-in danger. */
  defense: number;
  /** 0..1 — tendency to declare riichi rather than stay silent. */
  riichi: number;
}

export const PERSONAS: Persona[] = [
  { id: 'crane', name: 'Master Crane', title: 'The Old Scholar', portrait: 'crane', blurb: 'Patient, precise and impossible to read. Rarely deals in; never wastes a tile.', skill: 0.95, aggression: 0.5, calls: 0.35, defense: 0.95, riichi: 0.7 },
  { id: 'fox', name: 'Madame Fox', title: 'The Merchant', portrait: 'fox', blurb: 'Calls quickly, bluffs freely and loves an expensive flush.', skill: 0.8, aggression: 0.75, calls: 0.8, defense: 0.55, riichi: 0.6 },
  { id: 'tiger', name: 'General Tiger', title: 'The Vanguard', portrait: 'tiger', blurb: 'Pushes every hand to the bitter end. Brave, loud and occasionally reckless.', skill: 0.75, aggression: 0.95, calls: 0.6, defense: 0.3, riichi: 0.95 },
  { id: 'tortoise', name: 'Elder Tortoise', title: 'The Wall', portrait: 'tortoise', blurb: 'Slow and immovable. Folds at the first sign of danger and waits for gifts.', skill: 0.85, aggression: 0.2, calls: 0.2, defense: 1, riichi: 0.5 },
  { id: 'owl', name: 'Strategist Owl', title: 'The Calculator', portrait: 'owl', blurb: 'Counts every tile. Plays for maximum efficiency and the best possible wait.', skill: 1, aggression: 0.6, calls: 0.45, defense: 0.8, riichi: 0.8 },
  { id: 'redpanda', name: 'Little Red Panda', title: 'The Apprentice', portrait: 'redpanda', blurb: 'Eager and cheerful, still learning which tiles are dangerous.', skill: 0.35, aggression: 0.6, calls: 0.55, defense: 0.15, riichi: 0.9 },
  { id: 'cat', name: 'Midnight Cat', title: 'The Wanderer', portrait: 'cat', blurb: 'Curious and unpredictable, with a knack for the last tile.', skill: 0.8, aggression: 0.65, calls: 0.5, defense: 0.6, riichi: 0.75 },
  { id: 'rabbit', name: 'Snow Rabbit', title: 'The Traveller', portrait: 'rabbit', blurb: 'Gentle and hopeful — always chasing the beautiful hand.', skill: 0.6, aggression: 0.45, calls: 0.35, defense: 0.5, riichi: 0.65 },
];

export const PERSONA_BY_ID: Record<string, Persona> = Object.fromEntries(PERSONAS.map((p) => [p.id, p]));

export function persona(id: string): Persona {
  return PERSONA_BY_ID[id] ?? PERSONAS[0]!;
}
