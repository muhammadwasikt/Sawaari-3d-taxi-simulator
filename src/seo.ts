/** The root of the site, whatever path or query string the game was opened with. The game itself is at `/play`. */
export function homeCanonicalUrl(configuredSiteUrl: string, currentOrigin: string): string {
  const configured = configuredSiteUrl.trim().replace(/\/+$/, '');
  const origin = /^https?:\/\//i.test(configured) ? configured : currentOrigin.replace(/\/+$/, '');
  return `${origin}/`;
}
