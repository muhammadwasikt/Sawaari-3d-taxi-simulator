#!/usr/bin/env node
/**
 * Tells Bing, Yandex and other search engines behind IndexNow which pages are new or changed.
 * Only by hand, after the new version is live:
 *
 *   node scripts/indexnow.mjs https://www.playsawari.online          shows what would be sent
 *   node scripts/indexnow.mjs https://www.playsawari.online --send   sends it
 *   … --since 2026-12-23                                             only pages changed since then
 *
 * The key is public by design: it stands in a file of the site and proves that the sender owns it.
 * Two keys lie in public/, and the protocol allows that. This script sends the one the owner put there last.
 */
const KEY = 'a6d159e999564470b4dc5f85950c8b79';

const [, , site, ...rest] = process.argv;
const since = rest.includes('--since') ? rest[rest.indexOf('--since') + 1] : '';
if (!/^https:\/\/[^/]+\/?$/.test(site ?? '')) {
  console.error('Usage: node scripts/indexnow.mjs https://address-of-the-site [--since YYYY-MM-DD] [--send]');
  process.exit(1);
}
const base = site.replace(/\/$/, '');
const key = KEY;
const read = async (path) => {
  const answer = await fetch(base + path);
  if (!answer.ok) throw new Error(`${base}${path}: ${answer.status}`);
  return answer.text();
};

if ((await read(`/${key}.txt`)).trim() !== key) throw new Error('The key file on the site differs from the one here.');
const urlList = [...(await read('/sitemap.xml')).matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)</g)].filter(([, , day]) => day >= since).map(([, loc]) => loc);
if (urlList.some((u) => new URL(u).host !== new URL(base).host)) throw new Error('The sitemap names another host than the one given.');
console.log(urlList.join('\n'));
if (!rest.includes('--send')) {
  console.log(`${urlList.length} addresses. Nothing was sent; add --send for that.`);
} else {
  const answer = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(base).host, key, keyLocation: `${base}/${key}.txt`, urlList }),
  });
  // 200 taken, 202 taken but the key is still being checked, 403 key wrong, 422 addresses do not fit, 429 too often
  console.log(`${urlList.length} addresses sent, answer ${answer.status}`);
  if (answer.status > 202) process.exit(1);
}
