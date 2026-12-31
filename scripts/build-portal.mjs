#!/usr/bin/env node
/**
 * Builds the game for portals such as itch.io: one folder and one ZIP with index.html at the top
 * and relative paths. No service worker, no ads, no install button, no guides; links to them open
 * the site in a new tab. Tag Manager is there as on the site, with the portal's name beside it.
 *
 * Usage: [PORTAL_NAME=itch.io] npm run build:portal        Result: dist-portal/ and sawari-portal.zip
 *
 * PORTAL_NAME=crazygames npm run build:portal              Result: dist-crazygames/ and sawari-crazygames.zip
 * That portal allows no link and no request out of the game: no Tag Manager, no feedback form, no address of the site.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const portal = process.env.PORTAL_NAME || 'itch.io';
const closed = portal === 'crazygames';
const out = closed ? 'dist-crazygames' : 'dist-portal';
const zip = closed ? 'sawari-crazygames.zip' : 'sawari-portal.zip';
execFileSync('npx', ['vite', 'build', '--mode', 'portal', '--base', './', '--outDir', out, '--emptyOutDir'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_SITE_URL: process.env.VITE_SITE_URL || 'https://www.playsawari.online', VITE_PORTAL_NAME: portal, ...(closed ? { VITE_SITE_URL: 'https://example.com', VITE_SUPPORT_EMAIL: 'nobody@example.com' } : {}) },
});
// What only the site needs
for (const name of ['social', 'promo', 'ads.txt', 'robots.txt', 'social-preview.jpg', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png', 'icon-96.png', 'icon.svg', 'favicon.ico', 'apple-touch-icon.png']) fs.rmSync(path.join(out, name), { recursive: true, force: true });
for (const name of fs.readdirSync(out)) if (/^[0-9a-f]{32}\.txt$/.test(name)) fs.rmSync(path.join(out, name));

// People and cars of `?look=old`, which is only for comparing
for (const name of fs.readdirSync(path.join(out, 'assets/people'))) if (/^(man|woman|medic|officer)[\w]*\.glb$/.test(name)) fs.rmSync(path.join(out, 'assets/people', name));
const models = path.join(out, 'assets/models');
for (const name of fs.readdirSync(models)) if (name.endsWith('_hd.glb')) fs.rmSync(path.join(models, name.replace('_hd', '')), { force: true });

// Of the site's pictures only those of the page for browsers without 3D
const start = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
for (const name of fs.readdirSync(path.join(out, 'assets/site'))) if (!start.includes(`assets/site/${name}"`)) fs.rmSync(path.join(out, 'assets/site', name), { recursive: true });

for (const name of fs.readdirSync(path.join(out, 'icons'))) if (!start.includes(`icons/${name}"`)) fs.rmSync(path.join(out, 'icons', name));

const files = fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
const size = files.reduce((s, f) => s + fs.statSync(f).size, 0);
const faults = [];
if (!fs.existsSync(path.join(out, 'index.html'))) faults.push('index.html is not at the top');
if (files.length >= 1000) faults.push(`${files.length} files; itch.io takes 1,000`);
const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
for (const [, url] of html.matchAll(/(?:src|srcset|href)="(\/[^"]*)"/g)) faults.push(`index.html asks for ${url} at the root`);
if (/adsense|adsbygoogle|manifest\.webmanifest/.test(html)) faults.push('index.html holds something of the site');
if (closed) {
  if (size > 20e6) faults.push(`${(size / 1e6).toFixed(1)} MB; the portal's start page for phones wants at most 20`);
  // Neither the site nor another portal nor anybody who counts
  for (const f of files) if (/\.(html|js|css|json|txt)$/.test(f)) {
    const found = /playsawari|itch\.io|googletagmanager|google-analytics|firestore|firebase|adsbygoogle|gmail\.com|vercel/i.exec(fs.readFileSync(f, 'utf8'));
    if (found) faults.push(`${path.relative(out, f)} names ${found[0]}`);
  }
  if (!files.some((f) => f.endsWith('.js') && fs.readFileSync(f, 'utf8').includes('sdk.crazygames.com/crazygames-sdk-v3.js'))) faults.push('the SDK of the portal is missing');
} else if (html.split('googletagmanager.com/gtm.js').length !== 2 || !html.includes('dataLayer.push({"platform":')) faults.push('Tag Manager is missing, there twice, or without the name of the portal');
// The SDK of one portal is nothing for the others
if (!closed) for (const f of files) if (/\.(html|js|css|json|txt)$/.test(f) && /crazygames/i.test(fs.readFileSync(f, 'utf8'))) faults.push(`${path.relative(out, f)} names CrazyGames`);
if (files.some((f) => /inbox/.test(path.relative(out, f)))) faults.push("the owner's page is in it");
if (files.some((f) => /(^|\/)(sw|workbox[^/]*)\.js$/.test(f))) faults.push('there is a service worker');
if (faults.length) {
  console.error(faults.join('\n'));
  process.exit(1);
}
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-q', '-9', '-r', path.resolve(zip), '.'], { cwd: out });
console.log(`${files.length} files, ${(size / 1e6).toFixed(1)} MB; ${zip} ${(fs.statSync(zip).size / 1e6).toFixed(1)} MB`);
