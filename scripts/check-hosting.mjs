/**
 * Asks a running host for every address the site promises: pages of the sitemap, the game, all redirects of vercel.json
 * in both spellings, files that search engines and advertisers want, and an address that is not there.
 *   npx wrangler dev --port 8787      (after a build)
 *   node scripts/check-hosting.mjs http://localhost:8787
 */
import { readFileSync, readdirSync } from 'node:fs';

const base = (process.argv[2] ?? 'http://localhost:8787').replace(/\/$/, '');
let faults = 0;
const get = (path) => fetch(base + path, { redirect: 'manual' });
const say = (good, what) => {
  if (!good) faults++;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`);
};
const page = async (path, type, more = '') => {
  const r = await get(path);
  const body = await r.text();
  const cache = r.headers.get('cache-control') ?? '';
  say(r.status === 200 && (r.headers.get('content-type') ?? '').includes(type) && cache.includes(more) && body.length > 0, `${path} ${r.status} ${r.headers.get('content-type')} | ${cache}`);
  return { r, body };
};

const sitemap = (await page('/sitemap.xml', 'xml')).body;
for (const [, url] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) await page(new URL(url).pathname, 'text/html');
const game = await page('/play', 'text/html');
await page('/play?city=cairo', 'text/html');
say(game.body.includes('type="module"') && !(await page('/', 'text/html')).body.includes('gameEngine'), '/play is the game, / is the page about it');

const { redirects } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
for (const { source, destination } of redirects) {
  const names = /\(([^)]*)\)/.exec(source)?.[1].split('|') ?? [''];
  for (const name of names) {
    const [from, to] = [source.replace(/:page\([^)]*\)/, name), destination.replace(':page', name)];
    const r = await get(from);
    const where = r.headers.get('location') ?? '';
    say(r.status === 308 && new URL(where, base).pathname === to, `${from} ${r.status} ${where}`);
  }
}

await page('/sw.js', 'javascript', 'max-age=0');
await page('/ads.txt', 'text/plain', 'max-age=0');
await page('/robots.txt', 'text/plain');
await page('/llms.txt', 'text/plain', 'max-age=3600');
await page('/manifest.webmanifest', 'manifest+json', 'max-age=0');
for (const key of readdirSync(new URL('../public/', import.meta.url)).filter((f) => /^[0-9a-f]{32}\.txt$/.test(f))) await page(`/${key}`, 'text/plain');
const script = /src="(\/assets\/[^"]+\.js)"/.exec(game.body)?.[1];
await page(script, 'javascript', 'immutable');
await page('/assets/models/sedan_hd.glb', '', 'max-age=0');
const secure = await get('/faq.html');
say(secure.headers.get('x-content-type-options') === 'nosniff' && secure.headers.get('referrer-policy') === 'strict-origin-when-cross-origin', 'headers for every page');
for (const path of ['/not-there', '/not-there.html', '/assets/not-there.js']) {
  const r = await get(path);
  const body = await r.text();
  say(r.status === 404 && body.includes('noindex') && !(r.headers.get('cache-control') ?? '').includes('immutable'), `${path} ${r.status} | ${r.headers.get('cache-control')}`);
}
console.log(faults ? `${faults} faults` : 'every address answers as it should');
process.exit(faults ? 1 : 0);
