/** Google Tag Manager for the start page and every information page. The only place with its ID. */
export const GTM_ID = 'GTM-K4N7TS9S';

/** Countries where nothing is stored for advertising or measuring until somebody agrees: EEA, UK and Switzerland. */
const ASK_FIRST = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB', 'CH'];

/**
 * For the end of the head: first the consent default, then the container, and that only with a
 * connection. A game portal is named before the container, to be told apart from the site. There the
 * game runs in a frame on another site, where the browser keeps a cookie only with these flags, and
 * without its cookie Analytics sends nothing.
 */
export const tagHead = (portal = ''): string => `<!-- Google Tag Manager -->
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag() { dataLayer.push(arguments); }
    gtag('consent', 'default', {
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500,
      region: ${JSON.stringify(ASK_FIRST)},
    });
${portal && `    gtag('set', { cookie_flags: 'SameSite=None;Secure;Partitioned' });\n    dataLayer.push(${JSON.stringify({ platform: portal }).replaceAll('<', '\\u003c')});\n`}    if (navigator.onLine) (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
    new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
    j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
    'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
    })(window,document,'script','dataLayer','${GTM_ID}');
  </script>
  <!-- End Google Tag Manager -->`;

/** For the beginning of the body. */
export const TAG_BODY = `<!-- Google Tag Manager (noscript) -->
  <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}" height="0" width="0" title="Google Tag Manager" style="display:none;visibility:hidden"></iframe></noscript>
  <!-- End Google Tag Manager (noscript) -->`;

/** Puts both into index.html, where comments keep their places. */
export const withTagManager = (html: string, portal = ''): string => html.replace('<!-- tag manager: head -->', () => tagHead(portal)).replace('<!-- tag manager: body -->', () => TAG_BODY);
