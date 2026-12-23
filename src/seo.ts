/**
 * The game lives at one URL. Whatever path or query string it was opened with,
 * its canonical address is the site root.
 */
export function homeCanonicalUrl(configuredSiteUrl: string, currentOrigin: string): string {
  const configured = configuredSiteUrl.trim().replace(/\/+$/, '');
  const origin = /^https?:\/\//i.test(configured) ? configured : currentOrigin.replace(/\/+$/, '');
  return `${origin}/`;
}
