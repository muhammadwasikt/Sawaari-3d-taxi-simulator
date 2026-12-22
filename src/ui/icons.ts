/** Line icons drawn for this game on a 24 px grid. */
const PATHS = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  lock: 'M7 11V8a5 5 0 0110 0v3M5.5 11h13v9h-13zM12 14.5v2.5',
  wallet: 'M4 7h14a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 7l11-3v3M16 13.5h.01',
  gauge: 'M4.5 18a9 9 0 1115 0M12 14l4-5',
  wrench: 'M14.5 6.5a4 4 0 005 5L12 19a2.1 2.1 0 01-3-3zM19.5 11.5a4 4 0 00-1-5l-2 2-1.5-1.5 2-2a4 4 0 00-2.5 1.5',
  up: 'M12 19V6M6 11.5L12 5.5l6 6',
  paint: 'M12 3.5s6 6.4 6 10.6a6 6 0 01-12 0C6 9.9 12 3.5 12 3.5zM9.2 14.2a2.9 2.9 0 002.6 2.9',
  car: 'M4 16v-3.5l2-5A2 2 0 018 6h8a2 2 0 012 1.5l2 5V16M3.5 12.5h17M4 16h16v2.5h-3V16M7 16v2.5H4V16M7 14.2h.01M17 14.2h.01',
  star: 'M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8L7 19l1.1-5.5L4 9.7 9.6 9z',
  cart: 'M4 5h2.2l1.6 10h9.6l1.8-7H7M9.5 19.5h.01M16 19.5h.01',
  key: 'M14.5 9.5a4 4 0 11-3 3L4.5 19.5V21H8v-2.5h2.5V16l1-1M16.5 7.5h.01',
  seat: 'M8 4.5l1.2 8.5H16a2 2 0 012 2V20M9.2 13L8 17h7M7 20h9',
  coin: 'M12 4a8 8 0 100 16 8 8 0 000-16zM14.6 9.4c-.5-1-1.5-1.4-2.6-1.4-1.500 0-2.600.7-2.600 1.900 0 2.700 5.300 1.300 5.300 4.200 0 1.200-1.200 1.900-2.700 1.900-1.200 0-2.300-.5-2.800-1.500M12 6.500V8M12 16v1.500',
} as const;

export type IconName = keyof typeof PATHS;

export const icon = (name: IconName, size = 20): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
