import { fromPortal } from './portal';

/** Built for a game portal: one folder that runs from any place, without the pages of the site around it. */
export const PORTAL: boolean = import.meta.env?.MODE === 'portal';

/** Where the game's own files are: at the root of the site, or beside index.html on a portal. */
export const asset = (path: string): string => `${import.meta.env?.BASE_URL ?? '/'}${path.replace(/^\//, '')}`;

/** An information page. A portal has none, so there it is the one on the site. */
export const page = (path: string): string => (PORTAL ? fromPortal(`${String(import.meta.env.VITE_SITE_URL).replace(/\/$/, '')}${path}`, String(import.meta.env.VITE_PORTAL_NAME)) : path);
