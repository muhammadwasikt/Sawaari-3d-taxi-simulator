import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGES, VIDEO_DAY } from '../site/pages';
import { adsTxt, renderSite, SEATS, words } from '../site/render';
import { VEHICLE_CATALOG } from './constants';
import { FILM_FOLDERS, filmHeaders, headersFile, redirectsFile, type HostSettings } from '../site/cloudflare';
import { iconFiles } from '../site/icons';
import { GAME_DESCRIPTION, GAME_TITLE, HOME_DESCRIPTION, HOME_TITLE, renderClosed, renderHome } from '../site/home';
import { GAME_PARAMS, renderLanding } from '../site/landing';
import { DETAILS, HEADING, HOME_LINKS, SUMMARY } from './config/about';
import { GTM_ID } from '../site/tagManager';
import { homeCanonicalUrl } from './seo';

const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as HostSettings;

test('home canonical is always the site root', () => {
  assert.equal(homeCanonicalUrl('https://example.org/', 'http://localhost:3000'), 'https://example.org/');
  assert.equal(homeCanonicalUrl('', 'https://preview.example.org'), 'https://preview.example.org/');
  assert.equal(homeCanonicalUrl('not-a-url', 'https://a.example'), 'https://a.example/');
});

const SETTINGS = { base: 'https://example.org', email: 'somebody@example.org', adsense: '', adSlot: '' };
const site = renderSite(SETTINGS);
const rawHome = fs.readFileSync('index.html', 'utf8');
/** The page to read at the root, and the game at /play. */
const landing = renderLanding(SETTINGS);
const home = renderHome(rawHome, SETTINGS);
const front = [['index.html', landing], ['play.html', home]] as const;
const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const textOf = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('unknown paths are not rewritten to the game', () => {
  assert.deepEqual(vercel.rewrites, [{ source: '/play', destination: '/play.html' }]);
  assert.match(site.get('404.html')!, /name="robots" content="noindex"/);
});

test('every page has a redirect from its address without .html, and merged pages lead on', () => {
  const pages = PAGES.filter((p) => !p.noindex).map((p) => p.file.replace('.html', ''));
  const lists = vercel.redirects.map((r) => /^\/:page\(([^)]*)\)\/?$/.exec(r.source)?.[1]).filter(Boolean);
  assert.equal(lists.length, 2);
  for (const list of lists) assert.deepEqual(list!.split('|').sort(), [...pages].sort());
  for (const [from, to] of [['/features.html', '/about.html'], ['/promo.html', '/gameplay.html']]) assert.equal(vercel.redirects.find((r) => r.source === from)?.destination, to);
});

test('the files for Cloudflare say the same as vercel.json', () => {
  const lines = redirectsFile(vercel).trim().split('\n').map((l) => l.split(' '));
  const wanted = vercel.redirects.flatMap(({ source, destination, permanent }) =>
    (/\(([^)]*)\)/.exec(source)?.[1].split('|') ?? ['']).map((name) => [source.replace(/:page\([^)]*\)/, name), destination.replace(':page', name), permanent ? '308' : '307'])
  );
  assert.deepEqual(lines, [...wanted, ['/', '/index.html', '200'], ...vercel.rewrites.map((r) => [r.source, r.destination, '200'])]);
  assert.equal(new Set(lines.map((l) => l[0])).size, lines.length);

  const rules = headersFile(vercel, ['/assets/index-abcd1234.js', '/assets/models/sedan.glb', '/icons/taxi-small-df907510.png']).trim().split('\n\n').map((r) => r.split('\n'));
  const paths = rules.map((r) => r[0]);
  assert.ok(rules.length <= 100, 'Cloudflare reads a hundred rules');
  for (const own of ['/sw.js', '/ads.txt', '/llms.txt', '/llms-full.txt', '/assets/index-abcd1234.js', '/assets/people/*', '/icons/taxi-small-df907510.png', '/*']) assert.ok(paths.includes(own), own);
  // "Not found" would be kept for a year with them
  for (const r of rules) assert.ok(!r[0].endsWith('*') || !r.join().includes('immutable'), r[0]);
  assert.ok(!paths.some((p) => /[():|]/.test(p)));

  const wrangler = JSON.parse(fs.readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(wrangler.assets, { binding: 'ASSETS', directory: './dist', html_handling: 'none', not_found_handling: '404-page', run_worker_first: FILM_FOLDERS.map((dir) => `${dir}*.mp4`) });
  assert.equal(filmHeaders([['/promo/a.mp4', 12]]), '\n/promo/a.mp4\n  X-File-Size: 12\n');
  // A film anywhere else would not play in Safari
  const films = (fs.readdirSync('public', { recursive: true }) as string[]).filter((f) => f.endsWith('.mp4'));
  assert.ok(films.length >= 3);
  for (const f of films) assert.ok(FILM_FOLDERS.includes(`/${f.slice(0, f.lastIndexOf('/') + 1)}`), f);
});

test('no link inside the site leads nowhere, and no page is left without one', () => {
  const linked = new Set<string>();
  for (const [file, html] of [...site, ...front]) {
    if (!file.endsWith('.html')) continue;
    for (const [, href] of html.matchAll(/(?:href|src|poster)="(\/[^"#?]*)"/g)) {
      if (href === '/' || href === '/play' || href.startsWith('/src/')) continue;
      const name = href.slice(1);
      assert.ok(site.has(name) || fs.existsSync(`public/${name}`) || iconFiles().some((f) => f.fileName === name), `${file} links to ${href}`);
      if (name !== file) linked.add(name);
    }
  }
  for (const p of PAGES) if (!p.noindex) assert.ok(linked.has(p.file), `${p.file} is not linked`);
});

test('titles, descriptions and texts are the page\'s own and long enough', () => {
  const seen = new Set<string>([HOME_TITLE, HOME_DESCRIPTION, GAME_TITLE, GAME_DESCRIPTION, HEADING]);
  assert.equal(seen.size, 5);
  for (const [title, text] of [[HOME_TITLE, HOME_DESCRIPTION], [GAME_TITLE, GAME_DESCRIPTION]]) assert.ok(title.length <= 60 && text.length <= 160);
  for (const p of PAGES) {
    for (const s of [p.title, p.description, p.h1]) {
      assert.ok(!seen.has(s), `used twice: ${s}`);
      seen.add(s);
    }
    if (p.noindex) continue;
    const html = site.get(p.file)!;
    assert.ok(p.title.length <= 60, `${p.file}: title of ${p.title.length}`);
    assert.ok(p.description.length >= 60 && p.description.length <= 160, `${p.file}: description of ${p.description.length}`);
    assert.equal(html.match(/<h1/g)?.length, 1);
    if (p.section === 'guide') {
      const count = p.answer?.split(/(?<=[.!?])\s+/).length ?? 0;
      assert.ok(count >= 2 && count <= 4, `${p.file}: ${count} sentences of answer`);
      assert.ok(html.indexOf('class="answer"') < html.indexOf('<h2'), p.file);
    }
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
  for (const [file, html] of [...site, ...front]) {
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
  assert.ok(!rawHome.includes(GTM_ID), 'the ID stands only in site/tagManager.ts');
  for (const [file, html] of [...site, ...front]) {
    if (!file.endsWith('.html')) continue;
    const once = (what: string) => {
      assert.equal(html.split(what).length, 2, `${file}: ${what}`);
      return html.indexOf(what);
    };
    const [consent, container, head, body, frame] = [once("gtag('consent', 'default'"), once('googletagmanager.com/gtm.js'), once('</head>'), once('<body'), once('googletagmanager.com/ns.html')];
    assert.ok(consent < container && container < head && body < frame, file);
    assert.deepEqual([...new Set(html.match(/GTM-[A-Z0-9]+/g))], [GTM_ID]);
    // What a sheet in the game takes over holds none of it
    if (file !== 'index.html' && file !== 'play.html') assert.doesNotMatch(mainOf(html), /<script|<noscript|gtag|GTM-/);
  }
});

test('the container waits for the page or for a hand, comes once, and stays away from trial addresses', () => {
  const run = (html: string, hostname: string, complete = false) => {
    const code = /<!-- Google Tag Manager -->\s*<script>([\s\S]*?)<\/script>/.exec(html)![1];
    const heard: Record<string, (() => void)[]> = {};
    const added: { src: string }[] = [];
    const idle: (() => void)[] = [];
    const window: Record<string, unknown> = { requestIdleCallback: true };
    new Function('window', 'navigator', 'location', 'document', 'addEventListener', 'removeEventListener', 'requestIdleCallback', code.replaceAll('dataLayer.push', 'window.dataLayer.push'))(
      window, { onLine: true }, { hostname }, { readyState: complete ? 'complete' : 'loading', createElement: () => ({}), head: { append: (t: { src: string }) => added.push(t) } },
      (name: string, f: () => void) => (heard[name] ??= []).push(f), () => {}, (f: () => void) => idle.push(f));
    return { added, idle, fire: (name: string) => heard[name]?.forEach((f) => f()), layer: window.dataLayer as object[] };
  };
  for (const html of [landing, home, site.get('faq.html')!]) {
    const quiet = run(html, 'example.org');
    assert.equal(quiet.added.length, 0);
    assert.equal(quiet.layer.length, 2);
    quiet.fire('load');
    assert.equal(quiet.added.length, 0);
    quiet.idle.forEach((f) => f());
    quiet.fire('pointerdown');
    assert.deepEqual(quiet.added.map((t) => t.src), [`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`]);
    const quick = run(html, 'example.org');
    quick.fire('pointerdown');
    assert.equal(quick.added.length, 1);
    const trial = run(html, 'game-git-branch.vercel.app');
    for (const name of ['load', 'pointerdown']) trial.fire(name);
    assert.equal(trial.added.length + trial.idle.length, 0);
  }
  // Where the site itself lives on the host's address, and on a portal, it counts
  const own = run(renderLanding({ ...SETTINGS, base: 'https://game.vercel.app' }), 'game.vercel.app');
  own.fire('pointerdown');
  assert.equal(own.added.length, 1);
  assert.doesNotMatch(renderHome(rawHome, SETTINGS, 'itch.io'), /vercel/);
});

test('the seats in the table are those of the game', () => {
  assert.deepEqual(Object.keys(SEATS).sort(), VEHICLE_CATALOG.map((v) => v.id).sort());
});

test('the start page: one heading in the raw text, the same words everywhere, and a page for browsers without 3D', () => {
  const [before, after] = home.split('<template id="plain">');
  const plain = after.slice(0, after.indexOf('</template>'));
  // The page without 3D takes the heading of the loading screen over (scripts/check-portal.mjs looks at it in a browser)
  assert.equal(home.match(/<h1/g)?.length, 1);
  assert.equal(before.match(/<h1/g)?.length, 1);
  assert.equal(plain.match(/data-heading/g)?.length, 1);
  // The menu brings the only other one, and when it comes the loading screen gives up its own
  assert.equal(fs.readFileSync('src/ui/screens.ts', 'utf8').match(/<h1/g)?.length, 1);
  assert.match(fs.readFileSync('src/ui/loader.ts', 'utf8'), /querySelector\('\.ld-foot'\)\?\.remove/);
  assert.ok(before.includes(HEADING));
  for (const part of [before, plain]) assert.ok(part.includes(SUMMARY));
  assert.ok(before.includes(DETAILS));
  for (const [href] of HOME_LINKS) assert.ok(plain.includes(`href="${href}"`) && site.has(href.slice(1)), href);
  assert.ok(!/__SAWARI/.test(home));
  const graph = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(landing)![1])['@graph'] as Record<string, unknown>[];
  const ids = new Set(graph.map((x) => x['@id']));
  const game = graph[0];
  for (const key of ['applicationCategory', 'browserRequirements', 'offers', 'playMode', 'inLanguage', 'screenshot', 'trailer', 'author', 'datePublished', 'dateModified']) assert.ok(game[key], key);
  for (const key of ['trailer', 'author', 'publisher']) assert.ok(ids.has((game[key] as { '@id': string })['@id']), key);
  assert.ok(!/aggregateRating|reviewRating|"review"/i.test(JSON.stringify(graph)));
  for (const url of [...(game.screenshot as string[]), game.image as string]) assert.ok(fs.existsSync(`public${url.slice(SETTINGS.base.length)}`), url);
});

test('the page at the root says what the game is without a line of its code, and leads to it', () => {
  assert.equal(landing.match(/<h1/g)?.length, 1);
  assert.doesNotMatch(landing, /type="module"|modulepreload|__SAWARI|undefined|NaN/);
  assert.ok(landing.match(/href="\/play"/g)!.length >= 4);
  assert.ok(landing.includes('<link rel="canonical" href="https://example.org/" />') && home.includes('<link rel="canonical" href="https://example.org/play" />'));
  assert.doesNotMatch(landing + home, /name="robots" content="noindex/);
  // Whoever comes with a wish for the game is sent on before anything is loaded
  assert.ok(landing.indexOf("location.replace('/play'") < landing.indexOf('<title>'));
  const read = ['src/index.ts', 'src/net/patient.ts', 'src/3d/look.ts', 'src/sim/gameEngine.ts', 'index.html'].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  for (const [, name] of read.matchAll(/(?:params|searchParams|location\.search\))\.(?:get|has|set)\('(\w+)'/g)) assert.ok(GAME_PARAMS.includes(name), name);
  for (const [, src] of landing.matchAll(/["' (](\/assets\/[\w./-]+\.(?:webp|mp4|jpg))/g)) assert.ok(fs.existsSync(`public${src}`), src);
  for (const [tag] of landing.matchAll(/<img[^>]*>/g)) assert.match(tag, /width="\d+" height="\d+".*alt="[^"]{15,}"/, tag);
  assert.ok(fs.statSync('public/assets/site/home-film-phone.mp4').size < 3e6);
});

test('every page is three clicks away at most, has a picture for messengers, and small pictures exist', () => {
  let reached = new Set([...landing.matchAll(/href="\/([\w-]+\.html)"/g)].map((m) => m[1]));
  for (let click = 1; click < 3; click++) reached = new Set([...reached, ...[...reached].flatMap((f) => [...(site.get(f) ?? '').matchAll(/href="\/([\w-]+\.html)"/g)].map((m) => m[1]))]);
  for (const p of PAGES) {
    if (!p.noindex) assert.ok(reached.has(p.file), p.file);
    const html = site.get(p.file)!;
    for (const [, src] of html.matchAll(/(?:og:image" content="https:\/\/example\.org|srcset=")(\/[^" ]+)/g)) assert.ok(fs.existsSync(`public${src}`), `${p.file}: ${src}`);
    for (const [tag] of html.matchAll(/<img[^>]*>/g)) assert.match(tag, /width="\d+" height="\d+".*alt="[^"]{15,}"/, `${p.file}: ${tag}`);
  }
});

test('sitemap, llms.txt and the key for IndexNow name what is there', () => {
  const map = site.get('sitemap.xml')!;
  for (const [, loc] of map.matchAll(/<(?:image:loc|video:thumbnail_loc|video:content_loc)>https:\/\/example\.org([^<]+)</g)) assert.ok(fs.existsSync(`public${loc}`), loc);
  assert.equal(map.match(/<url>/g)?.length, PAGES.filter((p) => !p.noindex).length + 2);
  assert.match(map, /<video:duration>45</);
  // One day for the video, wherever it is named
  const days = [map, landing, site.get('gameplay.html')!].map((text) => /(?:publication_date>|uploadDate":")(\d{4}-\d\d-\d\d)/.exec(text)?.[1]);
  assert.deepEqual([...new Set(days)], [VIDEO_DAY]);
  const [short, full] = [site.get('llms.txt')!, site.get('llms-full.txt')!];
  for (const text of [short, full]) assert.ok(text.includes(SUMMARY) && !/\{\{|__SAWARI|undefined|<\/?[a-z]/.test(text));
  for (const p of PAGES) if (!p.noindex) assert.ok(short.includes(`/${p.file})`), p.file);
  for (const p of PAGES) if (p.answer && p.file !== 'guide.html') assert.ok(full.includes(p.answer), p.file);
  const keys = fs.readdirSync('public').filter((f) => /^[0-9a-f]{32}\.txt$/.test(f));
  // Several keys may stand side by side; each file has to name itself
  assert.ok(keys.length > 0);
  for (const file of keys) assert.equal(fs.readFileSync(`public/${file}`, 'utf8').trim(), file.slice(0, -4));
  // The one that is sent is chosen by name, not by the order in the folder
  const sent = fs.readFileSync('scripts/indexnow.mjs', 'utf8').match(/const KEY = '([0-9a-f]{32})';/)?.[1];
  assert.ok(keys.includes(`${sent}.txt`));
});

test('the build for a portal carries the container, the name of the portal, and links that say where from', () => {
  const html = renderHome(rawHome, SETTINGS, 'itch.io');
  assert.deepEqual([...new Set(html.match(/GTM-[A-Z0-9]+/g))], [GTM_ID]);
  assert.equal(html.split('googletagmanager.com/gtm.js').length, 2);
  const flags = html.indexOf("gtag('set', { cookie_flags: 'SameSite=None;Secure;Partitioned' });");
  assert.ok(html.indexOf("'consent', 'default'") < flags && flags < html.indexOf('{"platform":"itch.io"}'));
  assert.ok(html.indexOf('{"platform":"itch.io"}') < html.indexOf('googletagmanager.com/gtm.js'));
  assert.match(html, /<title>Sawari 3D Taxi Simulator \(itch\.io\)<\/title>/);
  assert.doesNotMatch(html, /adsense/);
  assert.match(html, /guide\.html\?utm_source=itch\.io&amp;utm_medium=referral&amp;utm_campaign=game_page"/);
  assert.doesNotMatch(html, /canonical"[^>]*utm_/);
  for (const own of [home, ...[...renderSite(SETTINGS)].filter(([name]) => name.endsWith('.html')).map(([, text]) => text)]) assert.doesNotMatch(own, /"platform"|cookie_flags/);
  assert.doesNotMatch(home, /utm_/);
});

test('no page names an icon that would keep its address with another picture', () => {
  const OLD = /["(/](?:favicon\.ico|icon-96\.png|icon\.svg|apple-touch-icon\.png|pwa-[\w-]+\.png)/;
  const pages = [...front, ...[...site].filter(([name]) => name.endsWith('.html'))] as [string, string][];
  for (const [name, html] of pages) {
    assert.doesNotMatch(html, OLD, name);
    assert.equal(html.match(/<link rel="icon"[^>]* href="\/icons\/taxi-\w+-[0-9a-f]{8}\.\w+"/g)?.length, 4, name);
  }
  const config = fs.readFileSync('vite.config.ts', 'utf8');
  assert.doesNotMatch(config, /src: '\/pwa-/);
  for (const { fileName, source } of iconFiles()) assert.ok(source.length > 300 && home.concat(config).length > 0, fileName);
});

test('the page for a portal that allows no way out names nobody and links nowhere', () => {
  const html = renderClosed(rawHome);
  assert.doesNotMatch(html, /https?:|__SAWARI|<!-- (?:tag|icons|title|intro|plain)|googletagmanager|canonical|og:|\.html(?<!index\.html)"|manifest/);
  assert.deepEqual([...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map(([, to]) => to), ['./index.html']);
  assert.doesNotMatch(html, / (?:src|href)="\/(?!\/)/);
  assert.ok(html.includes('id="plain-why"') && html.includes('class="ld-bar"') && !/offline/.test(html));
});
