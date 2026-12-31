// Plays with the server gone, after a broken download, and across a new version. node tools/check-offline.mjs   (after npm run build)
import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launch, open, play } from './browser.mjs';

const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'surjani-'));
fs.cpSync(new URL('../dist', import.meta.url).pathname, dist, { recursive: true });
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', wasm: 'application/wasm', webmanifest: 'application/manifest+json' };
let asked = [], keeper = [], broken = '';
const server = http.createServer((q, r) => {
  let p = new URL(q.url, 'http://x').pathname;
  asked.push(p);
  if (/no-cache|max-age=0/.test(q.headers['cache-control'] ?? '')) keeper.push(p);
  if (p === broken && /no-cache|max-age=0/.test(q.headers['cache-control'] ?? '')) { // only the keeper asks like this; the game itself gets the file
     r.destroy(); return; }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(dist, p);
  if (!f.startsWith(dist) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': MIME[p.split('.').pop()] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(fs.readFileSync(f));
});
const listen = () => new Promise((ok) => server.listen(3107, ok));
const stop = () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); });
const url = 'http://localhost:3107/', browser = await launch();
const kept = (page) => page.evaluate(async () => { const c = await caches.open('surjani-files'); return (await c.keys()).length; });
const active = (page) => page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration('/play/'))?.active?.state === 'activated', null, { timeout: 60000, polling: 300 });
const start = async (context) => {
  const page = await context.newPage(), errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${url}play/`);
  await page.waitForSelector('.title, .fail', { timeout: 60000 });
  assert.ok(!(await page.$('.fail')), 'the game shows its error page: ' + errors.join('\n'));
  return { page, errors };
};
await listen();
try {
  // ---- first visit, then no network at all
  const { page, context } = await open(browser, url, { level: 'low', width: 640, height: 360 });
  await active(page);
  const files = await kept(page), sizes = fs.statSync(path.join(dist, 'packs/people.bin')).size;
  assert.ok(sizes > 1e5);
  await page.close();
  await stop();
  const off = await start(context);
  await play(off.page);
  const moved = await off.page.evaluate(async () => {
    const g = globalThis.surjani, a = { ...g.walker.now };
    for (let i = 0; i < 120; i++) g.life.step(1 / 60, { x: 0, y: 1, run: true, jump: false, use: false, brake: false, yaw: g.follow.yaw });
    g.town.update(g.walker.now.x + 60, g.walker.now.z, 'low'); await g.town.settle(); // the worker lives without a network too
    return Math.hypot(g.walker.now.x - a.x, g.walker.now.z - a.z);
  });
  assert.ok(moved > 3, `walked ${moved}`);
  assert.deepEqual(off.errors, []);
  console.log(`offline: ${files} files kept, started and ran ${moved.toFixed(1)} m with the server gone`);

  // ---- a new version while one plays: the old one stays whole; the next start has the new one, and only it
  await listen();
  const sw = path.join(dist, 'play/sw.js'), text = fs.readFileSync(sw, 'utf8');
  const kit = path.join(dist, 'packs/kit.json'), was = text.match(/"\/packs\/kit\.json":"(\w+)"/)[1];
  fs.writeFileSync(kit, fs.readFileSync(kit, 'utf8') + ' ');
  fs.writeFileSync(sw, text.replace(was, 'ffffffffffff'));
  await off.page.evaluate(() => localStorage.setItem('surjani-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('surjani-settings')), sound: 0.3 })));
  asked = [];
  await off.page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/play/'); await r.update(); });
  await off.page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration('/play/')).waiting, null, { timeout: 30000, polling: 200 });
  const fetched = [...new Set(asked)].filter((p) => p !== '/play/sw.js');
  assert.deepEqual(fetched, ['/packs/kit.json'], 'only what changed is fetched');
  const before = await off.page.evaluate(async () => (await (await fetch('/packs/kit.json')).text()).endsWith(' '));
  assert.equal(before, false, 'the running game must keep its old files');
  await off.page.close();
  await new Promise((r) => setTimeout(r, 1500));
  const next = await start(context);
  await next.page.waitForTimeout(500);
  assert.equal(await next.page.evaluate(async () => (await (await fetch('/packs/kit.json')).text()).endsWith(' ')), true, 'the next start must have the new file');
  assert.equal(await kept(next.page), files, 'the old file is gone');
  assert.equal(await next.page.evaluate(() => JSON.parse(localStorage.getItem('surjani-settings')).sound), 0.3);
  await context.close();
  console.log('new version: one file fetched, the running game untouched, the next start new, settings kept');

  // ---- a download that breaks: the game still starts, and next time only the rest is fetched
  const second = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await second.addInitScript(() => localStorage.setItem('surjani-settings', '{"level":"low"}'));
  broken = '/packs/people.bin';
  const one = await start(second);
  await one.page.waitForFunction(async () => { return !(await navigator.serviceWorker.getRegistration('/play/')) && (await (await caches.open('surjani-files')).keys()).length > 0; }, null, { timeout: 60000, polling: 300 });
  const part = await kept(one.page);
  broken = ''; await one.page.close(); keeper = [];
  const two = await start(second);
  await active(two.page);
  assert.equal(await kept(two.page), files);
  console.log(`broken download: ${part} of ${files} kept, then only ${keeper.filter((p) => p !== '/play/sw.js').join(', ')} fetched`);
  assert.ok(part < files && part > files / 2 && keeper.filter((p) => p !== '/play/sw.js').length === files - part);
  await second.close();
  console.log('offline right');
} finally { await browser.close(); server.closeAllConnections(); server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
