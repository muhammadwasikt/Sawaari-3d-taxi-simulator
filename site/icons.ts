import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

/** The pictures as they lie in `public`, and under these names they stay reachable. */
const FILES = {
  tab: 'icon.svg',
  small: 'icon-96.png',
  ico: 'favicon.ico',
  apple: 'apple-touch-icon.png',
  medium: 'pwa-192x192.png',
  large: 'pwa-512x512.png',
  maskable: 'pwa-maskable-512x512.png',
} as const;
export type IconName = keyof typeof FILES;

const read = (name: IconName) => fs.readFileSync(path.resolve(import.meta.dirname, '../public', FILES[name]));

/**
 * The address of an icon, with a piece of its content in the name. Browsers keep the icon of a tab
 * and of an installed app for good as long as its address stays the same.
 */
export function icon(name: IconName): string {
  const mark = createHash('sha256').update(read(name)).digest('hex').slice(0, 8);
  return `/icons/taxi-${name}-${mark}${path.extname(FILES[name])}`;
}

/** Every icon under its own address, for the build. */
export const iconFiles = (): { fileName: string; source: Buffer }[] => (Object.keys(FILES) as IconName[]).map((name) => ({ fileName: icon(name).slice(1), source: read(name) }));

/** For the head of every page: the drawn one first, which stays sharp at any size. */
export const iconLinks = (): string => `<link rel="icon" type="image/svg+xml" href="${icon('tab')}" sizes="any" />
  <link rel="icon" type="image/png" href="${icon('medium')}" sizes="192x192" />
  <link rel="icon" type="image/png" href="${icon('small')}" sizes="96x96" />
  <link rel="icon" href="${icon('ico')}" sizes="16x16 32x32 48x48" />
  <link rel="apple-touch-icon" href="${icon('apple')}" />`;
