import { CLOSED_DETAILS, DETAILS, HEADING, HOME_LINKS, SUMMARY } from '../src/config/about';
import { iconLinks } from './icons';
import { fromPortal } from '../src/config/portal';
import { AUTHOR, PAGES, VIDEO_DAY } from './pages';
import { accountMeta, authorEntity, esc, footer, header, publisherEntity, type SiteSettings } from './render';
import { withTagManager } from './tagManager';

export const HOME_TITLE = 'Free 3D Taxi Simulator Game Online, No Download | Sawari';
export const HOME_DESCRIPTION = 'Drive a taxi through real streets of New York, London, Tokyo and Cairo. Free 3D browser game for computer and phone: nine cars, traffic rules, offline play.';

/** For the page of the game itself; what the game is stands on the page at the root (site/landing.ts). */
export const GAME_TITLE = 'Play Sawari – 3D Taxi Simulator in the Browser';
export const GAME_DESCRIPTION = 'The game itself: choose a city, press Drive and pick up your first passenger. Runs in the browser on computer and phone, free and without an account.';

/** What the page at the root is, for search engines. Nothing in here that the page or the game does not show. */
export function data(s: SiteSettings): object {
  const { base } = s;
  const updated = PAGES.map((p) => p.updated).sort().at(-1)!;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['VideoGame', 'WebApplication'],
        '@id': `${base}/#game`,
        name: 'Sawari',
        alternateName: 'Sawari 3D Taxi Simulator',
        url: `${base}/`,
        potentialAction: { '@type': 'PlayAction', target: `${base}/play` },
        description: SUMMARY,
        image: `${base}/social-preview.jpg`,
        screenshot: ['/assets/site/new-york-taxi-game.webp', '/assets/site/london-taxi-game.webp', '/assets/site/tokyo-taxi-game.webp', '/assets/site/cairo-taxi-game.webp', '/assets/ui/screens/garage.webp'].map((p) => base + p),
        trailer: { '@id': `${base}/gameplay.html#video` },
        applicationCategory: 'GameApplication',
        applicationSubCategory: 'Driving simulator',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript and WebGL 2',
        gamePlatform: ['Web browser', 'Mobile browser'],
        genre: ['Simulation', 'Driving'],
        playMode: 'SinglePlayer',
        inLanguage: 'en',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        author: { '@id': `${base}/about.html#author` },
        publisher: { '@id': `${base}/#publisher` },
        datePublished: '2026-12-18',
        dateModified: updated,
      },
      { '@type': 'VideoObject', '@id': `${base}/gameplay.html#video`, name: 'Sawari gameplay video', description: PAGES.find((p) => p.file === 'gameplay.html')!.description, thumbnailUrl: `${base}/promo/poster.jpg`, uploadDate: `${VIDEO_DAY}T08:00:00Z`, duration: 'PT45S', contentUrl: `${base}/promo/sawari-promo.mp4` },
      { '@type': 'WebSite', '@id': `${base}/#site`, name: 'Sawari', url: `${base}/`, inLanguage: 'en', publisher: { '@id': `${base}/#publisher` } },
      publisherEntity(s),
      authorEntity(s),
    ],
  };
}

const picture = (name: string, alt: string, caption: string) => `<figure><img src="/assets/site/${name}.webp" width="1280" height="720" loading="lazy" alt="${alt}" /><figcaption>${caption}</figcaption></figure>`;

/** The page for browsers in which the game cannot start; a person or a crawler sees it in place of the loading screen. */
const plain = (): string => `<template id="plain">
  ${header('/')}
  <main id="text">
    <section class="notice"><h2 id="plain-why">The 3D game could not start in this browser</h2>
    <ul>
      <li>Bring the browser up to date. The game needs WebGL 2, which current versions of Chrome, Edge, Firefox and Safari have.</li>
      <li>Switch on graphics or hardware acceleration in the browser’s settings, then restart the browser.</li>
      <li>Close other tabs with games or video, or try another browser or device.</li>
    </ul>
    <p><a class="cta" href="/play">Try again</a></p></section>
    <!-- The heading of the loading screen moves here (index.html), so that the page has only one -->
    <div data-heading></div>
    <p>${SUMMARY}</p>
    <h2>What you do in the game</h2>
    <p>Take an offer, follow the arrows, and stop where the passenger waits. They walk to the car, get in, and pay at the window when you arrive. ${DETAILS}</p>
    <div class="two">
    ${picture('new-york-taxi-game', 'A yellow taxi on a New York avenue between brick houses and glass towers', 'New York: Midtown Manhattan, on the right.')}
    ${picture('london-taxi-game', 'A yellow taxi on the left side of a London street between stone houses', 'London: round Trafalgar Square, on the left.')}
    ${picture('tokyo-taxi-game', 'A yellow taxi in a Tokyo street under upright shop signs', 'Tokyo: the main roads and lanes of Shibuya.')}
    ${picture('cairo-taxi-game', 'A yellow taxi in a Cairo street with palms and balconies', 'Cairo: the streets round Tahrir Square.')}
    </div>
    <h2>Guides you can read here</h2>
    <ul class="links">${HOME_LINKS.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}</ul>
  </main>
  ${footer()}
  </template>`;

/** For a portal that allows no way out of the game: no address, no link, no other company, only the game. */
export function renderClosed(html: string): string {
  const fill: Record<string, string> = {
    'title and data': '<title>Sawari 3D Taxi Simulator</title>',
    icons: '',
    introduction: `<h1>${HEADING}</h1>\n      <p>${SUMMARY}</p>\n      <p class="ld-more">${CLOSED_DETAILS}</p>`,
    // The words for a browser without 3D and the button, nothing to read on
    'plain page': `${plain().replace(header('/'), '').replace(/<!-- The heading of[\s\S]*<\/main>/, '</main>').replace(footer(), '')}`,
    'tag manager: head': '',
    'tag manager: body': '',
  };
  for (const [name, text] of Object.entries(fill)) {
    if (!html.includes(`<!-- ${name} -->`)) throw new Error(`index.html: no place for ${name}`);
    html = html.replace(`<!-- ${name} -->`, () => text);
  }
  return html
    .replace(/ *<link rel="canonical"[^>]*>\n/, '')
    .replace(/ *<meta (?:property="og:|name="(?:twitter:|robots|apple-|mobile-web))[^>]*>\n/g, '')
    .replace(/ *<nav aria-label="About the game">[\s\S]*?<\/nav>\n/, '')
    .replace(/ href="\/(?:play)?"/g, ' href="./index.html"')
    .replace(/ srcset="([^"]*)"/g, (_, set: string) => ` srcset="${set.replace(/(^|, )\//g, '$1./')}"`)
    .replace(/ (src|href)="\/(?!\/)/g, ' $1="./')
    .replace("css.href = '/site.css'", "css.href = './site.css'");
}

/** Fills index.html: title, data for search engines, introduction, Tag Manager, and the page for browsers without 3D. `portal` is the name of a game portal. */
export function renderHome(html: string, s: SiteSettings, portal = ''): string {
  const put = (name: string, text: string) => {
    if (!html.includes(`<!-- ${name} -->`)) throw new Error(`index.html: no place for ${name}`);
    html = html.replace(`<!-- ${name} -->`, () => text);
  };
  put('title and data', `<title>${esc(GAME_TITLE)}</title>
  <meta name="description" content="${esc(GAME_DESCRIPTION)}" />
  <meta name="author" content="${AUTHOR}" />
  <meta property="og:title" content="${esc(GAME_TITLE)}" />
  <meta property="og:description" content="${esc(GAME_DESCRIPTION)}" />
  <meta name="twitter:title" content="${esc(GAME_TITLE)}" />
  <meta name="twitter:description" content="${esc(GAME_DESCRIPTION)}" />
  ${accountMeta(s)}
  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', '@id': `${s.base}/play`, url: `${s.base}/play`, name: GAME_TITLE, description: GAME_DESCRIPTION, inLanguage: 'en', isPartOf: { '@id': `${s.base}/#site` }, about: { '@id': `${s.base}/#game` }, publisher: publisherEntity(s) })}</script>`);
  put('icons', iconLinks());
  put('introduction', `<h1>${HEADING}</h1>
      <p>${SUMMARY}</p>
      <p class="ld-more">${DETAILS}</p>`);
  put('plain page', plain());
  if (portal) {
    // One folder that runs anywhere: files beside index.html, guides on the site, nothing that advertises
    html = html
      .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(`Sawari 3D Taxi Simulator (${portal})`)}</title>`)
      .replace('<!-- tag manager: body -->', '')
      .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
      .replace(/<meta name="google-adsense-account"[^>]*>/, '')
      .replace(/ href="(\/[\w-]+\.html)"/g, (_, path: string) => ` href="${esc(fromPortal(`${s.base}${path}`, portal))}"`)
      .replace(/ href="\/(?:play)?"/g, ' href="./index.html"')
      .replaceAll('__SAWARI_BASE__/play', '__SAWARI_BASE__/')
      .replace(/ srcset="([^"]*)"/g, (_, set: string) => ` srcset="${set.replace(/(^|, )\//g, '$1./')}"`)
      .replace(/ (src|href)="\/(?!\/)/g, ' $1="./')
      .replace("css.href = '/site.css'", "css.href = './site.css'");
  }
  return withTagManager(html, portal, s.base).replaceAll('__SAWARI_BASE__', s.base).replaceAll('__SAWARI_EMAIL__', s.email);
}
