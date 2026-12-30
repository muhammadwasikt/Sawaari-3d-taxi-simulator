import fs from 'node:fs';
import path from 'node:path';
import { GLOBAL_CITIES } from '../src/data/cities';
import { calculateFareBreakdown } from '../src/game/economy';
import { VEHICLE_CATALOG } from '../src/constants';
import { iconLinks } from './icons';
import { data, HOME_DESCRIPTION, HOME_TITLE } from './home';
import { AUTHOR, AUTHOR_LINKS, FAQ, PAGES } from './pages';
import { accountMeta, esc, footer, n, type SiteSettings } from './render';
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
      var bars = document.querySelectorAll('.play-bar, .bar'), hero = document.querySelector('.hero');
      if (!window.IntersectionObserver) return bars.forEach(function (b) { b.classList.add('on'); });
      new IntersectionObserver(function (e) { bars.forEach(function (b) { b.classList.toggle('on', !e[0].isIntersecting); }); }).observe(document.querySelector('.hero .play'));
      // The film: only with a good connection, only while it is to be seen, and never for those who want no motion
      var film = hero.querySelector('video'), stop = hero.querySelector('button'), net = navigator.connection || {};
      if (net.saveData || /2g/.test(net.effectiveType || '') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var paused = false, seen = false;
      var go = function () { if (seen && !paused && !document.hidden) { var p = film.play(); if (p) p.catch(function () {}); } else film.pause(); };
      film.addEventListener('playing', function () { film.classList.add('on'); stop.hidden = false; });
      stop.addEventListener('click', function () { paused = !paused; stop.classList.toggle('off', paused); stop.textContent = paused ? 'Play the film' : 'Pause the film'; go(); });
      document.addEventListener('visibilitychange', go);
      var begin = function () { setTimeout(function () {
        film.src = matchMedia('(max-width: 700px)').matches ? '/assets/site/home-film-phone.mp4' : '/assets/site/home-film.mp4';
        new IntersectionObserver(function (e) { seen = e[0].isIntersecting; go(); }).observe(film);
      }, 400); };
      if (document.readyState === 'complete') begin(); else addEventListener('load', begin);
    })();`;

const picture = (name: string, alt: string, sizes: string) => `<img src="/assets/site/home-${name}.webp" srcset="/assets/site/640/home-${name}.webp 640w, /assets/site/home-${name}.webp 1280w" sizes="${sizes}" width="1280" height="720" loading="lazy" decoding="async" alt="${alt}" />`;
const THIRD = '(max-width: 700px) 82vw, (max-width: 1000px) 50vw, 400px';
const TOWN = '(max-width: 1000px) 100vw, 50vw';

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
  cairo_nile: ['city-cairo', 'Round Tahrir Square. Palms, one-way streets, and the only city with a tuk-tuk.', 'A black and yellow rickshaw in a Cairo street with palms'],
};

const ASKED = ['Do I have to download or pay for anything?', 'Does it work on phones?', 'It is slow on my phone. What can I do?', 'Can I play offline?', 'Where is my progress saved?', 'Are the cities real?', 'Is there advertising?'];

/** One ride worked out by the game itself, so that the page cannot say something else than the bill. */
function money(): string {
  const metres = 750;
  const f = calculateFareBreakdown({ jobId: '', passengerName: '', pickupLabel: '', dropoffLabel: '', distanceM: metres, durationSec: 70, baseFare: Math.round(45 + metres * 0.42), timeBonusThresholdSec: Math.round(metres / 9.5), vipMultiplier: 1, satisfaction: 100, collisionsDuringRide: 0, vehicleBaseFareMultiplier: 1, cleanDrive: true });
  const all = f.baseFare + f.tipBonus + (f.cleanBonus ?? 0);
  const row = (what: string, sum: string) => `<tr><th scope="row">${what}</th><td>${sum}</td></tr>`;
  return `<div class="bill"><table><caption>One good ride of ${metres} metres</caption><tbody>
        ${row('Fare', n(f.baseFare))}${row('Tip, happy passenger and in time', `+${n(f.tipBonus)}`)}${row('Clean drive', `+${n(f.cleanBonus ?? 0)}`)}${row('Platform share', `−${n(all - f.driverShare)}`)}
      </tbody><tfoot>${row('You keep', n(f.driverShare))}</tfoot></table></div>
      <div><table><caption>What can take it away again</caption><tbody>
        ${row('Fuel, for each ride', 'about 3')}${row('Repairs after a knock', 'from 15')}${row('A fine for a red light or speeding', '15')}${row('A stop by the police', '80')}${row('Hitting a person', '150 to 350')}
      </tbody></table>
      <p class="less">All sums are credits, the play money of the game. <a href="/earn-more.html">How fares and tips are worked out</a></p></div>`;
}

const CSS = `
    .home-page { background: #fff; color: #16181d; --ink: #16181d; --soft: #555a63; --line: #d9dbdf; --taxi: #ffc41a; --road: #1c1f25; overflow-x: clip; }
    .band { padding: clamp(44px, 6.5vw, 88px) max(20px, env(safe-area-inset-right), calc((100vw - 1360px) / 2)) clamp(44px, 6.5vw, 88px) max(20px, env(safe-area-inset-left), calc((100vw - 1360px) / 2)); }
    main.home { max-width: none; padding: 0; }
    main.home > * { max-width: none; }
    .home * { min-width: 0; }
    .home h2 { font: italic 800 clamp(38px, 5.4vw, 68px)/0.96 'Sawari Display', 'Arial Narrow', system-ui, sans-serif; margin: 0 0 clamp(18px, 2.4vw, 30px); max-width: 18ch; text-wrap: balance; }
    .home h3 { font: 700 24px/1.15 'Sawari Display', 'Arial Narrow', system-ui, sans-serif; margin: 12px 0 4px; }
    .home p { max-width: 62ch; }
    .home a { color: inherit; text-underline-offset: 3px; }
    .home a:focus-visible, .home summary:focus-visible, .bar a:focus-visible, .hero :focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
    .play { display: inline-block; background: var(--taxi); color: #16181d !important; font: 700 clamp(24px, 2vw, 28px)/1 'Sawari Display', system-ui, sans-serif; text-decoration: none; text-align: center; padding: 18px 38px; border-radius: 6px; }
    .play:hover { background: #ffd45c; }
    .bar { position: fixed; z-index: 6; inset: 0 0 auto; display: flex; align-items: center; gap: 26px; padding: 10px max(20px, env(safe-area-inset-right), calc((100vw - 1360px) / 2)) 10px max(20px, env(safe-area-inset-left), calc((100vw - 1360px) / 2)); transition: background-color 0.2s; }
    .bar.on { background: var(--road); }
    .bar a { color: #fff; text-decoration: none; }
    .bar .brand { font: italic 800 30px/1 'Sawari Display', 'Arial Narrow', system-ui, sans-serif; margin-inline-end: auto; padding-block: 8px; visibility: hidden; }
    .bar nav { display: flex; gap: 24px; }
    .bar nav a { padding-block: 11px; font-weight: 500; text-shadow: 0 1px 6px rgb(0 0 0 / 0.5); }
    .bar nav a:hover { text-decoration: underline; text-underline-offset: 5px; }
    .bar .play { font-size: 20px; padding: 12px 20px; visibility: hidden; }
    .bar.on .play, .bar.on .brand { visibility: visible; }
    .hero { position: relative; display: flex; align-items: flex-end; height: 100svh; min-height: 300px; max-height: 1100px; overflow: hidden; isolation: isolate; background: var(--road); color: #fff; }
    .hero .shown, .hero .shown > *, .hero .shown img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: 0; background: none; }
    .hero .shown img, .hero video { object-position: 50% 70%; }
    /* A line less than the picture under it, so that browsers take that one for the page's first big picture */
    .hero .shown video { opacity: 0; transition: opacity 0.5s; top: 2px; height: calc(100% - 2px); }
    .hero .shown video.on { opacity: 1; }
    .hero .shown::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to bottom, rgb(14 16 20 / 0.62), transparent 24%), linear-gradient(78deg, rgb(14 16 20 / 0.86), rgb(14 16 20 / 0.5) 34%, transparent 56%); }
    .hero-in { position: relative; z-index: 1; width: 100%; padding-block: 76px clamp(22px, 7vh, 76px); }
    .hero h1 { font: italic 800 clamp(84px, 13vw, 190px)/0.8 'Sawari Display', 'Arial Narrow', system-ui, sans-serif; margin: 0 0 20px; }
    .hero h1 span { display: block; font-size: 0.36em; line-height: 1; margin-top: 0.22em; }
    .hero p { font-size: clamp(18px, 1.6vw, 22px); line-height: 1.4; max-width: 33ch; margin: 0 0 22px; }
    .hero .small { font-size: 16px; margin: 14px 0 0; max-width: none; }
    .hero button { position: absolute; z-index: 2; right: max(16px, env(safe-area-inset-right)); bottom: 16px; width: 44px; height: 44px; background: rgb(14 16 20 / 0.6); border: 0; border-radius: 50%; padding: 0; cursor: pointer; font-size: 0; color: #fff; }
    .hero button::before { content: ''; display: block; width: 12px; height: 14px; margin: auto; border-inline: 4px solid #fff; }
    .hero button.off::before { width: 0; height: 0; border: solid transparent; border-width: 8px 0 8px 13px; border-inline-start-color: #fff; translate: 2px; }
    /* The stripe along a taxi */
    .check { height: 28px; background: repeating-conic-gradient(#16181d 0 25%, #ffc41a 0 50%) 50% 0 / 28px 28px; }
    .story { background: var(--taxi); display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: clamp(28px, 5vw, 72px); align-items: center; }
    .story p { font-size: clamp(17px, 1.35vw, 19px); line-height: 1.55; margin-bottom: 14px; }
    .story p:first-of-type { font-size: clamp(21px, 2vw, 27px); line-height: 1.3; font-weight: 600; }
    .story p:last-child { margin: 0; }
    .story img { border-radius: 0; margin-inline-end: calc(-1 * max(20px, (100vw - 1360px) / 2)); width: calc(100% + max(20px, (100vw - 1360px) / 2)); aspect-ratio: 4 / 3; object-fit: cover; object-position: 62% 50%; }
    .row { list-style: none; padding: 0; margin: 0; display: grid; gap: 34px 24px; }
    .row li { margin: 0; }
    .row p { margin: 0; color: var(--soft); line-height: 1.5; }
    .steps { grid-template-columns: repeat(3, minmax(0, 1fr)); counter-reset: step; }
    .steps h3::before { counter-increment: step; content: counter(step) '. '; }
    .steps img { border-radius: 6px; aspect-ratio: 16 / 9; object-fit: cover; }
    .money { background: var(--road); color: #fff; --soft: #c3c6cc; --line: rgb(255 255 255 / 0.18); display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 34px clamp(32px, 7vw, 110px); align-items: center; }
    .money h2 { grid-column: 1 / -1; margin: 0; max-width: none; }
    .bill { background: #fff; color: #16181d; --line: #d9dbdf; padding: 26px 26px 40px; rotate: -1.6deg; max-width: 460px; width: 100%; justify-self: center; -webkit-mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 18px 100%; mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 18px 100%; }
    .money table { font-size: 18px; }
    .money caption { text-align: start; font: 700 25px/1.15 'Sawari Display', system-ui, sans-serif; padding-bottom: 8px; }
    .money th { font-weight: 400; }
    .money td { text-align: end; padding-inline-end: 0; white-space: nowrap; }
    .money tfoot th, .money tfoot td { font: 700 40px/1 'Sawari Display', system-ui, sans-serif; border: 0; padding-top: 18px; }
    .money .less { font-size: 16px; color: var(--soft); margin: 18px 0 0; }
    .towns-head { padding-bottom: 0; }
    .towns { gap: 0; grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .towns a { position: relative; display: block; color: #fff; text-decoration: none; overflow: hidden; }
    .towns img { border-radius: 0; aspect-ratio: 3 / 4; object-fit: cover; object-position: 50% 60%; transition: scale 0.4s; }
    .towns a:hover img { scale: 1.04; }
    .towns div { position: absolute; inset: 0 0 auto; padding: 22px clamp(14px, 1.8vw, 28px) 80px; background: linear-gradient(to bottom, rgb(14 16 20 / 0.86) 36%, transparent); }
    .towns h3 { font: italic 800 clamp(30px, 3vw, 44px)/1 'Sawari Display', 'Arial Narrow', system-ui, sans-serif; margin: 0 0 6px; }
    .towns p { color: #fff; font-size: 16px; }
    .garage { background: #e8eaed; }
    .cars { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 30px 20px; margin-block: 28px; }
    .cars li { font-weight: 600; line-height: 1.3; }
    .cars img { width: 264px; max-width: 100%; background: none; margin-bottom: 6px; }
    .cars span { display: block; font-weight: 400; font-size: 15px; color: var(--soft); }
    .asked > div { column-count: 2; column-gap: 56px; }
    .home details { border-bottom: 1px solid var(--line); break-inside: avoid; }
    .home summary { font-weight: 600; font-size: 18px; line-height: 1.35; padding: 15px 0; cursor: pointer; }
    .home details p { margin: 0 0 18px; color: var(--soft); }
    .asked > p { margin: 24px 0 0; }
    .maker { background: var(--taxi); display: grid; grid-template-columns: minmax(0, 340px) minmax(0, 1fr); gap: 28px clamp(28px, 6vw, 84px); align-items: center; }
    .maker img { border-radius: 6px; aspect-ratio: 1; object-fit: cover; }
    .maker h3 { font-size: clamp(24px, 2.2vw, 30px); margin: 0 0 10px; }
    .maker p { font-size: 18px; margin-bottom: 12px; }
    .maker .links-out { display: flex; flex-wrap: wrap; gap: 10px; margin: 20px 0 0; }
    .maker .links-out a { background: #16181d; color: #fff; text-decoration: none; font-weight: 600; padding: 11px 20px; border-radius: 6px; }
    .maker .links-out a:hover { background: #343841; }
    .last { position: relative; isolation: isolate; color: #fff; display: grid; align-content: space-between; min-height: clamp(380px, 46vw, 680px); }
    .last img { position: absolute; inset: 0; z-index: -1; height: 100%; object-fit: cover; object-position: 50% 62%; border-radius: 0; }
    .last::before { content: ''; position: absolute; inset: 0; z-index: -1; background: linear-gradient(to bottom, rgb(14 16 20 / 0.86), rgb(14 16 20 / 0.1) 50%, rgb(14 16 20 / 0.6)); }
    .last h2 { max-width: none; }
    .last p { margin: 0; }
    .home-page .foot { max-width: none; margin: 0; border: 0; background: var(--road); color: #c3c6cc; --soft: #c3c6cc; --ink: #fff; padding-block: 44px 40px; }
    .home-page .foot nav { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .home-page .foot nav div:nth-child(n + 2) { columns: 2; column-gap: 20px; }
    .home-page .foot nav strong { display: block; column-span: all; padding-bottom: 4px; }
    .home-page .foot nav a { padding-block: 7px; break-inside: avoid; text-decoration: none; }
    .home-page .foot nav a:hover { text-decoration: underline; }
    .home-page .foot p a { color: #fff; }
    .play-bar { display: none; }
    @media (max-width: 1000px) {
      .steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .towns { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .towns img { aspect-ratio: 4 / 3; }
      .cars { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @media (max-width: 1000px) and (max-aspect-ratio: 1/1) {
      .hero { height: 100svh; max-height: 1100px; }
      /* The picture fades out above and below. Browsers pass over a picture that fills the window, taking it for a
         background, and would then count the film, seconds later, as the first big picture of the page */
      .hero .shown { top: 12%; height: 80%; }
      .hero .shown::after { background: linear-gradient(to bottom, var(--road), rgb(28 31 37 / 0.62) 14%, rgb(14 16 20 / 0.25) 42%, transparent 56%, rgb(28 31 37 / 0.75) 90%, var(--road)); }
      .hero-in { height: 100%; display: flex; flex-direction: column; padding-block: 78px 24px; }
      .hero h1 { font-size: clamp(88px, 29vw, 132px); margin-bottom: 14px; }
      .hero h1 span { font-size: 0.37em; }
      .hero p { margin-bottom: auto; font-size: clamp(18px, 3vw, 24px); }
      .hero .play { width: 100%; max-width: 440px; margin-inline: auto; }
      .hero .small { margin: 12px auto 0; text-align: center; text-wrap: balance; font-size: 15px; }
      .hero button { bottom: auto; top: 10px; }
    }
    @media (max-width: 700px) {
      .bar nav { display: none; }
      .bar .play { display: none; }
      .story, .money, .maker { grid-template-columns: minmax(0, 1fr); }
      .story img { order: -1; margin: calc(-1 * clamp(44px, 6.5vw, 88px)) -20px 0; width: calc(100% + 40px); max-width: none; aspect-ratio: 16 / 10; }
      /* A row to push with the finger instead of a long column */
      .steps, .cars { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; gap: 14px; margin-inline: -20px; padding-inline: 20px; scroll-padding-inline: 20px; scrollbar-width: none; }
      .steps::-webkit-scrollbar, .cars::-webkit-scrollbar { display: none; }
      .steps li { flex: 0 0 82%; scroll-snap-align: start; }
      .cars li { flex: 0 0 56%; scroll-snap-align: start; }
      .towns img { aspect-ratio: 3 / 4; }
      .towns p { font-size: 14px; line-height: 1.35; }
      .towns div { padding: 14px 12px 60px; }
      .asked > div { column-count: 1; }
      .maker img { max-width: 200px; }
      .home-page .foot { padding-bottom: 110px; }
      .home-page .foot nav { grid-template-columns: minmax(0, 1fr); gap: 26px; }
      .home-page .foot nav div { columns: 2; column-gap: 20px; }
      .play-bar { display: block; position: fixed; z-index: 5; inset: auto 0 0; padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); background: var(--road); transform: translateY(110%); visibility: hidden; transition: transform 0.2s, visibility 0.2s; }
      .play-bar.on { transform: none; visibility: visible; }
      .play-bar .play { display: block; padding-block: 16px; }
    }
    /* A phone held sideways: everything of the first screen beside the taxi, none of it below the edge */
    @media (min-width: 701px) and (max-height: 520px) {
      .hero-in { padding-block: 56px 18px; }
      .hero h1 { font-size: min(27vh, 120px); margin-bottom: 10px; }
      .hero p { font-size: 16px; margin-bottom: 12px; max-width: 25ch; }
      .hero .small { display: none; }
      .hero .play { padding: 15px 34px; }
      .home h2 { font-size: 40px; }
    }
    @media (prefers-reduced-motion: reduce) { .play-bar, .bar, .hero video, .towns img { transition: none; } .towns a:hover img { scale: none; } }`;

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
  ${tagHead('', base)}
</head>
<body class="home-page">
  ${TAG_BODY}
  <a class="skip" href="#text">To the text</a>
  <header class="bar">
    <a class="brand" href="/">SAWARI</a>
    <nav aria-label="Main pages"><a href="/cities.html">Cities</a><a href="/vehicles.html">Vehicles</a><a href="/how-to-play.html">How to play</a><a href="/faq.html">FAQ</a><a href="/about.html">About</a></nav>
    <a class="play" data-play href="/play">Play now</a>
  </header>
  <section class="hero" aria-label="Sawari">
    <div class="shown"><picture>
      <source media="(max-width: 700px)" srcset="/assets/site/home-poster-phone.webp" width="576" height="720" />
      <img src="/assets/site/home-poster.webp" width="1280" height="720" alt="A yellow taxi drives down a New York avenue between shops, trees and towers" fetchpriority="high" />
    </picture>
    <video muted loop playsinline preload="none" aria-hidden="true" tabindex="-1"></video></div>
    <div class="hero-in band">
      <h1>Sawari <span>3D Taxi Simulator</span></h1>
      <p>Drive a taxi through New York, London, Tokyo and Cairo, pick up passengers, and see what is left at the end of the day.</p>
      <a class="play" data-play href="/play">Play now</a>
      <p class="small">Free, in the browser, on phone and computer. No account.</p>
    </div>
    <button type="button" hidden>Pause the film</button>
  </section>
  <div class="check" aria-hidden="true"></div>
  <main id="text" class="home">
    <section class="story band"><div>
      <h2>Why I made this game</h2>
      <p>I wanted people to feel what a driver’s day is really like.</p>
      <p>A ride request comes in. You accept it, find the passenger, pick them up, drive through real traffic and drop them off. Then you see what you earned, and what the day cost you.</p>
      <p>Things go wrong too. Break a traffic rule and you pay a fine. Hit someone and the ambulance comes, then the police.</p>
      <p>Most of us sit in the back seat and never think about any of this. I had this game built so that you can sit in the front seat for once, and see how a driver earns, what they spend, and what is left at the end.</p></div>
      ${picture('seat', 'The view from the driver’s seat: hands on the wheel, the meter, the map, and an avenue in New York', '(max-width: 700px) 100vw, 60vw')}
    </section>
    <section class="band">
      <h2>One ride, step by step</h2>
      <ol class="row steps">${STEPS.map(([name, title, text, alt]) => `<li>${picture(name, alt, THIRD)}<h3>${title}</h3><p>${text}</p></li>`).join('')}</ol>
    </section>
    <section class="money band">
      <h2>What a driver earns, spends and keeps</h2>
      ${money()}
    </section>
    <section>
      <div class="band towns-head"><h2>Four cities on real street maps</h2></div>
      <ul class="row towns">${GLOBAL_CITIES.map((c) => { const [name, text, alt] = CITIES[c.id]; return `<li><a href="/${PAGES.find((p) => p.city === c.id)!.file}">${picture(name, alt, TOWN)}<div><h3>${c.name}</h3><p>${text}</p></div></a></li>`; }).join('')}</ul>
    </section>
    <section class="garage band">
      <h2>Nine vehicles</h2>
      <p>You start with the yellow hatchback. The others cost credits, some also need a level.</p>
      <ul class="row cars">${by.map((v) => `<li><img src="/assets/ui/cars/${v.id}.webp" width="264" height="168" loading="lazy" decoding="async" alt="${esc(v.name)}, seen from the front and the side" />${esc(v.name)}<span>${v.price ? `${n(v.price)} credits` : 'yours from the start'}, ${v.topSpeedKmh} km/h</span></li>`).join('')}</ul>
      <p><a href="/vehicles.html">All nine compared</a></p>
    </section>
    <section class="asked band">
      <h2>Common questions</h2>
      <div>${ASKED.map((q) => { const found = FAQ.find(([x]) => x === q); if (!found) throw new Error(`no question "${q}"`); return `<details><summary>${esc(q)}</summary><p>${found[1]}</p></details>`; }).join('\n      ')}</div>
      <p><a href="/faq.html">All questions</a></p>
    </section>
    <section class="maker band">
        <img src="/assets/site/muhammad-wasi-imran-khatri.webp" width="400" height="400" loading="lazy" decoding="async" alt="${AUTHOR}" />
        <div>
          <h2>Who made it</h2>
          <h3>${AUTHOR}, web and app developer.</h3>
          <p>Hi, I’m Wasi. I build web apps with React, Next.js, Node.js, Express and Firebase. My other projects include MockStorage and a blog app built on the MERN stack.</p>
          <p>Sawari is my own idea: a taxi game that shows a driver’s day from the front seat. I decide how it should look and feel, and I test it on real phones. It is built with Three.js, with the help of AI coding tools.</p>
          <p>Found a bug or have an idea? <a href="/contact.html">Write to me</a>, I read every message.</p>
          <p class="links-out">${AUTHOR_LINKS.map(([label, href]) => `<a href="${href}" rel="me noopener">${label}</a>`).join('')}</p>
        </div>
    </section>
    <section class="last band">
      ${picture('rain', 'A yellow taxi on a wet street in Tokyo at night, the shops are lit', '100vw')}
      <h2>Take your first passenger</h2>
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
