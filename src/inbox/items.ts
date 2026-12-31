/** One message as it comes from the store. All of it but the time was written by a stranger. */
export interface Item {
  id: string;
  rating: number;
  category: string;
  message: string;
  cityId: string;
  vehicleId: string;
  /** Milliseconds; 0 where the store has none. */
  at: number;
}

export interface Filter {
  category: string;
  /** 0: any number of stars. */
  rating: number;
  text: string;
}

const CITIES: Record<string, string> = { metro_central: 'New York', london_thames: 'London', tokyo_shibuya: 'Tokyo', cairo_nile: 'Cairo' };

/** `city_tuk_tuk` → `City tuk tuk`; a city by its name. */
export function nameOf(id: string): string {
  const known = CITIES[id];
  if (known) return known;
  const words = id.replace(/[_-]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : '-';
}

export function filtered(items: readonly Item[], { category, rating, text }: Filter): Item[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => {
    if (category && i.category !== category) return false;
    if (rating && i.rating !== rating) return false;
    const all = `${i.message} ${nameOf(i.cityId)} ${nameOf(i.vehicleId)} ${i.category}`.toLowerCase();
    return words.every((w) => all.includes(w));
  });
}

export function average(items: readonly Item[]): number | null {
  return items.length ? items.reduce((sum, i) => sum + i.rating, 0) / items.length : null;
}

/** A cell for a spreadsheet: what begins like a formula is made plain text, or it would be worked out on opening. */
export function cell(value: string | number): string {
  const text = String(value);
  const safe = typeof value === 'string' && /^[\s\u0000-\u001f]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function csv(items: readonly Item[]): string {
  const rows = items.map((i) => [i.at ? new Date(i.at).toISOString() : '', i.rating, i.category, i.message, nameOf(i.cityId), nameOf(i.vehicleId), i.id]);
  // The mark at the start tells Excel that this is UTF-8
  return `\ufeff${[['time', 'stars', 'kind', 'message', 'city', 'vehicle', 'id'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** What went wrong, in plain words. */
export function plainWords(code: string, online: boolean): string {
  if (!online || /network-request-failed|unavailable/.test(code)) return 'No connection. Check the internet and try again.';
  if (/popup-blocked/.test(code)) return 'The browser blocked the sign-in window. Allow pop-ups for this site and try again.';
  if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(code)) return 'The sign-in window was closed before it was done.';
  if (/unauthorized-domain/.test(code)) return 'Sign-in is not allowed from this address yet. Add it to the authorised domains in the Firebase console.';
  if (/permission-denied/.test(code)) return 'This account has no access.';
  return `Something went wrong${code ? ` (${code})` : ''}. Try again.`;
}
