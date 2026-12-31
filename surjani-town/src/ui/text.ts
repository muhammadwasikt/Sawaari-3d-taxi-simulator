import type { Button } from '../player/input.ts';

/** All words of the game stand here. English only; the signs in the streets are scenery. */
export const HINTS = { getIn: 'Get in', getOut: 'Get out', slower: 'Stop first', noRoom: 'No room to get out here', talk: 'Talk', give: 'Hand it over', take: 'Take the rope', fetch: 'Take it', pull: 'Use the switch' };
export const PADS: Record<Button, string> = { run: 'Run', jump: 'Jump', use: 'Use', horn: 'Horn', brake: 'Brake' };
export const TIPS = [
  'Any vehicle parked in front of a house can be borrowed. Moving ones have owners.',
  'Hold the horn: people in the lane will step aside.',
  'A motorcycle fits where a van does not.',
  'The streets are the real ones. The faces of the houses are imagined.',
];
export const KEYS = 'WASD move, Shift run, Space jump or brake\nE get in, H horn, M map';
export const THUMBS = 'Left thumb moves, right thumb looks';
export const INSTALL = {
  apple: 'Open this page in Safari. Tap Share, then Add to Home Screen, then Add.',
  other: 'Open the menu of your browser and choose Install app or Add to Home screen.',
  why: 'The game then opens from its own icon, fills the whole screen and plays without internet.',
};
