#!/usr/bin/env node
/**
 * Somebody with an earlier version stored looks in for a moment after a release, goes away and
 * comes back. The first look can end while the new worker is being fetched, set up or just in
 * charge; whatever the moment, no visit may stand on the loading picture.
 *
 * Usage: node scripts/check-return.mjs <folder of the new build> <folder of an old build> [more old builds]
 * SECONDS=0.5,1,3 how long the first look lasts, TIMES=10 how often each, JOBS=3 how many at once.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [newDir, ...oldDirs] = process.argv.slice(2).map((v) => path.resolve(v));
const looks = (process.env.SECONDS ?? '0.5,1,3,6,10,15').split(',').map(Number);
const times = Number(process.env.TIMES ?? 10);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const newCode = /<script type="module"[^>]* src="([^"]+)"/.exec(fs.readFileSync(path.join(newDir, 'play.html'), 'utf8'))[1];
const known = new Map();
const load = (file) => {
  if (!known.has(file)) {
    const body = fs.readFileSync(file);
    known.set(file, { body, etag: `"${createHash('md5').update(body).digest('hex')}"` });
  }
  return known.get(file);
};
// A cookie says which build this visitor gets, so that all of them can share one address
const server = http.createServer((req, res) => {
  const dir = [newDir, ...oldDirs][Number(/build=(\d+)/.exec(req.headers.cookie ?? '')?.[1] ?? 0)];
  const name = decodeURIComponent(req.url.split('?')[0]);
  let file = path.join(dir, name === '/' ? 'index.html' : name === '/play' ? 'play.html' : name);
  let status = 200;
  if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    status = 404;
    file = path.join(dir, '404.html');
    if (!fs.existsSync(file)) return res.writeHead(404).end();
  }
  const { body, etag } = load(file);
  const head = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', etag, 'cache-control': /^\/assets\/[^/]+$/.test(name) ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' };
  if (status === 200 && req.headers['if-none-match'] === etag) return res.writeHead(304, head).end();
  res.writeHead(status, head).end(body);
}).listen(0);
await new Promise((done) => server.on('listening', done));
const url = `http://localhost:${server.address().port}`;

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sawari-return-'));
const open = async (profile, build) => {
  const context = await chromium.launchPersistentContext(profile, { viewport: { width: 480, height: 240 }, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  await context.addCookies([{ name: 'build', value: String(build), url }]);
  return context;
};
const until = async (page, question, ms, arg) => {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(400)) if (await page.evaluate(question, arg).catch(() => false)) return true;
  return false;
};
/** A profile in which the old version has been stored completely. */
async function prepare(k) {
  const profile = path.join(temp, `old${k}`);
  const context = await open(profile, k);
  const page = await context.newPage();
  // Since the home page stands at / the game has an address of its own
  await page.goto(url + (fs.existsSync(path.join(oldDirs[k - 1], 'play.html')) ? '/play' : ''));
  await page.waitForSelector('[data-start=true]', { timeout: 100000 });
  const ready = await until(page, async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated', 100000);
  if (!ready) throw new Error(`${oldDirs[k - 1]} never settled`);
  await until(page, async () => { let n = 0; for (const c of await caches.keys()) n += (await (await caches.open(c)).keys()).length; const same = window.__n === n; window.__n = n; return n > 60 && same; }, 60000);
  await context.close();
  return profile;
}

let bad = 0;
const menu = () => Boolean(document.querySelector('[data-start=true]')) && (document.getElementById('loader')?.hidden ?? true) && !/loading/i.test(document.body.dataset.state ?? '');
async function visit(k, profile, look, n) {
  const own = path.join(temp, `v${k}-${look}-${n}`);
  fs.cpSync(profile, own, { recursive: true });
  const name = `${path.basename(oldDirs[k - 1])} ${look} s #${n}`;
  const words = [];
  let ok = true;
  const context = await open(own, 0);
  try {
    const first = await context.newPage();
    await first.goto(`${url}/play`, { waitUntil: 'commit' });
    await first.waitForTimeout(look * 1000);
    await first.close();
    for (const which of ['second', 'third']) {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)));
      page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED/.test(m.text()) && errors.push(m.text().slice(0, 140)));
      const began = Date.now();
      await page.goto(`${url}/play`, { waitUntil: 'commit' });
      const there = await until(page, menu, 60000);
      const isNew = await page.evaluate((code) => Boolean(document.querySelector(`script[src="${code}"]`)), newCode).catch(() => false);
      words.push(`${which} ${there ? `${((Date.now() - began) / 1000).toFixed(1)} s` : 'STANDS'} ${isNew ? 'new' : 'old'}${there ? '' : ` ${errors.slice(0, 2).join(' | ')}`}`);
      if (!there || (which === 'third' && !isNew)) ok = false;
      // Long enough for the new worker to come, as a real visit is
      if (which === 'second' && !isNew) await until(page, async () => (await caches.keys()).includes('sawari-worker-notes'), 30000);
      await page.close();
    }
  } catch (err) {
    ok = false;
    words.push(err.message.split('\n')[0]);
  }
  await context.close();
  fs.rmSync(own, { recursive: true, force: true });
  if (!ok) bad++;
  if (!ok || process.env.VERBOSE) console.log(ok ? 'ok  ' : 'FAIL', name, words.join('; '));
  return ok;
}

const profiles = await Promise.all(oldDirs.map((_, i) => prepare(i + 1)));
const jobs = oldDirs.flatMap((_, i) => looks.flatMap((look) => Array.from({ length: times }, (_, n) => [i + 1, profiles[i], look, n + 1])));
const all = jobs.length;
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await visit(...job);
}));
server.close();
fs.rmSync(temp, { recursive: true, force: true });
console.log(bad ? `${bad} of ${all} FAILED` : `All ${all} came back without standing still.`);
process.exit(bad ? 1 : 0);
