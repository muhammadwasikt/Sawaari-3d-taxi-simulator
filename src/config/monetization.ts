/**
 * Settings from Vercel's environment variables. Those for advertising are used only when the
 * information pages are built (`site/render.ts`); the game itself shows no ads. See docs/ADSENSE.md.
 */
function readEnv(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (env?.[key] ?? '').trim();
  } catch {
    return '';
  }
}

export const MONETIZATION_CONFIG = { siteUrl: readEnv('VITE_SITE_URL') };
