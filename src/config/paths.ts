import { fromPortal } from './portal';

/** Built for a game portal: one folder that runs from any place, without the pages of the site around it. */
export const PORTAL: boolean = import.meta.env?.MODE === 'portal';

declare const __CLOSED__: boolean;
/**
 * Built for a portal that allows no way out of the game (CrazyGames): no links to the site, no requests to anybody, no
 * full screen of its own, and touch controls only for fingers. Known while building, so the others do not carry it.
 */
export const CLOSED: boolean = typeof __CLOSED__ !== 'undefined' && __CLOSED__;

/** Is a finger the way to play? A laptop with a touch screen is played with keys until somebody touches it. */
export const hasTouch = (): boolean =>
  CLOSED ? matchMedia('(pointer: coarse)').matches : 'ontouchstart' in window || navigator.maxTouchPoints > 0;

/** Where the game's own files are: at the root of the site, or beside index.html on a portal. */
export const asset = (path: string): string => `${import.meta.env?.BASE_URL ?? '/'}${path.replace(/^\//, '')}`;

/** An information page. A portal has none, so there it is the one on the site. */
export const page = (path: string): string => (CLOSED ? '' : PORTAL ? fromPortal(`${String(import.meta.env.VITE_SITE_URL).replace(/\/$/, '')}${path}`, String(import.meta.env.VITE_PORTAL_NAME)) : path);
