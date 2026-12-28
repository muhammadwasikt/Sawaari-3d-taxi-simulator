#!/usr/bin/env node
/**
 * Damaged files in the browser's stores. Somebody has played an earlier build and has everything
 * stored; then one file of the start is cut in half, emptied, replaced by a page, given a wrong
 * type or scrambled in the same length. After the release of the new build the first visit must
 * drive, with Drive pressed once and the money still there. The same for the new build itself, and
 * for a network that hands out half a file once.
 *
 * Usage: node scripts/check-damaged.mjs <folder of the new build> [old build] [...]   env ONLY=part of a name
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [newDir, ...oldDirs] = process.argv.slice(2).map((v) => path.resolve(v));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const FILES = { menu: /^\/assets\/index-[^/]*\.js$/, style: /^\/assets\/index-[^/]*\.css$/, code: /^\/assets\/gameEngine-[^/]*\.js$/, physics: /^\/assets\/physics-/, car: /models\/hatchback\.glb$/, person: /people\/man_a\.glb$/, city: /cities\/new_?york[^/]*\.json$|cities\/metro[^/]*\.json$/, kit: /kits\/new_york\.glb$/, photo: /surfaces\/asphalt\.webp$/ };
const HOW = ['half', 'empty', 'page', 'type', 'scrambled'];
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sawari-damaged-'));
let bad = 0;

async function site(dir, port = 0) {
  const s = { dir, cut: null };
  const server = http.createServer((q, r) => {
    const name = decodeURIComponent(q.url.split('?')[0]);
    if (name === '/empty-page') return r.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end('<title>x</title>');
    const file = path.join(s.dir, name === '/' ? 'index.html' : name === '/play' ? 'play.html' : name);
    if (!fs.existsSync(file)) return r.writeHead(404).end();
    let body = fs.readFileSync(file);
    const etag = `"${createHash('md5').update(body).digest('hex')}"`;
    if (s.cut?.test(name)) {
      s.cut = null;
      body = body.subarray(0, body.length / 2);
    } else if (q.headers['if-none-match'] === etag) return r.writeHead(304).end();
    r.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', etag, 'cache-control': /^\/assets\/[^/]+$/.test(name) ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' }).end(body);
  }).listen(port);
  await new Promise((done) => server.on('listening', done));
  s.port = server.address().port;
  s.url = `http://localhost:${s.port}`;
  s.close = () => new Promise((done) => { server.closeAllConnections(); server.close(done); });
  return s;
}
const open = async (folder) => {
  const context = await chromium.launchPersistentContext(folder, { args: ARGS, viewport: { width: 640, height: 320 } });
  await context.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  return context;
};

/** Plays an earlier build until everything is stored. */
async function profile(dir) {
  const folder = path.join(temp, path.basename(dir));
  const s = await site(dir);
  const context = await open(folder);
  const page = await context.newPage();
  await page.goto(`${s.url}/${fs.existsSync(path.join(dir, 'play.html')) ? 'play' : ''}?city=metro_central`);
  await page.waitForSelector('[data-start=true]', { timeout: 100000 });
  await page.evaluate(() => new Promise((done, fail) => {
    const ask = indexedDB.open('sawari_offline_db');
    ask.onerror = () => fail(ask.error);
    ask.onsuccess = () => {
      const move = ask.result.transaction('saves', 'readwrite');
      move.objectStore('saves').put({ slot: 'primary', data: { wallet: 4321, xp: 900, level: 3, totalRidesCompleted: 12, selectedCityId: 'metro_central' } });
      move.oncomplete = () => { ask.result.close(); done(); };
    };
  }));
  for (let i = 0, before = -1; i < 60; i++) {
    await page.waitForTimeout(2500);
    const n = await page.evaluate(async () => { let n = 0; for (const name of await caches.keys()) n += (await (await caches.open(name)).keys()).length; return navigator.serviceWorker.controller || n > 60 ? n : 0; });
    if (n > 60 && n === before) break;
    before = n;
    if (i === 59) throw new Error(`${path.basename(dir)} stores nothing for playing offline`);
  }
  await context.close();
  await s.close();
  return { folder, port: s.port };
}

const damage = async ([source, how]) => {
  const re = new RegExp(source);
  let n = 0;
  for (const name of await caches.keys()) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      if (!re.test(new URL(request.url).pathname)) continue;
      const answer = await cache.match(request);
      const body = new Uint8Array(await answer.arrayBuffer());
      const headers = new Headers(answer.headers);
      let next = body;
      if (how === 'half') next = body.slice(0, body.length >> 1);
      if (how === 'empty') next = new Uint8Array(0);
      if (how === 'page') { next = new TextEncoder().encode('<!doctype html><title>Login</title><p>Welcome'); headers.set('content-type', 'text/html'); }
      if (how === 'type') headers.set('content-type', 'text/plain');
      if (how === 'scrambled') next = body.map((b, i) => (i > body.length / 3 && i < body.length / 2 ? (b * 7 + i) & 255 : b));
      headers.delete('content-length');
      headers.delete('content-encoding');
      await cache.put(request, new Response(next, { headers }));
      n++;
    }
  }
  return n;
};

async function drive(page, url, patience = 90000) {
  const start = Date.now();
  let pressed = false;
  let why = '';
  let again = 0;
  await page.goto(url, { waitUntil: 'commit' });
  while (Date.now() - start < patience) {
    const s = await page.evaluate(() => ({ isNew: Boolean(window.sawariRepair), state: document.body?.dataset.state, hidden: document.getElementById('loader')?.hidden, why: document.querySelector('.why')?.textContent, money: document.querySelector('.title-hud')?.textContent, styled: getComputedStyle(document.documentElement).getPropertyValue('--whole').trim() })).catch(() => null);
    if (s?.state === 'plain' && s.why) return { ok: false, why: s.why };
    // Before d71224b the page itself came from the store: its own failure is seen once more
    if (!again && s?.state === 'loading' && !s.isNew && Date.now() - start > 20000) {
      again++;
      await page.reload({ waitUntil: 'commit' });
      continue;
    }
    if (s?.state === 'plain' && !again && (await page.$('.notice .cta'))) {
      await page.waitForTimeout(3000);
      if (await page.$('.why')) continue;
      again++;
      await page.click('.notice .cta');
      continue;
    }
    if (s?.state === 'title' && !pressed) pressed = await page.click('[data-start=true]', { timeout: 1500 }).then(() => true, () => false);
    if (s?.state === 'playing' && s.hidden) return { ok: true, seconds: (Date.now() - start) / 1000, styled: s.styled === '1' || !s.isNew, old: !s.isNew, again };
    why = JSON.stringify(s);
    await page.waitForTimeout(150);
  }
  return { ok: false, why: `nothing happened: ${why}` };
}
const money = (page) => page.evaluate(() => new Promise((done) => { const ask = indexedDB.open('sawari_offline_db'); ask.onsuccess = () => { const get = ask.result.transaction('saves').objectStore('saves').get('primary'); get.onsuccess = () => done(get.result?.data?.wallet); }; }));

const jobs = [];
const profiles = new Map();
for (const dir of [...oldDirs, newDir]) for (const file of Object.keys(FILES)) for (const how of HOW) jobs.push({ name: `${path.basename(dir)}: ${file} ${how}`, dir, file, how });
for (const file of Object.keys(FILES)) jobs.push({ name: `the network gives half of it once: ${file}`, cut: file });
const queue = jobs.filter((j) => !process.env.ONLY || j.name.includes(process.env.ONLY));
for (const dir of new Set(queue.map((j) => j.dir).filter(Boolean))) profiles.set(dir, await profile(dir));

// One at a time for each earlier build: its address is part of what is stored
async function run(job, n) {
  const folder = path.join(temp, `run-${n}`);
  let s = null;
  let context = null;
  let [ok, words] = [false, ''];
  try {
    if (job.dir) {
      const p = profiles.get(job.dir);
      fs.cpSync(p.folder, folder, { recursive: true });
      s = await site(newDir, p.port);
      context = await open(folder);
      const page = await context.newPage();
      await page.goto(`${s.url}/empty-page`);
      const hurt = await page.evaluate(damage, [FILES[job.file].source, job.how]);
      const r = await drive(page, `${s.url}/play`);
      const wallet = r.ok ? await money(page) : 0;
      ok = r.ok && r.styled && wallet === 4321;
      words = r.ok ? `drives after ${r.seconds.toFixed(1)} s, money ${wallet}${r.again ? ', at the second try: the first page was the old one' : ''}${r.old ? ', still in the old version' : ''}${r.styled ? '' : ', STYLE CUT'}${hurt ? '' : ' (not stored there)'}` : r.why;
    } else {
      s = await site(newDir);
      s.cut = FILES[job.cut];
      context = await open(folder);
      const page = await context.newPage();
      const r = await drive(page, `${s.url}/play?city=metro_central`);
      ok = r.ok && r.styled;
      words = r.ok ? `drives after ${r.seconds.toFixed(1)} s${r.styled ? '' : ', STYLE CUT'}` : r.why;
    }
  } catch (err) {
    words = err.message.split('\n')[0];
  }
  await context?.close();
  await s?.close();
  fs.rmSync(folder, { recursive: true, force: true });
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', `${job.name}: ${words}`);
}
const lanes = new Map();
queue.forEach((job, n) => { const key = job.dir ?? 'network'; lanes.set(key, [...(lanes.get(key) ?? []), [job, n]]); });
const waiting = [...lanes.values()];
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 4) }, async () => {
  for (let lane = waiting.shift(); lane; lane = waiting.shift()) for (const [job, n] of lane) await run(job, n);
}));
fs.rmSync(temp, { recursive: true, force: true });
console.log(bad ? `${bad} FAILED` : 'No damaged file keeps anybody from driving.');
process.exit(bad ? 1 : 0);
