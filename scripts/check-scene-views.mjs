#!/usr/bin/env node
/**
 * Tries the camera of the boarding and paying scenes at many stops of every city and
 * counts views in which a wall, the taxi or a post hides the passenger.
 *
 * Usage: node scripts/check-scene-views.mjs <url of a running build>. Needs playwright.
 */
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let bad = 0;
await Promise.all(['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile'].map(async (city) => {
  const page = await browser.newPage();
  await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
  // The places are looked at, not the cars that happen to stand there
  await page.addInitScript(() => localStorage.setItem('sawari_settings_v1', JSON.stringify({ trafficDensity: 0 })));
  await page.goto(`${process.argv[2]}?debug=1&city=${city}`);
  await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'title', null, { timeout: 90000 });
  const result = await page.evaluate(() => {
    const e = window.__sawariEngine;
    e.stopSoftwareGlLoop?.();
    const stops = new Map();
    const nodes = [...e.roadGraph.nodesById.values()];
    // Real ride offers, asked for from all over the map
    for (let i = 0; i < 400; i++) {
      const node = nodes[(i * 7) % nodes.length];
      for (const job of e.jobs.generateOffers(e.roadGraph, node.x, node.z, 3)) {
        for (const k of ['pickup', 'dropoff']) stops.set(`${Math.round(job[`${k}X`])},${Math.round(job[`${k}Z`])},${job[`${k}HeadingRad`].toFixed(1)}`, { x: job[`${k}X`], z: job[`${k}Z`], headingRad: job[`${k}HeadingRad`] });
      }
    }
    const { targets, spots, car } = e.sceneStage('kerb');
    const out = { stops: stops.size, free: 0, posts: 0, taxi: 0, wall: 0 };
    for (const s of stops.values()) {
      const { hidden } = e.findSceneView({ ...s, targets, spots, car });
      out[hidden === 0 ? 'free' : hidden >= 1000 ? 'wall' : hidden >= 300 ? 'taxi' : 'posts']++;
    }
    return out;
  });
  bad += result.wall + result.taxi;
  console.log(city, JSON.stringify(result));
  await page.close();
}));
await browser.close();
process.exit(bad ? 1 : 0);
