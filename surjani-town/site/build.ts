import fs from 'node:fs';
import path from 'node:path';
import { FACTS } from './facts.ts';
import { AUTHOR, FAQ, LINKS, PAGES, UPDATED, type Page } from './pages.ts';

/**
 * SITE_URL   address without a slash at the end, once it is known: canonicals, share pictures and sitemap need it
 * SITE_EMAIL shown on the contact page
 * SITE_INDEX "1" lets search engines in. Until then every page and header says noindex
 * SITE_ADS   publisher id "pub-...", for ads.txt only; no advertisement is built in
 */
const env = process.env;
const BASE = /^https:\/\/[^/]+$/.test(env.SITE_URL ?? '') ? env.SITE_URL! : '', OPEN = env.SITE_INDEX === '1' && BASE !== '';
const esc = (s: string) => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const plain = (s: string) => s.replace(/<\/(h\d|p|li|tr|table)>/g, '\n').replace(/<\/(td|th)>/g, ' | ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

const CSS = `
@font-face{font-family:Anton;src:url(/site/anton.woff2) format("woff2");font-display:optional}
@font-face{font-family:Rubik;src:url(/site/rubik.woff2) format("woff2");font-weight:300 900;font-display:optional}
@font-face{font-family:Fall;src:local("Arial");size-adjust:104%}
:root{--soot:#1c1210;--earth:#2a1a17;--cream:#fff1d6;--soft:#d9c6aa;--amber:#ffb52e;--red:#c8402b;--teal:#2fb3a0;--pad:clamp(18px,5vw,72px)}
*{box-sizing:border-box}html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--soot);color:var(--cream);font:400 clamp(1.02rem,.96rem + .3vw,1.16rem)/1.65 Rubik,Fall,sans-serif}
a{color:var(--amber);text-underline-offset:.2em}a:hover{color:var(--cream)}:focus-visible{outline:3px solid var(--teal);outline-offset:3px}
h1,h2,h3{font-family:Anton,Impact,sans-serif;font-weight:400;line-height:1.08;text-wrap:balance;margin:0}
h1{font-size:clamp(2.6rem,8vw,6rem);text-transform:uppercase}h2{font-size:clamp(1.5rem,3.4vw,2.4rem);margin:1.9em 0 .5em}
img{max-width:100%;height:auto;display:block}p,ul,ol{margin:.6em 0;max-width:66ch}li{margin:.35em 0}
.skip{position:absolute;left:-99em}.skip:focus{left:8px;top:8px;z-index:9;background:var(--amber);color:var(--soot);padding:12px}
.top{display:flex;align-items:center;gap:8px 26px;flex-wrap:wrap;padding:12px var(--pad);background:var(--soot)}
.brand{font:400 1.5rem/1 Anton,sans-serif;text-transform:uppercase;color:var(--cream);text-decoration:none;margin-right:auto;padding:10px 0}.brand b{color:var(--amber);font-weight:400}
.top nav{display:flex;flex-wrap:wrap;gap:0 20px}.top nav a{color:var(--soft);text-decoration:none;padding:11px 0;font-size:1rem}.top nav a:hover,.top nav a[aria-current]{color:var(--amber)}
.go{display:inline-block;font:400 1.15rem/1 Anton,sans-serif;text-transform:uppercase;letter-spacing:.02em;background:var(--amber);color:var(--soot);text-decoration:none;padding:15px 34px 15px 22px;clip-path:polygon(0 0,100% 0,calc(100% - 14px) 50%,100% 100%,0 100%)}
.go:hover{background:var(--cream);color:var(--soot)}.go.big{font-size:clamp(1.5rem,4vw,2.2rem);padding:20px 52px 20px 30px}
.hero{position:relative;min-height:min(86vh,900px);display:flex;flex-direction:column;justify-content:flex-end;padding:var(--pad);isolation:isolate;overflow:hidden}
.hero>picture img,.hero video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}.hero video{z-index:-1}
.hero::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(20deg,rgb(28 18 16/.94) 8%,rgb(28 18 16/.62) 42%,rgb(28 18 16/0) 72%)}
.hero h1{font-size:clamp(3.6rem,15vw,10rem);line-height:.92}.hero h1 span{display:block;color:var(--amber)}.hero p{font-size:clamp(1.1rem,2vw,1.4rem);max-width:36ch}
.hero .go{margin-top:14px;align-self:flex-start}.stop{position:absolute;right:16px;bottom:16px;min-width:48px;min-height:44px;background:rgb(28 18 16/.8);color:var(--cream);border:1px solid var(--soft);font:inherit;font-size:.95rem;padding:0 14px}
main section{padding:clamp(40px,8vw,110px) var(--pad)}main section>h2:first-child{margin-top:0;font-size:clamp(2rem,5.4vw,4rem);text-transform:uppercase}
.dark{background:var(--earth)}.pair{display:grid;gap:clamp(20px,5vw,72px);align-items:center}
.wide{padding:0!important;position:relative}.wide img{width:100%;max-height:92vh;object-fit:cover}.wide p{margin:0;max-width:none;padding:14px var(--pad);color:var(--soft)}
.count{display:flex;flex-wrap:wrap;gap:22px 56px;margin:28px 0}.count div{font:400 clamp(2.2rem,6vw,4.2rem)/1 Anton,sans-serif;color:var(--amber)}.count span{display:block;font:400 1rem/1.4 Rubik,Fall,sans-serif;color:var(--soft);margin-top:8px}
.maker{display:grid;gap:22px;justify-items:start}.maker img{width:200px;border:6px solid var(--amber)}
.page{padding:clamp(28px,5vw,70px) var(--pad) 90px;max-width:1080px}.page h1{color:var(--cream)}.crumb{font-size:.98rem;color:var(--soft);margin:0 0 18px}.answer{font-size:clamp(1.15rem,2.2vw,1.45rem);line-height:1.5;border-left:7px solid var(--red);padding-left:18px;margin:22px 0;max-width:56ch}.page>picture img{margin:30px 0;width:100%}
.roll{overflow-x:auto;margin:18px 0}table{border-collapse:collapse;min-width:min(100%,520px)}th,td{text-align:left;vertical-align:top;padding:11px 22px 11px 0;border-bottom:1px solid #5a4038}thead th{color:var(--amber);font-weight:600}tbody th{font-weight:600}
footer{background:#120b0a;padding:44px var(--pad) 60px;color:var(--soft)}footer ul{list-style:none;padding:0;margin:0 0 26px;max-width:none;display:flex;flex-wrap:wrap;gap:0 28px}footer li{margin:0}footer li a{display:inline-block;padding:11px 0;color:var(--cream)}footer p{font-size:.98rem;max-width:80ch}
@media(max-width:859px){.top{flex-wrap:nowrap;gap:10px;position:relative;z-index:5}.top .all{display:none}.top .go,.brand{white-space:nowrap}.top .go{font-size:1rem;padding:14px 22px 14px 12px}.brand{font-size:clamp(1.05rem,5vw,1.5rem);line-height:44px;padding:0}.hero{min-height:calc(100svh - 72px);padding-bottom:24px}}@media(max-width:859px) and (min-height:761px){.hero{min-height:690px;max-height:calc(100svh - 72px)}}@media(max-height:600px){.hero h1{font-size:min(21vw,max(3rem,17vh))}.hero p{font-size:1.02rem}.hero{padding-top:20px}}@media(min-width:860px){.more{display:none}}.more summary{list-style:none;cursor:pointer;min-height:44px;display:flex;align-items:center;padding:0 12px;color:var(--cream);font-weight:600;border:1px solid #5a4038}.more summary::-webkit-details-marker{display:none}.more nav{position:absolute;left:0;right:0;top:100%;background:var(--soot);padding:8px var(--pad) 20px;display:grid;border-top:4px solid var(--amber)}.more nav a{font-size:1.15rem!important;color:var(--cream)!important}@media(min-width:860px){.pair{grid-template-columns:1fr 1fr}.pair.flip>:first-child{order:2}.maker{grid-template-columns:200px 1fr}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
`.replace(/\n/g, '');

const media = (n: string, alt: string, sizes = '100vw', eager = false, wide = 1600, small = 800, h = 900) =>
  `<picture><img src="/site/${n}-${wide}.webp" srcset="/site/${n}-${small}.webp ${small}w, /site/${n}-${wide}.webp ${wide}w" sizes="${sizes}" width="${wide}" height="${h}" alt="${esc(alt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"'}></picture>`;
const shape: Record<string, [number, number, number]> = { vehicles: [1240, 620, 520], phone: [1600, 800, 739] };
const picture = (n: string, alt: string, sizes?: string) => media(n, alt, sizes, false, ...(shape[n] ?? [1600, 800, 900]));

const person = { '@type': 'Person', '@id': `${BASE}/about/#maker`, name: AUTHOR, ...(BASE && { url: `${BASE}/about/`, image: `${BASE}/site/maker.webp` }), sameAs: LINKS.map(([, h]) => h) };
const ld = (o: object[]) => o.map((x) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...x }).replace(/</g, '\\u003c')}</script>`).join('');

function shell(p: { path: string; title: string; about: string; main: string; data: object[] }): string {
  const url = `${BASE}/${p.path ? `${p.path}/` : ''}`, main = ['how-to-play', 'sectors', 'vehicles', 'phones-and-offline', 'about'];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.title)}</title><meta name="description" content="${esc(p.about)}">${OPEN ? '' : '<meta name="robots" content="noindex">'}
${BASE ? `<link rel="canonical" href="${url}"><meta property="og:url" content="${url}"><meta property="og:image" content="${BASE}/site/share.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">` : ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="Surjani Town"><meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.about)}"><meta name="theme-color" content="#1c1210"><link rel="icon" href="/play/icon-192.png"><link rel="preload" href="/site/anton.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/site/rubik.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style>${ld(p.data)}</head><body><a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="brand" href="/">Surjani <b>Town</b></a><details class="more"><summary>Menu</summary><nav aria-label="Main, on small screens">${main.map((m) => `<a href="/${m}/">${PAGES.find((q) => q.path === m)!.name}</a>`).join('')}</nav></details><nav class="all" aria-label="Main">${main.map((m) => `<a href="/${m}/"${m === p.path ? ' aria-current="page"' : ''}>${PAGES.find((q) => q.path === m)!.name}</a>`).join('')}</nav><a class="go" href="/play/">Play now</a></header>
<main id="main">${p.main}</main>
<footer><nav aria-label="All pages"><ul>${PAGES.map((q) => `<li><a href="/${q.path}/">${q.name}</a></li>`).join('')}</ul></nav><p>© 2026 ${AUTHOR}. Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, through Overture Maps. Buildings: Google Open Buildings, CC BY 4.0.</p></footer></body></html>`;
}

function home(film: boolean): string {
  const some = [0, 2, 3, 5, 6].map((i) => FAQ[i]);
  return shell({ path: '', title: 'Surjani Town: walk and drive a real Karachi street plan', about: 'A free browser game on the real street plan of Surjani Town, Karachi. Walk the lanes, borrow a motorcycle or rickshaw, play offline. No account.',
    data: [{ '@type': 'VideoGame', name: 'Surjani Town', description: 'A free browser game on the real street plan of Surjani Town, Karachi.', genre: 'Open world', gamePlatform: 'Web browser', applicationCategory: 'Game', operatingSystem: 'Any', inLanguage: 'en', isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, ...(BASE && { url: `${BASE}/`, image: `${BASE}/site/share.jpg` }), author: person },
      ...(film && BASE ? [{ '@type': 'VideoObject', name: 'Surjani Town: walking and riding through Sector 1', description: 'Scenes recorded from the running game.', thumbnailUrl: `${BASE}/site/share.jpg`, uploadDate: UPDATED, contentUrl: `${BASE}/site/film.mp4` }] : [])],
    main: `<div class="hero">${media('hero', 'Bazaar street in Surjani Town with stalls, tarpaulins, a green van and overhead wires', '100vw', true)}<h1>Surjani<span>Town</span></h1><p>A free browser game on the real street plan of a Karachi township. Walk its lanes, borrow a motorcycle, get lost.</p><a class="go big" href="/play/">Play now</a>${film ? '<button class="stop" id="film" type="button" hidden>Pause film</button>' : ''}</div>
<section class="pair"><div><h2>Walk in, ride off</h2><p>You start in the bazaar. Sellers stand behind fruit and sacks of pulses, motorcycles are parked in rows, wires hang over the street.</p><p>Every parked vehicle can be borrowed: motorcycle, rickshaw, hatchback, van. In lanes three metres wide you will soon know which one you want.</p><p><a href="/how-to-play/">How to play</a> · <a href="/controls/">Controls</a></p></div>${picture('play', 'The player from behind beside vegetable stalls, with the round map in the corner', '(min-width:860px) 46vw, 92vw')}</section>
<section class="dark"><h2>Sector 1 is open</h2><div class="count"><div>${FACTS.km} km<span>of streets</span></div><div>${FACTS.houses}<span>house plots</span></div><div>${FACTS.area} km²<span>without a loading screen</span></div></div><p>Sectors 2 to 16 are planned and will open one after the other. They are not playable yet. <a href="/sectors/">State of the sectors</a></p></section>
<section class="wide">${picture('roofs', 'Flat roofs with blue water tanks, the bazaar street below')}<p>Roofs of Sector 1, seen from the camera of the game</p></section>
<section class="pair flip"><div><h2>Four vehicles, many plinths</h2><p>The motorcycle fits almost everywhere. The hatchback is the fastest. The van teaches patience. People step aside for the horn, and nobody can be run over.</p><p><a href="/vehicles/">Compare the vehicles</a></p></div>${picture('vehicles', 'Motorcycle, rickshaw, hatchback and van side by side', '(min-width:860px) 46vw, 92vw')}</section>
<section class="wide">${picture('evening', 'Evening light on a market street with walkers and a green van')}<p>A day in the town lasts 48 minutes</p></section>
<section class="pair"><div><h2>On a phone, without a network</h2><p>Two thumbs are enough. After the first visit the game is on your device, about 12 MB, and starts without internet.</p><p><a href="/phones-and-offline/">Install it and play offline</a></p></div>${picture('phone', 'The game on a phone held sideways', '(min-width:860px) 46vw, 92vw')}</section>
<section class="dark pair flip"><div><h2>Made from real map data</h2><p>The streets come from OpenStreetMap, the houses from Google Open Buildings. What nobody has recorded, the colour of a gate or the pattern of a wall, is imagined.</p><p><a href="/making-of/">How the map became a street</a></p></div>${picture('lane', 'Paved lane between houses with plinths, ramps and metal gates', '(min-width:860px) 46vw, 92vw')}</section>
<section><h2>Who makes it</h2><div class="maker"><img src="/site/maker.webp" width="400" height="400" loading="lazy" alt="${AUTHOR}"><div><p><b>${AUTHOR}</b>, web and app developer working with React, Next.js, Node.js, Express and Firebase, and the maker of the taxi game <a href="https://www.playsawari.online/">Sawari</a>.</p><p><a href="/about/">About the game and its maker</a></p></div></div></section>
<section class="dark"><h2>Questions</h2>${some.map(([q, a]) => `<h3>${q}</h3><p>${a}</p>`).join('')}<p><a href="/faq/">All questions</a></p><p style="margin-top:36px"><a class="go big" href="/play/">Play now</a></p></section>
${film ? `<script>(()=>{const c=navigator.connection,b=document.getElementById('film');if(matchMedia('(prefers-reduced-motion:reduce)').matches||c&&(c.saveData||/2g|3g/.test(c.effectiveType)))return;addEventListener('load',()=>setTimeout(()=>{const v=document.createElement('video');v.muted=v.loop=v.playsInline=true;v.setAttribute('aria-hidden','true');for(const[t,s]of[['webm','/site/film.webm'],['mp4','/site/film.mp4']]){const e=document.createElement('source');e.src=s;e.type='video/'+t;v.append(e)}v.addEventListener('playing',()=>{b.hidden=false},{once:true});b.onclick=()=>{v.paused?v.play():v.pause();b.textContent=v.paused?'Play film':'Pause film'};b.before(v);v.play().catch(()=>v.remove())},1500))})()</script>` : ''}` });
}

function page(p: Page): string {
  const contact = env.SITE_EMAIL ? `Write to <a href="mailto:${esc(env.SITE_EMAIL)}">${esc(env.SITE_EMAIL)}</a>.` : 'Write through the <a href="https://www.playsawari.online/contact.html">contact page of Sawari, the other game by the same maker</a>.';
  const answer = p.answer.replace('{{contact}}', contact);
  return shell({ ...p, title: `${p.title}${p.title.includes('Surjani') ? '' : ' | Surjani Town'}`,
    data: [{ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Surjani Town', ...(BASE && { item: `${BASE}/` }) }, { '@type': 'ListItem', position: 2, name: p.name, ...(BASE && { item: `${BASE}/${p.path}/` }) }] },
      ...(p.path === 'faq' ? [{ '@type': 'FAQPage', mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plain(a) } })) }] : []), ...(p.path === 'about' ? [person] : [])],
    main: `<article class="page"><p class="crumb"><a href="/">Surjani Town</a> / ${p.name}</p><h1>${p.h1}</h1><p class="answer">${answer}</p>${p.picture ? picture(p.picture, p.alt!, '(min-width:1080px) 980px, 92vw') : ''}${p.body}<p style="margin-top:52px"><a class="go big" href="/play/">Play now</a></p></article>` });
}

export function buildSite(out: string): void {
  const here = import.meta.dirname, root = path.dirname(here), put = (f: string, s: string) => { fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true }); fs.writeFileSync(path.join(out, f), s); };
  fs.cpSync(path.join(here, 'media'), path.join(out, 'site'), { recursive: true });
  fs.copyFileSync(path.join(root, 'node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2'), path.join(out, 'site/anton.woff2'));
  fs.copyFileSync(path.join(root, 'node_modules/@fontsource-variable/rubik/files/rubik-latin-wght-normal.woff2'), path.join(out, 'site/rubik.woff2'));
  put('index.html', home(fs.existsSync(path.join(here, 'media/film.mp4'))));
  for (const p of PAGES) put(`${p.path}/index.html`, page(p));
  put('404.html', shell({ path: '404', title: 'Wrong turn | Surjani Town', about: 'This address leads nowhere.', data: [], main: '<article class="page"><h1>Wrong turn</h1><p class="answer">This lane does not exist. The bazaar is that way.</p><p><a class="go big" href="/play/">Play now</a></p><p><a href="/">To the home page</a></p></article>' }).replace(/<link rel="canonical"[^>]*>/, '').replace(/<meta name="robots"[^>]*>|(?=<style>)/, (m) => m || '<meta name="robots" content="noindex">'));
  // Robots may read the pages in any case: a noindex can only be obeyed by those who are let in
  put('robots.txt', `User-agent: *\nAllow: /\nDisallow: /packs/\n${OPEN ? `\nSitemap: ${BASE}/sitemap.xml\n` : ''}`);
  if (OPEN) put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...PAGES.map((p) => `${p.path}/`)].map((u) => `<url><loc>${BASE}/${u}</loc><lastmod>${UPDATED}</lastmod></url>`).join('\n')}\n</urlset>\n`);
  put('llms.txt', `# Surjani Town\n\n> A free browser game on the real street plan of Surjani Town, Karachi, made by ${AUTHOR}. Sector 1 is playable; six story jobs, side jobs and three stars in it, progress is saved on the device.\n\n${PAGES.map((p) => `- [${p.name}](${BASE}/${p.path}/): ${p.about}`).join('\n')}\n\nThe text of the main pages:\n${PAGES.filter((p) => !['privacy', 'terms', 'contact'].includes(p.path)).map((p) => `\n## ${p.h1}\n\n${plain(p.answer)}\n\n${plain(p.body)}`).join('\n')}\n`);
  if (/^pub-\d+$/.test(env.SITE_ADS ?? '')) put('ads.txt', `google.com, ${env.SITE_ADS}, DIRECT, f08c47fec0942fa0\n`);
  if (OPEN) { const h = path.join(out, '_headers'); fs.writeFileSync(h, fs.readFileSync(h, 'utf8').replace(/^\s*X-Robots-Tag:.*\n/m, '')); }
}
