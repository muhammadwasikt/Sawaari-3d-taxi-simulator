import fs from 'node:fs';
import path from 'node:path';
import { GLOBAL_CITIES } from '../src/data/cities';
import { calculateFareBreakdown } from '../src/game/economy';
import { VEHICLE_CATALOG } from '../src/constants';
import { HOME_LINKS } from '../src/config/about';
import { iconLinks } from './icons';
import { data, HOME_DESCRIPTION, HOME_TITLE } from './home';
import { AUTHOR, AUTHOR_LINKS, FAQ, PAGES } from './pages';
import { accountMeta, esc, footer, header, n, type SiteSettings } from './render';
import { TAG_BODY, tagHead } from './tagManager';

/** What stands in an address that is meant for the game: such links are older than this page. */
export const GAME_PARAMS = ['city', 'look', 'fps', 'debug', 'autostart', 'light', 'drive', 'repairs', 'restarts', 'fresh', 'parts', 'line'];

/** Before anything is drawn: who wants the game goes on to it, with everything that stands in the address. */
export const passOn = `(function () {
      var q = new URLSearchParams(location.search), on = ${JSON.stringify(GAME_PARAMS)}.some(function (k) { return q.has(k); });
      var is = function (m) { return matchMedia('(display-mode: ' + m + ')').matches; };
      // The installed game began here before this page was there
      if (is('standalone') || is('minimal-ui') || (is('fullscreen') && matchMedia('(pointer: coarse)').matches) || navigator.standalone === true) on = true;
      // The game was loading itself again
      try { if (Date.now() - Number(sessionStorage.getItem('sawari_drive_pressed') || 0) < 180000) on = true; } catch (err) {}
      if (on) location.replace('/play' + location.search + location.hash);
    })();`;

const script = `(function () {
      try {
        var save = JSON.parse(localStorage.getItem('sawari_save_backup_v1') || '{}');
        if (save.totalRidesCompleted > 0 || localStorage.getItem('sawari_first_ride_done_v1') === '1') {
          document.querySelectorAll('[data-play]').forEach(function (a) { a.textContent = 'Continue playing'; });
          // A player who only looks in here still gets the new version for playing without a connection
          if (navigator.serviceWorker && navigator.serviceWorker.controller && !(navigator.connection || {}).saveData) {
            var store = function () { navigator.serviceWorker.ready.then(function (r) { r.active.postMessage({ type: 'store' }, [new MessageChannel().port2]); }); };
            navigator.serviceWorker.addEventListener('controllerchange', store);
            addEventListener('load', function () { setTimeout(store, 3000); });
          }
        }
      } catch (err) {}
      // The button at the lower edge, as long as the one in the picture is out of sight
      var bar = document.querySelector('.play-bar'), hero = document.querySelector('.hero');
      if (!window.IntersectionObserver) return bar.classList.add('on');
      new IntersectionObserver(function (e) { bar.classList.toggle('on', !e[0].isIntersecting); }).observe(document.querySelector('.hero .play'));
      // The film: only with a good connection, only while it is to be seen, and never for those who want no motion
      var film = hero.querySelector('video'), stop = hero.querySelector('button'), net = navigator.connection || {};
      if (net.saveData || /2g/.test(net.effectiveType || '') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var paused = false, seen = false;
      var go = function () { if (seen && !paused && !document.hidden) { var p = film.play(); if (p) p.catch(function () {}); } else film.pause(); };
      film.addEventListener('playing', function () { film.classList.add('on'); stop.hidden = false; });
      stop.addEventListener('click', function () { paused = !paused; stop.textContent = paused ? 'Play the film' : 'Pause the film'; go(); });
      document.addEventListener('visibilitychange', go);
      var begin = function () { setTimeout(function () {
        film.src = matchMedia('(max-width: 700px)').matches ? '/assets/site/home-film-phone.mp4' : '/assets/site/home-film.mp4';
        new IntersectionObserver(function (e) { seen = e[0].isIntersecting; go(); }).observe(film);
      }, 400); };
      if (document.readyState === 'complete') begin(); else addEventListener('load', begin);
    })();`;

const picture = (name: string, alt: string, sizes: string) => `<img src="/assets/site/home-${name}.webp" srcset="/assets/site/640/home-${name}.webp 640w, /assets/site/home-${name}.webp 1280w" sizes="${sizes}" width="1280" height="720" loading="lazy" decoding="async" alt="${alt}" />`;
const HALF = '(max-width: 700px) 100vw, 540px';

const STEPS: [string, string, string, string][] = [
  ['offer', 'Accept a ride', 'An offer shows the street, the distance and the money. You have 30 seconds to decide.', 'The game with a ride offer from a passenger in New York and the buttons Decline and Accept'],
  ['pickup', 'Pick up the passenger', 'Follow the arrows on the road and stop at the kerb. The passenger walks over, opens the door and gets in.', 'A passenger opens the door of a yellow taxi in front of shops in London'],
  ['drive', 'Drive by the rules', 'Red lights, speed limits and one-way streets count. The round sign beside the dial shows the limit of the street.', 'A yellow taxi on the way through Tokyo with the route, the map and the speed on the screen'],
  ['pays', 'Drop them off', 'Stop where the route ends. The passenger gets out, comes to your window and pays.', 'A passenger stands at the window of the taxi and speaks with the driver'],
  ['bill', 'See what it brought', 'The bill lists fare, tip, the bonus for a clean drive, and what the platform keeps.', 'The bill after a ride with fare, tip, clean drive and platform share'],
  ['accident', 'When it goes wrong', 'Hit somebody and an ambulance comes. Then the police stand at your window, and you pay a fine.', 'Two paramedics help an injured person in front of a taxi in Tokyo, a stretcher stands beside them'],
];

const CITIES: Record<string, [string, string, string]> = {
  metro_central: ['city-new-york', 'Midtown Manhattan. Long one-way avenues, on the right.', 'A yellow taxi on a New York avenue between brick houses and glass towers'],
  london_thames: ['city-london', 'The streets round Trafalgar Square. On the left, mostly at 20 mph.', 'A yellow taxi in a London street with shops and light stone houses'],
  tokyo_shibuya: ['city-tokyo', 'Shibuya. Wide main roads and lanes hardly wider than a van, on the left.', 'A yellow taxi on a wide street in Tokyo with trees and tall buildings'],
  cairo_nile: ['city-cairo', 'Round Tahrir Square. Palms, one-way streets, and the only city with a tuk-tuk.', 'A yellow taxi in a Cairo street with palms'],
};

/** The others stand in the footer. */
const GUIDES = ['/how-to-play.html', '/earn-more.html', '/traffic-rules.html', '/controls.html', '/tuk-tuk.html', '/making-of.html'];
const ASKED = ['Do I have to download or pay for anything?', 'Does it work on phones?', 'It is slow on my phone. What can I do?', 'Can I play offline?', 'Where is my progress saved?', 'Are the cities real?', 'Is there advertising?'];

/** One ride worked out by the game itself, so that the page cannot say something else than the bill. */
function money(): string {
  const metres = 750;
  const f = calculateFareBreakdown({ jobId: '', passengerName: '', pickupLabel: '', dropoffLabel: '', distanceM: metres, durationSec: 70, baseFare: Math.round(45 + metres * 0.42), timeBonusThresholdSec: Math.round(metres / 9.5), vipMultiplier: 1, satisfaction: 100, collisionsDuringRide: 0, vehicleBaseFareMultiplier: 1, cleanDrive: true });
  const all = f.baseFare + f.tipBonus + (f.cleanBonus ?? 0);
  const row = (what: string, sum: string) => `<tr><th scope="row">${what}</th><td>${sum}</td></tr>`;
  return `<div class="money">
      <table><caption>One good ride of ${metres} metres</caption><tbody>
        ${row('Fare', n(f.baseFare))}${row('Tip, happy passenger and in time', `+${n(f.tipBonus)}`)}${row('Clean drive', `+${n(f.cleanBonus ?? 0)}`)}${row('Platform share', `−${n(all - f.driverShare)}`)}
      </tbody><tfoot>${row('You keep', n(f.driverShare))}</tfoot></table>
      <table><caption>What can take it away again</caption><tbody>
        ${row('Fuel, for each ride', 'about 3')}${row('Repairs after a knock', 'from 15')}${row('A fine for a red light or speeding', '15')}${row('A stop by the police', '80')}${row('Hitting a person', '150 to 350')}
      </tbody></table>
    </div>
    <p>All sums are credits, the play money of the game. <a href="/earn-more.html">How fares and tips are worked out</a></p>`;
}

const CSS = `
    .hero { position: relative; display: flex; align-items: flex-end; min-height: min(88svh, 780px); overflow: hidden; isolation: isolate; background: #0b0d11; }
    .hero .shown { position: absolute; inset: 0 0 0 24%; }
    .hero .shown > *, .hero .shown img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: 0; background: none; }
    .hero .shown img, .hero video { object-position: 50% 62%; }
    /* A line less than the picture under it, so that browsers take that one for the page's first big picture */
    .hero .shown video { opacity: 0; transition: opacity 0.5s; top: 2px; height: calc(100% - 2px); }
    .hero .shown video.on { opacity: 1; }
    .hero .shown::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to right, #0b0d11, rgb(11 13 17 / 0.55) 18%, transparent 42%), linear-gradient(to top, #0b0d11, transparent 16%); }
    .hero-in { position: relative; z-index: 1; width: 100%; max-width: 1040px; margin-inline: auto; padding: 0 20px clamp(26px, 6vh, 56px); }
    .hero h1 { font: italic 800 clamp(46px, 9.6vw, 104px)/0.9 'Sawari Display', 'Arial Narrow', system-ui, sans-serif; margin: 0 0 14px; max-width: 9ch; text-shadow: 0 2px 18px rgb(8 10 13 / 0.6); }
    .hero p { font-size: clamp(18px, 2.2vw, 21px); line-height: 1.45; max-width: 34ch; margin: 0 0 20px; }
    .play { display: inline-block; background: var(--amber); color: #17130a; font: 700 24px/1 'Sawari Display', system-ui, sans-serif; text-decoration: none; padding: 18px 34px; border-radius: 4px; }
    .play:hover { background: #ffc34d; }
    .play:focus-visible, .hero button:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
    .hero .small { font-size: 15px; color: var(--soft); margin: 14px 0 0; }
    .hero button { position: absolute; z-index: 1; right: 14px; bottom: 12px; background: rgb(8 10 13 / 0.6); color: #fff; border: 0; border-radius: 3px; padding: 10px 12px; font: 500 14px/1 system-ui, sans-serif; }
    .home > section { padding-top: 26px; max-width: none; }
    .home h2 { font: italic 800 clamp(32px, 4.6vw, 46px)/1 'Sawari Display', 'Arial Narrow', system-ui, sans-serif; margin: 46px 0 16px; }
    .home h3 { font-size: 20px; line-height: 1.25; margin: 12px 0 4px; }
    .home p { max-width: 64ch; }
    .story p { font-size: 1.12em; line-height: 1.6; }
    .story p:first-of-type { font-size: 1.3em; line-height: 1.45; }
    .steps, .towns { list-style: none; padding: 0; margin: 24px 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 30px 28px; max-width: none; }
    .steps { counter-reset: step; }
    .steps li, .towns li { margin: 0; }
    .steps h3::before { counter-increment: step; content: counter(step) '. '; color: var(--amber); }
    .steps p, .towns p { margin: 0; color: var(--soft); }
    .towns a { display: block; color: var(--ink); text-decoration: none; }
    .towns a:hover h3 { color: #ffc14a; }
    .money { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 8px 48px; margin: 18px 0; }
    .money caption { text-align: start; font-weight: 600; font-size: 18px; padding-bottom: 6px; }
    .money table { align-self: start; font-size: 17px; }
    .money tbody th { font-weight: 400; }
    .money td { text-align: end; padding-inline-end: 0; white-space: nowrap; }
    .money tfoot th, .money tfoot td { font-weight: 700; font-size: 22px; color: var(--amber); border: 0; }
    .cars { list-style: none; padding: 0; margin: 20px 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(46%, 220px), 1fr)); gap: 20px 16px; max-width: none; }
    .cars li { margin: 0; font-weight: 600; line-height: 1.35; }
    .cars img { width: auto; max-width: 100%; height: auto; background: none; }
    .cars span { display: block; font-weight: 400; font-size: 15px; color: var(--soft); }
    .home details { border-bottom: 1px solid var(--line); max-width: 72ch; }
    .home summary { font-weight: 600; font-size: 18px; padding: 14px 0; cursor: pointer; }
    .home details p { margin: 0 0 16px; }
    .maker { display: grid; grid-template-columns: 168px 1fr; gap: 8px 32px; align-items: start; }
    .maker img { width: 168px; height: 168px; border-radius: 50%; }
    .maker h3 { margin-top: 0; }
    .maker .links-out { display: flex; flex-wrap: wrap; gap: 0 22px; }
    .maker .links-out a { padding-block: 10px; }
    .play-bar { position: fixed; z-index: 5; inset: auto 0 0; padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); background: #0b0d11; border-top: 1px solid var(--line); transform: translateY(110%); visibility: hidden; transition: transform 0.2s, visibility 0.2s; }
    .play-bar.on { transform: none; visibility: visible; }
    .play-bar .play { display: block; text-align: center; padding-block: 16px; }
    @media (min-width: 761px) { .play-bar { display: none; } }
    @media (max-width: 760px) { .foot { padding-bottom: 110px; } .top nav { display: none; } .hero { min-height: 86svh; } .hero .shown { inset: 0 0 38% 0; } .hero .shown::after { background: linear-gradient(to top, #0b0d11, transparent 26%); } .hero h1 { max-width: none; font-size: clamp(38px, 12vw, 64px); } .hero h1 span { display: block; } .hero .shown::after { inset-block-end: -1px; } .hero p { max-width: 40ch; } .hero button { bottom: auto; top: 12px; } }
    @media (max-width: 520px) { .maker { grid-template-columns: 1fr; } .maker img { width: 132px; height: 132px; } }
    @media (prefers-reduced-motion: reduce) { .play-bar, .hero video { transition: none; } }`;

/** The page at the root: what the game is, for people who do not know it yet. No line of the game's code is in it. `fonts`: addresses of the two display fonts in this build. */
export function renderLanding(s: SiteSettings, fonts: { bold?: string; heavy?: string } = {}): string {
  const { base } = s;
  const face = (src: string | undefined, weight: number, style: string) => (src ? `@font-face { font-family: 'Sawari Display'; src: url('${src}') format('woff2'); font-weight: ${weight}; font-style: ${style}; font-display: swap; }\n    ` : '');
  const css = fs.readFileSync(path.resolve(import.meta.dirname, '../public/site.css'), 'utf8');
  const by = [...VEHICLE_CATALOG].sort((a, b) => a.price - b.price);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <script>
    ${passOn}
  </script>
  <title>${esc(HOME_TITLE)}</title>
  <meta name="description" content="${esc(HOME_DESCRIPTION)}" />
  <meta name="robots" content="index, follow, max-image-preview:large" />
  <link rel="canonical" href="${base}/" />
  <meta name="author" content="${AUTHOR}" />
  <meta property="og:url" content="${base}/" />
  <meta property="og:site_name" content="Sawari" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(HOME_TITLE)}" />
  <meta property="og:description" content="${esc(HOME_DESCRIPTION)}" />
  <meta property="og:image" content="${base}/social-preview.jpg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="A yellow taxi in a Tokyo street in the game Sawari" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(HOME_TITLE)}" />
  <meta name="twitter:description" content="${esc(HOME_DESCRIPTION)}" />
  <meta name="twitter:image" content="${base}/social-preview.jpg" />
  ${accountMeta(s)}
  <meta name="theme-color" content="#0b0d11" />
  ${iconLinks()}
  <link rel="preload" as="image" type="image/webp" href="/assets/site/home-poster-phone.webp" media="(max-width: 700px)" fetchpriority="high" />
  <link rel="preload" as="image" type="image/webp" href="/assets/site/home-poster.webp" media="(min-width: 701px)" fetchpriority="high" />
  ${fonts.heavy ? `<link rel="preload" as="font" type="font/woff2" href="${fonts.heavy}" crossorigin />` : ''}
  <style>
    ${face(fonts.heavy, 800, 'italic')}${face(fonts.bold, 700, 'normal')}${css}${CSS}
  </style>
  <script type="application/ld+json">${JSON.stringify(data(s))}</script>
  ${tagHead()}
</head>
<body>
  ${TAG_BODY}
  ${header('/')}
  <section class="hero" aria-label="Sawari">
    <div class="shown"><picture>
      <source media="(max-width: 700px)" srcset="/assets/site/home-poster-phone.webp" width="576" height="720" />
      <img src="/assets/site/home-poster.webp" width="1280" height="720" alt="A passenger walks up to a yellow taxi under palms in Cairo, seen from behind" fetchpriority="high" />
    </picture>
    <video muted loop playsinline preload="none" aria-hidden="true" tabindex="-1"></video></div>
    <div class="hero-in">
      <h1>Sawari <span>3D Taxi Simulator</span></h1>
      <p>Drive a taxi through New York, London, Tokyo and Cairo, pick up passengers, and see what is left at the end of the day.</p>
      <a class="play" data-play href="/play">Play now</a>
      <p class="small">Free, in the browser, on phone and computer. No account.</p>
    </div>
    <button type="button" hidden>Pause the film</button>
  </section>
  <main id="text" class="home">
    <section class="story">
      <h2>Why I made this game</h2>
      <p>I wanted people to feel what a driver’s day is really like.</p>
      <p>A ride request comes in. You accept it, find the passenger, pick them up, drive through real traffic and drop them off. Then you see what you earned, and what the day cost you.</p>
      <p>Things go wrong too. Break a traffic rule and you pay a fine. Hit someone and the ambulance comes, then the police.</p>
      <p>Most of us sit in the back seat and never think about any of this. I had this game built so that you can sit in the front seat for once, and see how a driver earns, what they spend, and what is left at the end.</p>
    </section>
    <section>
      <h2>One ride, step by step</h2>
      <ol class="steps">${STEPS.map(([name, title, text, alt]) => `<li>${picture(name, alt, HALF)}<h3>${title}</h3><p>${text}</p></li>`).join('')}</ol>
    </section>
    <section>
      <h2>What a driver earns, spends and keeps</h2>
      ${money()}
    </section>
    <section>
      <h2>Four cities on real street maps</h2>
      <ul class="towns">${GLOBAL_CITIES.map((c) => { const [name, text, alt] = CITIES[c.id]; return `<li><a href="/${PAGES.find((p) => p.city === c.id)!.file}">${picture(name, alt, HALF)}<h3>${c.name}</h3><p>${text}</p></a></li>`; }).join('')}</ul>
    </section>
    <section>
      <h2>Nine vehicles</h2>
      <p>You start with the yellow hatchback. The others cost credits, some also need a level.</p>
      <ul class="cars">${by.map((v) => `<li><img src="/assets/ui/cars/${v.id}.webp" width="264" height="168" loading="lazy" decoding="async" alt="${esc(v.name)}, seen from the front and the side" />${esc(v.name)}<span>${v.price ? `${n(v.price)} credits` : 'yours from the start'}, ${v.topSpeedKmh} km/h</span></li>`).join('')}</ul>
      <p><a href="/vehicles.html">All nine compared</a></p>
    </section>
    <section>
      <h2>Common questions</h2>
      ${ASKED.map((q) => { const found = FAQ.find(([x]) => x === q); if (!found) throw new Error(`no question "${q}"`); return `<details><summary>${esc(q)}</summary><p>${found[1]}</p></details>`; }).join('\n      ')}
      <p style="margin-top:16px"><a href="/faq.html">All questions</a></p>
    </section>
    <section>
      <h2>Guides</h2>
      <ul class="links">${HOME_LINKS.filter(([href]) => GUIDES.includes(href)).map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}</ul>
    </section>
    <section>
      <h2>Who made it</h2>
      <div class="maker">
        <img src="/assets/site/muhammad-wasi-imran-khatri.webp" width="400" height="400" loading="lazy" decoding="async" alt="${AUTHOR}" />
        <div>
          <h3>${AUTHOR}, web and app developer.</h3>
          <p>Hi, I’m Wasi. I build web apps with React, Next.js, Node.js, Express and Firebase. My other projects include MockStorage and a blog app built on the MERN stack.</p>
          <p>Sawari is my own idea: a taxi game that shows a driver’s day from the front seat. I decide how it should look and feel, and I test it on real phones. It is built with Three.js, with the help of AI coding tools.</p>
          <p>Found a bug or have an idea? <a href="/contact.html">Write to me</a>, I read every message.</p>
          <p class="links-out">${AUTHOR_LINKS.map(([label, href]) => `<a href="${href}" rel="me noopener">${label}</a>`).join('')}</p>
        </div>
      </div>
      <p><a class="play" data-play href="/play">Play now</a></p>
    </section>
  </main>
  ${footer()}
  <div class="play-bar"><a class="play" data-play href="/play">Play now</a></div>
  <script>
    ${script}
  </script>
</body>
</html>
`;
}
