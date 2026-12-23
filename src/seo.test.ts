import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGES } from '../site/pages';
import { adsTxt, renderSite, SEATS, words } from '../site/render';
import { VEHICLE_CATALOG } from './constants';
import { GTM_ID, withTagManager } from '../site/tagManager';
import { homeCanonicalUrl } from './seo';

const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as {
  redirects: { source: string; destination: string; permanent: boolean }[];
  rewrites?: unknown[];
};

test('home canonical is always the site root', () => {
  assert.equal(homeCanonicalUrl('https://example.org/', 'http://localhost:3000'), 'https://example.org/');
  assert.equal(homeCanonicalUrl('', 'https://preview.example.org'), 'https://preview.example.org/');
  assert.equal(homeCanonicalUrl('not-a-url', 'https://a.example'), 'https://a.example/');
});

const SETTINGS = { base: 'https://example.org', email: 'somebody@example.org', adsense: '', adSlot: '' };
const site = renderSite(SETTINGS);
const home = fs.readFileSync('index.html', 'utf8');
const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const textOf = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('unknown paths are not rewritten to the game', () => {
  assert.equal(vercel.rewrites, undefined);
  assert.match(site.get('404.html')!, /name="robots" content="noindex"/);
});

test('every page has a redirect from its address without .html, and merged pages lead on', () => {
  const pages = PAGES.filter((p) => !p.noindex).map((p) => p.file.replace('.html', ''));
  const lists = vercel.redirects.map((r) => /^\/:page\(([^)]*)\)\/?$/.exec(r.source)?.[1]).filter(Boolean);
  assert.equal(lists.length, 2);
  for (const list of lists) assert.deepEqual(list!.split('|').sort(), [...pages].sort());
  for (const [from, to] of [['/features.html', '/about.html'], ['/promo.html', '/gameplay.html']]) assert.equal(vercel.redirects.find((r) => r.source === from)?.destination, to);
});

test('no link inside the site leads nowhere, and no page is left without one', () => {
  const linked = new Set<string>();
  for (const [file, html] of [...site, ['index.html', home] as const]) {
    if (!file.endsWith('.html')) continue;
    for (const [, href] of html.matchAll(/(?:href|src|poster)="(\/[^"#?]*)"/g)) {
      if (href === '/' || href.startsWith('/src/')) continue;
      const name = href.slice(1);
      assert.ok(site.has(name) || fs.existsSync(`public/${name}`), `${file} links to ${href}`);
      if (name !== file) linked.add(name);
    }
  }
  for (const p of PAGES) if (!p.noindex) assert.ok(linked.has(p.file), `${p.file} is not linked`);
});

test('titles, descriptions and texts are the page\'s own and long enough', () => {
  const seen = new Set<string>();
  for (const p of PAGES) {
    for (const s of [p.title, p.description, p.h1]) {
      assert.ok(!seen.has(s), `used twice: ${s}`);
      seen.add(s);
    }
    if (p.noindex) continue;
    const html = site.get(p.file)!;
    assert.ok(p.title.length <= 65, `${p.file}: title of ${p.title.length}`);
    assert.ok(p.description.length >= 60 && p.description.length <= 165, `${p.file}: description of ${p.description.length}`);
    assert.equal(html.match(/<h1/g)?.length, 1);
    assert.ok(words(mainOf(html)) >= (p.kind === 'article' ? 500 : 230), `${p.file}: ${words(mainOf(html))} words`);
    assert.ok(html.includes(`<link rel="canonical" href="https://example.org/${p.file}" />`));
    assert.ok(!/\{\{|__SAWARI|undefined|NaN/.test(html), p.file);
  }
  // No sentence of some length stands on two pages
  const sentences = new Map<string, string>();
  for (const p of PAGES) {
    const own = mainOf(site.get(p.file)!).replace(/<section class="related">[\s\S]*/, '').replace(/<ul class="cards">[\s\S]*?<\/ul>/g, '');
    for (const s of new Set(textOf(own).split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 90))) {
      assert.ok(!sentences.has(s), `${p.file} repeats ${sentences.get(s)}: ${s}`);
      sentences.set(s, p.file);
    }
  }
});

test('structured data parses, and answers are on the page as text', () => {
  for (const [file, html] of [...site, ['index.html', home] as const]) {
    if (!file.endsWith('.html')) continue;
    const visible = textOf(html.slice(html.indexOf('<body')));
    for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      const data = JSON.parse(json);
      if (data['@type'] !== 'FAQPage') continue;
      for (const q of data.mainEntity) {
        assert.ok(visible.includes(q.name), `${file}: "${q.name}" is not visible`);
        assert.ok(visible.replace(/ ([.,;)])/g, '$1').includes(q.acceptedAnswer.text), `${file}: answer to "${q.name}" differs`);
      }
    }
  }
});

test('the publisher account stands in the head and in ads.txt only from the setting, ads only with a unit', () => {
  const id = 'ca-pub-1234567890123456';
  assert.ok(![...site.values()].some((h) => /adsense-account|adsbygoogle/.test(h)));
  const withAccount = renderSite({ ...SETTINGS, adsense: id });
  for (const p of PAGES) assert.ok(withAccount.get(p.file)!.includes(`<meta name="google-adsense-account" content="${id}" />`));
  assert.ok(![...withAccount.values()].some((h) => h.includes('adsbygoogle')));
  const withUnit = renderSite({ ...SETTINGS, adsense: id, adSlot: '1234567890' });
  assert.ok(withUnit.get('earn-more.html')!.includes('Advertisement'));
  for (const f of ['contact.html', 'privacy.html', '404.html']) assert.ok(!withUnit.get(f)!.includes('adsbygoogle'));
  assert.equal(adsTxt(id, 'x'), 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n');
  assert.equal(adsTxt('', 'as it was'), 'as it was');
});

test('every page has the consent default and then Tag Manager, once each, from one source', () => {
  assert.ok(!home.includes(GTM_ID), 'the ID stands only in site/tagManager.ts');
  for (const [file, html] of [...site, ['index.html', withTagManager(home)] as const]) {
    if (!file.endsWith('.html')) continue;
    const once = (what: string) => {
      assert.equal(html.split(what).length, 2, `${file}: ${what}`);
      return html.indexOf(what);
    };
    const [consent, container, head, body, frame] = [once("gtag('consent', 'default'"), once('googletagmanager.com/gtm.js'), once('</head>'), once('<body'), once('googletagmanager.com/ns.html')];
    assert.ok(consent < container && container < head && body < frame, file);
    assert.deepEqual([...new Set(html.match(/GTM-[A-Z0-9]+/g))], [GTM_ID]);
    // What a sheet in the game takes over holds none of it
    if (file !== 'index.html') assert.doesNotMatch(mainOf(html), /<script|<noscript|gtag|GTM-/);
  }
});

test('the seats in the table are those of the game', () => {
  assert.deepEqual(Object.keys(SEATS).sort(), VEHICLE_CATALOG.map((v) => v.id).sort());
});
