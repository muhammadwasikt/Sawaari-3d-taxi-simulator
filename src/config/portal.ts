/** An address on the site as a game portal links to it, so that visits show where they came from. */
export function fromPortal(url: string, portal: string): string {
  const [address, part] = url.split('#');
  return `${address}${address.includes('?') ? '&' : '?'}utm_source=${encodeURIComponent(portal)}&utm_medium=referral&utm_campaign=game_page${part ? `#${part}` : ''}`;
}
