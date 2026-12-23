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
import { TAG_BODY, TAG_HEAD } from './tagManager';
import { AUTHOR, FAQ, PAGES, type Page } from './pages';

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
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number) => Math.round(v).toLocaleString('en-US');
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

function layout(p: Page, s: SiteSettings): string {
  const raw = fs.readFileSync(path.join(here, 'site/pages', p.file), 'utf8');
  const body = raw.replace(/\{\{(\w+)(?::(\w+))?\}\}/g, (_, name: string, arg = '') => {
    if (!PARTS[name]) throw new Error(`${p.file}: unknown part ${name}`);
    return PARTS[name](arg);
  }).replaceAll('__SAWARI_EMAIL__', s.email);
  const parent = PAGES.find((q) => q.file === p.parent);
  const crumbs: [string, string][] = [['Sawari', '/'], ...(parent ? [[parent.name, `/${parent.file}`] as [string, string]] : []), [p.name, `/${p.file}`]];
  const ld: object[] = p.noindex ? [] : [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: s.base + href })) },
    ...(p.kind === 'article' ? [{ '@context': 'https://schema.org', '@type': 'Article', headline: p.h1, description: p.description, image: s.base + (p.image ?? '/social-preview.jpg'), datePublished: p.published, dateModified: p.updated, author: { '@type': 'Person', name: AUTHOR, url: `${s.base}/about.html` }, publisher: { '@type': 'Organization', name: 'Sawari', logo: { '@type': 'ImageObject', url: `${s.base}/pwa-512x512.png` } }, mainEntityOfPage: `${s.base}/${p.file}` }] : []),
    ...(p.file === 'faq.html' ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '').replaceAll('__SAWARI_EMAIL__', s.email) } })) }] : []),
    ...(p.file === 'contact.html' ? [{ '@context': 'https://schema.org', '@type': 'ContactPage', name: p.h1, url: `${s.base}/${p.file}`, mainEntity: { '@type': 'Organization', name: 'Sawari', email: s.email, url: `${s.base}/` } }] : []),
    ...(p.file === 'gameplay.html' ? [{ '@context': 'https://schema.org', '@type': 'VideoObject', name: 'Sawari gameplay video', description: p.description, thumbnailUrl: `${s.base}/promo/poster.jpg`, uploadDate: '2026-12-23T12:00:00Z', duration: 'PT53S', contentUrl: `${s.base}/promo/sawari-promo.mp4` }] : []),
  ];
  const related = (p.related ?? []).map((f) => {
    const q = PAGES.find((x) => x.file === f);
    if (!q) throw new Error(`${p.file}: no page ${f}`);
    return q;
  });
  const image = s.base + (p.image ?? '/social-preview.jpg');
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
  <meta name="twitter:card" content="summary_large_image" />`}
  ${accountMeta(s)}
  <meta name="theme-color" content="#0b0d11" />
  <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
  <link rel="icon" type="image/png" href="/icon-96.png" sizes="96x96" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="stylesheet" href="/site.css" />
${ld.map((o) => `  <script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n')}
  ${TAG_HEAD}
</head>
<body>
  ${TAG_BODY}
  <a class="skip" href="#text">To the text</a>
  <header class="top">
    <a class="brand" href="/">SAWARI</a>
    <nav aria-label="Main">${MENU.map(([href, label]) => `<a href="${href}"${href === `/${p.file}` ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <a class="cta" href="/">Play now</a>
  </header>
  ${p.noindex ? '' : `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map(([name, href], i) => (i < crumbs.length - 1 ? `<a href="${href}">${esc(name)}</a>` : `<span aria-current="page">${esc(name)}</span>`)).join(' › ')}</nav>`}
  <main id="text">
    <h1>${esc(p.h1)}</h1>
    ${p.kind === 'article' ? `<p class="meta">By <a href="/about.html">${AUTHOR}</a> · ${p.updated === p.published ? `<time datetime="${p.published}">${day(p.published)}</time>` : `<time datetime="${p.published}">${day(p.published)}</time>, updated <time datetime="${p.updated}">${day(p.updated)}</time>`}</p>` : ''}
${body.trim()}
${related.length ? `<section class="related"><h2>Read on</h2>${cards(related)}</section>` : ''}
  </main>
  ${ad(s, p.kind === 'article' && words(body) > 500)}
  <footer class="foot">
    <nav aria-label="All pages">
      <div><strong>Cities</strong>${PAGES.filter((q) => q.city).map((q) => `<a href="/${q.file}">${esc(q.name)}</a>`).join('')}</div>
      <div><strong>Guide</strong>${PAGES.filter((q) => q.section === 'guide' && !q.city).map((q) => `<a href="/${q.file}">${esc(q.name)}</a>`).join('')}</div>
      <div><strong>Sawari</strong>${PAGES.filter((q) => q.section === 'about').map((q) => `<a href="/${q.file}">${esc(q.name)}</a>`).join('')}</div>
    </nav>
    <p>© 2026 ${AUTHOR}. Map data © <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer">OpenStreetMap contributors</a> and <a href="https://overturemaps.org" rel="noopener noreferrer">Overture Maps Foundation</a>.</p>
  </footer>
</body>
</html>
`;
}

export function renderSite(s: SiteSettings): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of PAGES) out.set(p.file, layout(p, s));
  const url = (loc: string, mod: string) => `  <url>\n    <loc>${s.base}${loc}</loc>\n    <lastmod>${mod}</lastmod>\n  </url>`;
  const latest = PAGES.map((p) => p.updated).sort().at(-1)!;
  out.set('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[url('/', latest), ...PAGES.filter((p) => !p.noindex).map((p) => url(`/${p.file}`, p.updated))].join('\n')}\n</urlset>\n`);
  return out;
}

/** The line in ads.txt follows the setting; without one the file in `public` stays as it is. */
export function adsTxt(adsense: string, file: string): string {
  const id = /^ca-(pub-\d{10,20})$/.exec(adsense)?.[1];
  return id ? `google.com, ${id}, DIRECT, f08c47fec0942fa0\n` : file;
}
export { accountMeta, words };
