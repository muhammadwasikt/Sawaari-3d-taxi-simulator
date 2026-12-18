/**
 * Web Monetization & Deployment Configuration for Vercel + Custom Domain.
 *
 * You can configure these values in Vercel Project Settings -> Environment Variables:
 *   - VITE_ADSENSE_CLIENT      (e.g. "ca-pub-1234567890123456")
 *   - VITE_ADSENSE_MENU_SLOT   (numeric AdSense display slot ID for Title / Menus)
 *   - VITE_ADSENSE_SUMMARY_SLOT (numeric AdSense display slot ID for Ride Summary)
 *   - VITE_SITE_URL            (e.g. "https://yoursite.com")
 */
export interface WebMonetizationConfig {
  adsenseClientId: string;
  menuAdSlotId: string;
  summaryAdSlotId: string;
  siteUrl: string;
}

function readEnv(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (env?.[key] ?? '').trim();
  } catch {
    return '';
  }
}

export const MONETIZATION_CONFIG: WebMonetizationConfig = {
  adsenseClientId: readEnv('VITE_ADSENSE_CLIENT'),
  menuAdSlotId: readEnv('VITE_ADSENSE_MENU_SLOT'),
  summaryAdSlotId: readEnv('VITE_ADSENSE_SUMMARY_SLOT'),
  siteUrl: readEnv('VITE_SITE_URL'),
};

export function isValidAdSenseClientId(clientId: string): boolean {
  return /^ca-pub-\d{10,20}$/.test(clientId);
}

export function isValidAdSlotId(slotId: string): boolean {
  return /^\d{6,20}$/.test(slotId);
}

export function isAdSenseEnabled(): boolean {
  return isValidAdSenseClientId(MONETIZATION_CONFIG.adsenseClientId);
}
