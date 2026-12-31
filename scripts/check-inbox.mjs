#!/usr/bin/env node
/**
 * The owner's page for the feedback, with a store of its own in place of Firebase: without sign-in there is no message,
 * a wrong account is sent away, what strangers wrote is shown as text, and nothing is deleted without a question. And
 * the page is told to nobody: not in the sitemap, robots.txt, llms.txt, the other pages or the list of files for offline play.
 *
 * Usage: node scripts/check-inbox.mjs [folder of the build] [folder for pictures]
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , dist = 'dist', shots] = process.argv;
if (shots) fs.mkdirSync(shots, { recursive: true });
let bad = 0;
const is = (ok, what) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what); };
const read = (f) => fs.readFileSync(path.join(dist, f), 'utf8');

const page0 = read('inbox.html');
is(/name="robots" content="noindex, nofollow"/.test(page0), 'not for search engines');
is(!/googletagmanager|adsbygoogle|adsense|serviceWorker/i.test(page0), 'no Tag Manager, no advertisements');
is(!/[\w.]+@gmail\.com/.test(page0 + fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.startsWith('inbox-')).map((f) => read(`assets/${f}`)).join('')), "the owner's address is not in it");
const telling = fs.readdirSync(dist).filter((f) => /\.(html|txt|xml|webmanifest|js)$/.test(f) && f !== 'inbox.html').filter((f) => /inbox(\.html|-)/.test(read(f)));
is(telling.length === 0, `no other file names it ${telling}`);
is(!/inbox/.test(read('_redirects')), 'no redirect names it');
is(/\/inbox\.html\n(?:.*\n)*?.*X-Robots-Tag: noindex/.test(read('_headers')) && /\/inbox\.html\n(?:.*\n)*?.*Cache-Control: no-store/.test(read('_headers')), 'headers: noindex, no-store');

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((q, r) => {
  const f = path.join(dist, new URL(q.url, 'http://x').pathname);
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return void r.writeHead(404).end();
  r.writeHead(200, { 'Content-Type': mime[path.extname(f)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
});
await new Promise((go) => server.listen(0, go));
const url = `http://localhost:${server.address().port}/inbox.html`;
const browser = await chromium.launch();

/** The store of the test: `reads` counts how often somebody asked for messages. */
const stub = ({ access = true, count = 3, fails = '' }) => {
  const evil = '<img src=x onerror="window.__ran=1"><script>window.__ran=1</script> https://example.com/x';
  const all = Array.from({ length: count }, (_, i) => ({ id: `fb_${i}`, rating: 5 - (i % 3) * 2, category: ['general', 'bug', 'suggestion'][i % 3], message: i === 0 ? evil : i === 1 ? '=1+1, "quoted"' : `More cars please ${i}`, cityId: 'cairo_nile', vehicleId: 'city_tuk_tuk', at: Date.now() - i * 6e7 }));
  let tell, at = 0;
  const refuse = (code) => Promise.reject(Object.assign(new Error(code), { code }));
  window.__calls = { reads: 0, removed: [], out: 0 };
  window.__inboxBackend = {
    watch(f) { tell = f; f(null); }, returned: async () => {},
    async signIn() { if (fails) return refuse(fails); tell('somebody@example.com'); },
    async signOut() { window.__calls.out++; tell(null); },
    async page(size, more) { window.__calls.reads++; if (!access) return refuse('permission-denied'); at = more ? at + size : 0; return all.slice(at, at + size); },
    async remove(id) { window.__calls.removed.push(id); },
  };
};
async function open(options = {}, viewport = { width: 1100, height: 800 }) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (e) => is(false, `error in the page: ${e.message}`));
  await page.addInitScript(stub, options);
  await page.goto(url);
  await page.waitForSelector('h1');
  return page;
}
const signIn = (page) => page.click('text=Sign in with Google');

{
  const page = await open();
  is(await page.locator('.list li').count() === 0 && (await page.evaluate(() => window.__calls.reads)) === 0, 'not signed in: nothing is asked for and nothing shown');
  if (shots) await page.screenshot({ path: `${shots}/1-out.png` });
  await signIn(page);
  await page.waitForSelector('.list li');
  const seen = await page.evaluate(() => ({ n: document.querySelectorAll('.list li').length, first: document.querySelector('.message').textContent, inside: document.querySelector('.message').children.length, ran: window.__ran, links: document.querySelectorAll('.list a').length, sums: document.querySelector('.sums').textContent }));
  is(seen.n === 3 && seen.first.startsWith('<img src=x onerror') && seen.inside === 0 && !seen.ran && seen.links === 0, 'three messages, the first with tags in it as plain text');
  is(/3 shown, 3\.0 stars/.test(seen.sums), seen.sums);
  if (shots) await page.screenshot({ path: `${shots}/2-in.png` });
  await page.selectOption('select >> nth=0', 'bug');
  is(await page.locator('.list li').count() === 1, 'filter by kind');
  await page.selectOption('select >> nth=0', '');
  await page.fill('input[type=search]', 'nothing like this');
  is(await page.locator('text=No message fits these filters.').isVisible(), 'words for an empty result');
  await page.fill('input[type=search]', '');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('text=Export CSV')]);
  const csv = fs.readFileSync(await file.path(), 'utf8');
  is(csv.includes(`"'=1+1, ""quoted"""`) && csv.trim().split('\r\n').length === 4, 'CSV with the formula made text');
  await page.locator('.list li button').first().click();
  is(await page.locator('dialog[open]').isVisible() && (await page.evaluate(() => window.__calls.removed.length)) === 0, 'delete asks first');
  if (shots) await page.screenshot({ path: `${shots}/3-ask.png` });
  await page.click('text=Keep it');
  is(await page.locator('.list li').count() === 3 && (await page.evaluate(() => window.__calls.removed.length)) === 0, 'and keeps it');
  await page.locator('.list li button').first().click();
  await page.locator('dialog button.danger').click();
  await page.waitForFunction(() => document.querySelectorAll('.list li').length === 2);
  is((await page.evaluate(() => window.__calls.removed.join())) === 'fb_0', 'or deletes that one');
  await page.click('text=Sign out');
  is(await page.locator('.list li').count() === 0 && await page.locator('text=Sign in with Google').isVisible(), 'signed out: nothing is left on the page');
  await page.close();
}
{
  const page = await open({ access: false });
  await signIn(page);
  await page.waitForFunction(() => document.querySelector('.status')?.textContent);
  is(await page.locator('text=This account has no access.').isVisible() && await page.locator('text=Sign in with Google').isVisible() && await page.locator('.list li').count() === 0 && (await page.evaluate(() => window.__calls.out)) === 1, 'another account: one sentence, signed out, no message');
  await page.close();
}
{
  const page = await open({ fails: 'auth/popup-blocked' });
  await signIn(page);
  await page.waitForFunction(() => document.querySelector('.status')?.textContent);
  is(await page.locator('text=Allow pop-ups').isVisible(), 'words for a blocked window');
  await page.close();
}
{
  const page = await open({ count: 0 });
  await signIn(page);
  await page.waitForSelector('.empty');
  is(await page.locator('text=No messages yet.').isVisible(), 'words for an empty inbox');
  await page.close();
}
{
  const page = await open({ count: 120 }, { width: 360, height: 740 });
  await signIn(page);
  await page.waitForSelector('.list li');
  is(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits 360 px');
  if (shots) await page.screenshot({ path: `${shots}/4-phone.png` });
  const counts = [await page.locator('.list li').count()];
  for (const n of [100, 120]) { await page.click('text=Show more'); await page.waitForFunction((k) => document.querySelectorAll('.list li').length === k, n); counts.push(n); }
  is(counts.join() === '50,100,120' && !(await page.locator('text=Show more').isVisible()), '50 at a time, and an end');
  await page.close();
}
{
  // The real store: it starts, and shows the way in
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  is(await page.waitForSelector('text=Sign in with Google', { timeout: 15000 }).then(() => true, () => false) && !errors.length, `with Firebase the page starts ${errors}`);
  await page.close();
}
await browser.close();
server.close();
process.exit(bad ? 1 : 0);
