/**
 * Asks a running host for every address the site promises: pages of the sitemap, the game, all redirects of vercel.json
 * in both spellings, files that search engines and advertisers want, an address that is not there, and the films in parts
 * (without them Safari plays none).
 *   npx wrangler dev --port 8787      (after a build)
 *   node scripts/check-hosting.mjs http://localhost:8787
 */
import { readFileSync, readdirSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';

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

/** One request as it goes over the wire: fetch would hide what the host says of lengths. */
const raw = (path, headers = {}, method = 'GET') =>
  new Promise((resolve, reject) => {
    (base.startsWith('https') ? httpsGet : httpGet)(base + path, { headers, method, agent: false }, (r) => {
      const pieces = [];
      r.on('data', (d) => pieces.push(d)).on('end', () => resolve({ status: r.statusCode, h: r.headers, body: Buffer.concat(pieces) })).on('error', reject);
    }).on('error', reject);
  });
for (const path of ['/promo/sawari-promo.mp4', '/assets/site/home-film.mp4', '/assets/site/home-film-phone.mp4']) {
  const file = readFileSync(new URL(`../public${path}`, import.meta.url));
  const size = file.length;
  const whole = await raw(path);
  const etag = whole.h.etag ?? '';
  const kept = (h) => h['content-type'] === 'video/mp4' && h['accept-ranges'] === 'bytes' && h.etag === etag && !h['x-file-size'] && h['cache-control'] === 'public, max-age=0, must-revalidate' && h['x-content-type-options'] === 'nosniff';
  const ask = async (headers, status, [start, end] = [0, size - 1], method = 'GET') => {
    const { status: got, h, body } = await raw(path, headers, method);
    const want = status === 416 || status === 304 || method === 'HEAD' ? Buffer.alloc(0) : file.subarray(start, end + 1);
    const range = status === 206 ? `bytes ${start}-${end}/${size}` : status === 416 ? `bytes */${size}` : undefined;
    const length = status === 200 || status === 206 ? h['content-length'] === String(end - start + 1) : (h['content-length'] ?? '0') === '0';
    say(got === status && h['content-range'] === range && length && body.equals(want) && kept(h), `${method} ${path} ${JSON.stringify(headers)} ${got} | ${h['content-range'] ?? ''} | ${h['content-length']} | ${h['cache-control']}`);
  };
  await ask({}, 200);
  await ask({}, 200, undefined, 'HEAD');
  await ask({ Range: 'bytes=0-1' }, 206, [0, 1]);
  await ask({ Range: 'bytes=0-' }, 206);
  await ask({ Range: `bytes=0-${size * 2}` }, 206);
  await ask({ Range: 'bytes=1000001-1300000' }, 206, [1000001, 1300000]);
  await ask({ Range: 'bytes=1200000-' }, 206, [1200000, size - 1]);
  await ask({ Range: 'bytes=-70000' }, 206, [size - 70000, size - 1]);
  await ask({ Range: `bytes=${size - 1}-` }, 206, [size - 1, size - 1]);
  await ask({ Range: `bytes=${size}-` }, 416);
  await ask({ Range: 'bytes=-0' }, 416);
  for (const Range of ['bytes=0-1,5-9', 'bytes=9-5', 'bytes=-', 'pages=1-2', 'bytes=a-b']) await ask({ Range }, 200);
  await ask({ Range: 'bytes=5-9', 'If-Range': etag }, 206, [5, 9]);
  await ask({ Range: 'bytes=5-9', 'If-Range': '"older"' }, 200);
  await ask({ Range: 'bytes=5-9', 'If-Range': 'Thu, 31 Dec 2026 12:00:00 GMT' }, 200);
  for (const tag of [etag, `W/${etag}`, `"older", ${etag}`]) await ask({ 'If-None-Match': tag, Range: 'bytes=5-9' }, 304);
  await ask({ 'If-None-Match': '"older"' }, 200);
}
for (const path of ['/promo/not-there.mp4', '/assets/site/not-there.mp4']) {
  const { status, body } = await raw(path, { Range: 'bytes=0-1' });
  say(status === 404 && body.includes('noindex'), `${path} ${status}`);
}
console.log(faults ? `${faults} faults` : 'every address answers as it should');
process.exit(faults ? 1 : 0);
