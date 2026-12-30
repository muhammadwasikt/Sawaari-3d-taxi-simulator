/** Google Tag Manager for the start page and every information page. The only place with its ID. */
export const GTM_ID = 'GTM-K4N7TS9S';

/** Countries where nothing is stored for advertising or measuring until somebody agrees: EEA, UK and Switzerland. */
const ASK_FIRST = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB', 'CH'];

const hostOf = (base: string): string => (URL.canParse(base) ? new URL(base).hostname : '');

/**
 * For the end of the head: first the consent default, then the event the container starts from, and the
 * container itself once the page is there and has nothing to do, or somebody does something: it is as
 * large as a small page and would compete with the first picture. It reads what was noted before it came,
 * so visits count as before, except those that end within the first moments. Only with a connection, and
 * not on trial addresses of the host, which would count the maker's own visits. A game portal is named before the container, to be told apart from the site. There the
 * game runs in a frame on another site, where the browser keeps a cookie only with these flags, and
 * without its cookie Analytics sends nothing.
 */
export const tagHead = (portal = '', base = ''): string => `<!-- Google Tag Manager -->
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag() { dataLayer.push(arguments); }
    gtag('consent', 'default', {
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500,
      region: ${JSON.stringify(ASK_FIRST)},
    });
${portal && `    gtag('set', { cookie_flags: 'SameSite=None;Secure;Partitioned' });\n    dataLayer.push(${JSON.stringify({ platform: portal }).replaceAll('<', '\\u003c')});\n`}    dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    (() => {
      ${portal ? '' : `if (location.hostname.endsWith('.vercel.app') && location.hostname !== ${JSON.stringify(hostOf(base))}) return;\n      `}const signs = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
      let asked = false;
      const load = () => {
        if (asked || !navigator.onLine) return;
        asked = true;
        for (const sign of signs) removeEventListener(sign, load, true);
        const tag = document.createElement('script');
        tag.async = true;
        tag.src = 'https://www.googletagmanager.com/gtm.js?id=${GTM_ID}';
        document.head.append(tag);
      };
      for (const sign of signs) addEventListener(sign, load, { capture: true, passive: true });
      const later = () => (window.requestIdleCallback ? requestIdleCallback(load, { timeout: 2500 }) : setTimeout(load, 1200));
      if (document.readyState === 'complete') later();
      else addEventListener('load', later, { once: true });
    })();
  </script>
  <!-- End Google Tag Manager -->`;

/** For the beginning of the body. */
export const TAG_BODY = `<!-- Google Tag Manager (noscript) -->
  <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}" height="0" width="0" title="Google Tag Manager" style="display:none;visibility:hidden"></iframe></noscript>
  <!-- End Google Tag Manager (noscript) -->`;

/** Puts both into index.html, where comments keep their places. */
export const withTagManager = (html: string, portal = '', base = ''): string => html.replace('<!-- tag manager: head -->', () => tagHead(portal, base)).replace('<!-- tag manager: body -->', () => TAG_BODY);
