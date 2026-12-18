import {
  isAdSenseEnabled,
  isValidAdSlotId,
  MONETIZATION_CONFIG,
} from '../config/monetization';

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

let scriptInjected = false;

/**
 * Loads the official Google AdSense Auto Ads / Display Ads script once when
 * VITE_ADSENSE_CLIENT is configured and the browser is online.
 */
export function initWebAds(): void {
  if (typeof document === 'undefined' || !isAdSenseEnabled()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const clientId = MONETIZATION_CONFIG.adsenseClientId;
  if (!document.querySelector('meta[name="google-adsense-account"]')) {
    const meta = document.createElement('meta');
    meta.name = 'google-adsense-account';
    meta.content = clientId;
    document.head.appendChild(meta);
  }

  if (scriptInjected || document.querySelector('script[data-sawari-adsense="true"]')) {
    return;
  }

  scriptInjected = true;
  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.dataset.sawariAdsense = 'true';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
  document.head.appendChild(script);
}

/**
 * Renders a Google AdSense display unit ONLY in non-gameplay menu contexts
 * and ONLY when a valid publisher & slot ID are configured.
 */
export function renderAdSlotHtml(placement: 'menu' | 'summary'): string {
  if (!isAdSenseEnabled()) return '';

  const slotId =
    placement === 'summary'
      ? MONETIZATION_CONFIG.summaryAdSlotId || MONETIZATION_CONFIG.menuAdSlotId
      : MONETIZATION_CONFIG.menuAdSlotId;

  if (!isValidAdSlotId(slotId)) return '';

  const clientId = MONETIZATION_CONFIG.adsenseClientId;
  return `
    <div class="pointer-events-auto w-full rounded-lg border border-slate-800 bg-slate-950/90 p-2 text-center overflow-hidden" aria-label="Sponsored Advertisement">
      <div class="text-[9px] uppercase tracking-widest text-slate-500 mb-1">Advertisement</div>
      <ins
        class="adsbygoogle"
        style="display:block;min-height:50px"
        data-ad-client="${clientId}"
        data-ad-slot="${slotId}"
        data-ad-format="horizontal"
        data-full-width-responsive="true"
      ></ins>
    </div>
  `;
}

/**
 * Initializes any newly rendered <ins class="adsbygoogle"> slots cleanly.
 */
export function activateAdSlotsIn(container: HTMLElement): void {
  if (!isAdSenseEnabled()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const slots = container.querySelectorAll<HTMLElement>('ins.adsbygoogle');
  slots.forEach((el) => {
    if (el.dataset.adInit === '1') return;
    el.dataset.adInit = '1';
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // Ad blockers or offline contexts fail silently without affecting gameplay
    }
  });
}
