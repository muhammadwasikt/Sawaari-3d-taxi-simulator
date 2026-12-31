import fs from 'node:fs';
import path from 'node:path';
import { decodeCityMap } from '../src/data/cityMap';
import { GLOBAL_CITIES } from '../src/data/cities';
import { readableName } from '../src/data/streetNames';
import { buildRoadGraph } from '../src/game/navigation';
import { limitOnSign, usesMiles } from '../src/game/units';
import { calculateFareBreakdown, calculateUpgradeCost, xpRequiredForLevel } from '../src/game/economy';
import { VEHICLE_CATALOG } from '../src/constants';
import type { VehicleSpec } from '../src/types';
import { SUMMARY } from '../src/config/about';
import { icon, iconLinks } from './icons';
import { TAG_BODY, tagHead } from './tagManager';
import { AUTHOR, AUTHOR_LINKS, FAQ, PAGES, VIDEO_DAY, type Page } from './pages';

/**
 * Builds the information pages from `site/pages`: one menu, one footer, one style for all, and
 * tables that come from the game's own data, so that they cannot say something else than the game.
 */
export interface SiteSettings {
  base: string;
  email: string;
  /** `ca-pub-…`, or empty while there is none. */
  adsense: string;
  /** Number of an ad unit for the end of articles, or empty. */
  adSlot: string;
}

const ROOT = path.resolve(import.meta.dirname ?? process.cwd(), '..');
const here = fs.existsSync(path.join(process.cwd(), 'site/pages')) ? process.cwd() : ROOT;
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const n = (v: number) => Math.round(v).toLocaleString('en-US');
const table = (head: string[], rows: (string | number)[][]) =>
  `<div class="scroll"><table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;

export const SEATS: Record<string, number> = { compact_hatch: 3, city_tuk_tuk: 3, classic_sedan: 4, modern_taxi: 4, urban_suv: 4, city_van: 6, utility_pickup: 4, rubicon_4x4: 4, gt_sport_coupe: 2 };
const byPrice = [...VEHICLE_CATALOG].sort((a, b) => a.price - b.price);

function cityFacts(id: string) {
  const file = JSON.parse(fs.readFileSync(path.join(here, `public/assets/cities/${id}.json`), 'utf8'));
  const graph = buildRoadGraph(decodeCityMap(file));
  const miles = usesMiles(id);
  const streets = new Map<string, { length: number; oneWay: number; limits: Set<number> }>();
  let total = 0;
  let oneWay = 0;
  for (const s of graph.segments) {
    const length = graph.paths.get(s.id)!.length;
    total += length;
    if (s.oneWay) oneWay += length;
    const name = readableName(s.name);
    const o = streets.get(name) ?? { length: 0, oneWay: 0, limits: new Set<number>() };
    o.length += length;
    if (s.oneWay) o.oneWay += length;
    o.limits.add(limitOnSign(s.speedLimitKmh, miles));
    streets.set(name, o);
  }
  const signals = [...graph.nodesById.values()].filter((x) => x.hasTrafficLight).length;
  return { total, oneWay, signals, streets, unit: miles ? 'mph' : 'km/h' };
}

/** What `{{name:argument}}` in a page stands for. */
const PARTS: Record<string, (arg: string) => string> = {
  vehicles: () => table(['Vehicle', 'Price', 'From level', 'Fare', 'Top speed', 'Seats'], byPrice.map((v) => [v.name, v.price ? n(v.price) : 'free', v.unlockLevel, `×${v.baseFareMultiplier.toFixed(2)}`, `${v.topSpeedKmh} km/h`, SEATS[v.id]])),
  handling: () => table(['Vehicle', 'Weight', 'Push per tonne', 'Brakes per tonne', 'Grip', 'Length'], byPrice.map((v: VehicleSpec) => [v.name, `${n(v.massKg)} kg`, (v.accelerationForce / v.massKg).toFixed(2), (v.brakeForce / v.massKg).toFixed(2), v.handlingGrip.toFixed(2), `${v.chassisLength.toFixed(2)} m`])),
  tuktuk: () => {
    const [tuk, car, van] = ['city_tuk_tuk', 'compact_hatch', 'city_van'].map((id) => VEHICLE_CATALOG.find((v) => v.id === id)!);
    const row = (label: string, f: (v: VehicleSpec) => string) => [label, f(tuk), f(car), f(van)];
    return table(['', 'Tuk-tuk', 'Starting hatchback', 'Shuttle van'], [
      row('Weight', (v) => `${n(v.massKg)} kg`), row('Length', (v) => `${v.chassisLength.toFixed(2)} m`), row('Width', (v) => `${v.chassisWidth.toFixed(2)} m`), row('Top speed', (v) => `${v.topSpeedKmh} km/h`),
      row('Push per tonne', (v) => (v.accelerationForce / v.massKg).toFixed(2)), row('Brakes per tonne', (v) => (v.brakeForce / v.massKg).toFixed(2)), row('Grip', (v) => v.handlingGrip.toFixed(2)), row('Fare', (v) => `×${v.baseFareMultiplier.toFixed(2)}`)]);
  },
  upgrades: () => table(['Vehicle', 'Engine, steps 1 / 2 / 3', 'Handling', 'Strength'], byPrice.map((v) => [v.name, ...(['engine', 'handling', 'armor'] as const).map((k) => [0, 1, 2].map((l) => n(calculateUpgradeCost(k, l, v))).join(' / '))])),
  levels: () => {
    let sum = 0;
    return table(['Level', 'XP for this step', 'XP in all', 'What it opens'], [2, 3, 4, 5].map((l) => {
      const step = xpRequiredForLevel(l - 1);
      sum += step;
      return [l, n(step), n(sum), VEHICLE_CATALOG.filter((v) => v.unlockLevel === l).map((v) => v.name).join(', ')];
    }));
  },
  fares: () => {
    const ride = (factor: number, sat: number, seconds: number, hits: number, clean: boolean) =>
      calculateFareBreakdown({ jobId: '', passengerName: '', pickupLabel: '', dropoffLabel: '', distanceM: 750, durationSec: seconds, baseFare: Math.round(45 + 750 * 0.42), timeBonusThresholdSec: Math.round(750 / 9.5), vipMultiplier: 1, satisfaction: sat, collisionsDuringRide: hits, vehicleBaseFareMultiplier: factor, cleanDrive: clean });
    const rows: [string, ReturnType<typeof ride>][] = [
      ['Clean, happy passenger, in time', ride(1, 100, 70, 0, true)],
      ['Clean and happy, but late', ride(1, 100, 110, 0, true)],
      ['One remark, in time', ride(1, 96, 70, 0, false)],
      ['Two knocks, in time', ride(1, 70, 70, 2, false)],
      ['Five knocks and late', ride(1, 40, 110, 5, false)],
      ['Clean, happy, in time, in the sports coupe', ride(1.96, 100, 70, 0, true)],
    ];
    return table(['750 metres', 'Fare', 'Tip', 'Clean drive', 'Damage', 'You keep'], rows.map(([name, f]) => [name, n(f.baseFare), n(f.tipBonus), n(f.cleanBonus ?? 0), f.damagePenalty ? `−${n(f.damagePenalty)}` : 0, `<strong>${n(f.driverShare)}</strong>`]));
  },
  cities: () => table(['City', 'Side', 'Limits', 'Streets', 'One-way', 'Signals', 'Money'], GLOBAL_CITIES.map((c) => {
    const f = cityFacts(c.id);
    const limits = [...f.streets.values()].flatMap((s) => [...s.limits]);
    return [`<a href="/${PAGES.find((p) => p.city === c.id)!.file}">${c.name}</a>`, c.drivingSide, `${Math.min(...limits)}–${Math.max(...limits)} ${f.unit}`, `${(f.total / 1000).toFixed(1)} km`, `${Math.round((f.oneWay / f.total) * 100)} %`, f.signals, c.currencyCode];
  })),
  streets: (id) => {
    const f = cityFacts(id);
    const rows = [...f.streets].filter(([name]) => name !== 'Side street').sort((a, b) => b[1].length - a[1].length).slice(0, 12);
    return table(['Street', 'Length in the game', 'Limit', 'Direction'], rows.map(([name, s]) => [esc(name), `${n(s.length)} m`, `${[...s.limits].sort((a, b) => a - b).join(' and ')} ${f.unit}`, s.oneWay > s.length * 0.95 ? 'one-way' : s.oneWay > s.length * 0.05 ? 'partly one-way' : 'both ways']));
  },
  faq: () => FAQ.map(([q, a]) => `<section class="faq-item"><h2>${esc(q)}</h2><p>${a}</p></section>`).join('\n'),
  guides: () => cards(PAGES.filter((p) => p.section === 'guide')),
};

const cards = (pages: Page[]) => `<ul class="cards">${pages.map((p) => `<li><a href="/${p.file}"><strong>${esc(p.name)}</strong><span>${esc(p.teaser)}</span></a></li>`).join('')}</ul>`;
/** The maker and the publisher, the same on all pages. */
export const authorEntity = (s: SiteSettings) => ({ '@type': 'Person', '@id': `${s.base}/about.html#author`, name: AUTHOR, url: `${s.base}/about.html`, description: 'Maker of the browser game Sawari', image: `${s.base}/assets/site/muhammad-wasi-imran-khatri.jpg`, sameAs: AUTHOR_LINKS.map(([, href]) => href) });
export const publisherEntity = (s: SiteSettings) => ({ '@type': 'Organization', '@id': `${s.base}/#publisher`, name: 'Sawari', url: `${s.base}/`, logo: { '@type': 'ImageObject', url: `${s.base}${icon('large')}` }, email: s.email, founder: { '@id': `${s.base}/about.html#author` } });
const strip = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter((w) => /\w/.test(w)).length;

const MENU: [string, string][] = [['/guide.html', 'Guide'], ['/cities.html', 'Cities'], ['/vehicles.html', 'Vehicles'], ['/how-to-play.html', 'How to play'], ['/faq.html', 'FAQ'], ['/about.html', 'About'], ['/contact.html', 'Contact']];

const accountMeta = (s: SiteSettings) => (/^ca-pub-\d{10,20}$/.test(s.adsense) ? `<meta name="google-adsense-account" content="${s.adsense}" />` : '');

/** One marked ad at the end of a long article, once an ad unit exists. Never in the game. */
function ad(s: SiteSettings, long: boolean): string {
  if (!long || !accountMeta(s) || !/^\d{6,20}$/.test(s.adSlot)) return '';
  return `<aside class="ad" aria-label="Advertisement"><p>Advertisement</p>
      <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${s.adsense}" crossorigin="anonymous"></script>
      <ins class="adsbygoogle" style="display:block" data-ad-client="${s.adsense}" data-ad-slot="${s.adSlot}" data-ad-format="auto" data-full-width-responsive="true"></ins>
      <script>(adsbygoogle = window.adsbygoogle || []).push({});</script></aside>`;
}

export const header = (current: string) => `<a class="skip" href="#text">To the text</a>
  <header class="top">
    <a class="brand" href="/">SAWARI</a>
    <nav aria-label="Main">${MENU.map(([href, label]) => `<a href="${href}"${href === current ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <a class="cta" data-play href="/play">Play now</a>
  </header>`;

export const footer = () => `<footer class="foot">
    <nav aria-label="All pages">
      <div><strong>City guides</strong>${PAGES.filter((q) => q.city).map((q) => `<a href="/${q.file}">${esc(q.name)} taxi guide</a>`).join('')}</div>
      <div><strong>Playing</strong>${PAGES.filter((q) => q.section === 'guide' && !q.city).map((q) => `<a href="/${q.file}">${esc(q.name)}</a>`).join('')}</div>
      <div><strong>Sawari</strong>${PAGES.filter((q) => q.section === 'about').map((q) => `<a href="/${q.file}">${esc(q.name)}</a>`).join('')}</div>
    </nav>
    <p>© 2026 ${AUTHOR}. Map data © <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer">OpenStreetMap contributors</a> and <a href="https://overturemaps.org" rel="noopener noreferrer">Overture Maps Foundation</a>.</p>
  </footer>`;

/** The text of a page with its tables filled in. */
function bodyOf(p: Page, s: SiteSettings): string {
  const raw = fs.readFileSync(path.join(here, 'site/pages', p.file), 'utf8');
  const body = raw.replace(/\{\{(\w+)(?::(\w+))?\}\}/g, (_, name: string, arg = '') => {
    if (!PARTS[name]) throw new Error(`${p.file}: unknown part ${name}`);
    return PARTS[name](arg);
  }).replaceAll('__SAWARI_EMAIL__', s.email);
  // A small file for phones; the first picture at once, the others when they come into view
  let first = true;
  return body.trim().replace(/<img src="(\/assets\/[^"]+\.webp)"( width="\d+" height="\d+")(?: loading="lazy")?/g, (_, src: string, size: string) => {
    const when = first ? 'fetchpriority="high"' : 'loading="lazy"';
    first = false;
    return `<img src="${src}" srcset="/assets/site/640/${path.basename(src)} 640w, ${src} 1280w" sizes="(max-width: 1040px) 100vw, 1000px"${size} ${when}`;
  });
}

/** On the page at the root (site/landing.ts). */
const HOME_PICTURES = ['offer', 'pickup', 'drive', 'pays', 'bill', 'accident', 'city-new-york', 'city-london', 'city-tokyo', 'city-cairo'];

/** Picture for links in messengers: a JPEG, because not all of them read WebP. */
const social = (p: Page) => (p.image ? `/social/${path.basename(p.image).replace(/\.\w+$/, '')}.jpg` : '/social-preview.jpg');

function layout(p: Page, s: SiteSettings): string {
  const body = bodyOf(p, s);
  const parent = PAGES.find((q) => q.file === p.parent);
  const crumbs: [string, string][] = [['Sawari', '/'], ...(parent ? [[parent.name, `/${parent.file}`] as [string, string]] : []), [p.name, `/${p.file}`]];
  // Questions with their answers, read from the text itself
  const questions = [...body.matchAll(/<section class="faq-item"><h[23]>([\s\S]*?)<\/h[23]><p>([\s\S]*?)<\/p><\/section>/g)].map(([, q, a]) => [strip(q), strip(a)]);
  const ld: object[] = p.noindex ? [] : [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: s.base + href })) },
    ...(p.kind === 'article' ? [{ '@context': 'https://schema.org', '@type': 'Article', headline: p.h1, description: p.description, image: s.base + social(p), inLanguage: 'en', datePublished: p.published, dateModified: p.updated, author: authorEntity(s), publisher: publisherEntity(s), about: { '@id': `${s.base}/#game` }, mainEntityOfPage: `${s.base}/${p.file}` }] : []),
    ...(p.file === 'about.html' ? [{ '@context': 'https://schema.org', '@type': 'AboutPage', name: p.h1, url: `${s.base}/${p.file}`, mainEntity: authorEntity(s) }] : []),
    ...(questions.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: questions.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] : []),
    ...(p.file === 'contact.html' ? [{ '@context': 'https://schema.org', '@type': 'ContactPage', name: p.h1, url: `${s.base}/${p.file}`, mainEntity: { '@type': 'Organization', name: 'Sawari', email: s.email, url: `${s.base}/` } }] : []),
    ...(p.file === 'gameplay.html' ? [{ '@context': 'https://schema.org', '@type': 'VideoObject', '@id': `${s.base}/gameplay.html#video`, name: 'Sawari gameplay video', description: p.description, thumbnailUrl: `${s.base}/promo/poster.jpg`, uploadDate: `${VIDEO_DAY}T08:00:00Z`, duration: 'PT45S', contentUrl: `${s.base}/promo/sawari-promo.mp4` }] : []),
  ];
  const related = (p.related ?? []).map((f) => {
    const q = PAGES.find((x) => x.file === f);
    if (!q) throw new Error(`${p.file}: no page ${f}`);
    return q;
  });
  const image = s.base + social(p);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(p.title)}</title>
  <meta name="description" content="${esc(p.description)}" />
  <meta name="robots" content="${p.noindex ? 'noindex' : 'index, follow, max-image-preview:large'}" />
  ${p.noindex ? '' : `<link rel="canonical" href="${s.base}/${p.file}" />
  <meta property="og:url" content="${s.base}/${p.file}" />
  <meta property="og:title" content="${esc(p.title)}" />
  <meta property="og:description" content="${esc(p.description)}" />
  <meta property="og:type" content="${p.kind === 'article' ? 'article' : 'website'}" />
  <meta property="og:site_name" content="Sawari" />
  <meta property="og:image" content="${image}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  ${p.kind === 'article' ? `<meta property="article:published_time" content="${p.published}" />
  <meta property="article:modified_time" content="${p.updated}" />
  ` : ''}<meta name="author" content="${AUTHOR}" />
  <meta name="twitter:card" content="summary_large_image" />`}
  ${accountMeta(s)}
  <meta name="theme-color" content="#0b0d11" />
  ${iconLinks()}
  <link rel="stylesheet" href="/site.css" />
${ld.map((o) => `  <script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n')}
  ${tagHead('', s.base)}
</head>
<body>
  ${TAG_BODY}
  ${header(`/${p.file}`)}
  ${p.noindex ? '' : `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map(([name, href], i) => (i < crumbs.length - 1 ? `<a href="${href}">${esc(name)}</a>` : `<span aria-current="page">${esc(name)}</span>`)).join(' › ')}</nav>`}
  <main id="text">
    <h1>${esc(p.h1)}</h1>
    ${p.kind === 'article' ? `<p class="meta">By <a href="/about.html">${AUTHOR}</a> · Last updated <time datetime="${p.updated}">${day(p.updated)}</time></p>` : ''}
    ${p.answer ? `<p class="answer">${p.answer}</p>` : ''}
${body}
${related.length ? `<section class="related"><h2>Read on</h2>${cards(related)}</section>` : ''}
  </main>
  ${ad(s, p.kind === 'article' && words(body) > 400)}
  ${footer()}
</body>
</html>
`;
}

/** The text of a page for programs that read rather than render: headings, lists and tables as Markdown. */
function plainText(html: string, base: string): string {
  return html
    .replace(/<video[\s\S]*?<\/video>/g, '')
    .replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, '')
    .replace(/<a [^>]*href="(\/?[^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href: string, label: string) => `[${strip(label)}](${href.startsWith('/') ? base + href : href})`)
    .replace(/<tr>([\s\S]*?)<\/tr>/g, (_, row: string) => `\n| ${[...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => c[1]).join(' | ')} |`)
    .replace(/<\/thead>/g, (_, at: number, all: string) => `\n|${' --- |'.repeat((all.slice(0, at).split('\n').at(-1)!.match(/ \| /g)?.length ?? 0) + 1)}`)
    .replace(/<h2[^>]*>/g, '\n\n### ').replace(/<h3[^>]*>/g, '\n\n#### ').replace(/<li>/g, '\n- ').replace(/<(p|ul|ol|table|figcaption)[^>]*>/g, '\n\n')
    .replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function renderSite(s: SiteSettings): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of PAGES) out.set(p.file, layout(p, s));
  const open = PAGES.filter((p) => !p.noindex);
  const picture = (src: string) => `\n    <image:image><image:loc>${s.base}${src}</image:loc></image:image>`;
  const video = PAGES.find((p) => p.file === 'gameplay.html')!;
  const film = `\n    <video:video><video:thumbnail_loc>${s.base}/promo/poster.jpg</video:thumbnail_loc><video:title>${esc(video.h1)}</video:title><video:description>${esc(video.description)}</video:description><video:content_loc>${s.base}/promo/sawari-promo.mp4</video:content_loc><video:duration>45</video:duration><video:publication_date>${VIDEO_DAY}</video:publication_date></video:video>`;
  const url = (loc: string, mod: string, more = '') => `  <url>\n    <loc>${s.base}${loc}</loc>\n    <lastmod>${mod}</lastmod>${more}\n  </url>`;
  const latest = PAGES.map((p) => p.updated).sort().at(-1)!;
  const pictures = (p: Page) => [...new Set([...bodyOf(p, s).matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]))].map(picture).join('');
  out.set('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n${[url('/', latest, HOME_PICTURES.map((p) => picture(`/assets/site/home-${p}.webp`)).join('')), url('/play', latest, picture('/social-preview.jpg')), ...open.map((p) => url(`/${p.file}`, p.updated, pictures(p) + (p === video ? film : '')))].join('\n')}\n</urlset>\n`);
  const facts = fs.readFileSync(path.join(here, 'site/llms.txt'), 'utf8')
    .replace('{{summary}}', SUMMARY)
    .replace('{{vehicles}}', byPrice.map((v, i) => `${i + 1}. **${v.name}**: ${v.topSpeedKmh} km/h, fare ×${v.baseFareMultiplier.toFixed(2)}, ${SEATS[v.id]} seats, level ${v.unlockLevel}, ${v.price ? `${n(v.price)} credits` : 'free'}`).join('\n'))
    .replace('{{cities}}', GLOBAL_CITIES.map((c) => {
      const f = cityFacts(c.id);
      return `- **${c.name}** (${c.country}): traffic on the ${c.drivingSide}, ${(f.total / 1000).toFixed(1)} km of streets, ${Math.round((f.oneWay / f.total) * 100)} % one-way, ${f.signals} signals, prices in ${c.currencyCode}`;
    }).join('\n'))
    .replace('{{updated}}', day(latest))
    .replaceAll('__SAWARI_BASE__', s.base).replaceAll('__SAWARI_EMAIL__', s.email);
  out.set('llms.txt', facts.replace('{{pages}}', open.map((p) => `- [${p.h1}](${s.base}/${p.file}): ${p.description}`).join('\n')));
  out.set('llms-full.txt', `${facts.replace('{{pages}}', 'The full text of the guides follows below.')}\n${open.filter((p) => !['privacy.html', 'terms.html', 'contact.html', 'guide.html'].includes(p.file)).map((p) => `\n## ${p.h1}\n\n${s.base}/${p.file} · last updated ${day(p.updated)} · by ${AUTHOR}\n\n${p.answer ? `${strip(p.answer)}\n\n` : ''}${plainText(bodyOf(p, s), s.base)}\n`).join('')}`);
  return out;
}

/** The line in ads.txt follows the setting; without one the file in `public` stays as it is. */
export function adsTxt(adsense: string, file: string): string {
  const id = /^ca-(pub-\d{10,20})$/.exec(adsense)?.[1];
  return id ? `google.com, ${id}, DIRECT, f08c47fec0942fa0\n` : file;
}
export { accountMeta, words };
