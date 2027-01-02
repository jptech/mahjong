/** Line icons, drawn on a 24-pixel grid. They only ever accompany words or an aria-label. */
const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2',
  chat: 'M4 5h16v11H11l-5 4v-4H4z',
  send: 'M4 12h15M13 6l6 6-6 6',
  wifi: 'M3 9a14 14 0 0118 0M6.5 13a9 9 0 0111 0M10 17a3.5 3.5 0 014 0',
  book: 'M4 5h6a2 2 0 012 2v12a2 2 0 00-2-2H4zM20 5h-6a2 2 0 00-2 2v12a2 2 0 012-2h6z',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zM12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5',
  people: 'M16 20v-1a6 6 0 0 0-12 0v1M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a3.5 3.5 0 0 1 0 7m1 3q4 1 4 6',
  door: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
