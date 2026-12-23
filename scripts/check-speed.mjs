#!/usr/bin/env node
/**
 * First paint, largest paint, layout shifts and weight of the start page and the guides on an
 * imitated phone: slow 4G (1.6 Mbit/s, 150 ms) and a processor four times slower than this one.
 * Usage: node scripts/check-speed.mjs <url of a running build that compresses like a server>
 */
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2].replace(/\/$/, '');
const browser = await chromium.launch();
let bad = 0;
for (const path of ['/', '/tuk-tuk.html', '/city-new-york.html', '/vehicles.html', '/taxi-rules.html']) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 94000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let bytes = 0;
  const scripts = [];
  cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
  page.on('request', (r) => r.resourceType() === 'script' && r.url().startsWith(url) && scripts.push(r.url()));
  await page.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__lcp = [Math.round(e.startTime), e.element?.className || e.element?.tagName]))).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__cls += e.hadRecentInput ? 0 : e.value))).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(url + path, { waitUntil: 'commit' });
  await page.waitForTimeout(path === '/' ? 12000 : 5000);
  const m = await page.evaluate(() => ({ fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? NaN), lcp: window.__lcp, cls: +window.__cls.toFixed(3) }));
  const ok = m.fcp <= 2500 && m.lcp?.[0] <= 4000 && m.cls < 0.1 && (path === '/' || !scripts.length);
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', path, `first paint ${m.fcp} ms, largest ${m.lcp}, shifts ${m.cls}, ${(bytes / 1024).toFixed(0)} KB in finished files, own scripts ${scripts.length}`);
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
