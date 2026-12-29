#!/usr/bin/env node
/**
 * Puts something under every part of a house that begins above the ground (scripts/lib/carry.mjs) in finished city files.
 * `build-city-data.mjs` does the same for new ones. Afterwards run build-insight.mjs.
 *
 * Usage: node scripts/carry-raised.mjs [city ...]
 */
import fs from 'node:fs';
import { carry } from './lib/carry.mjs';

const only = process.argv.slice(2);
for (const id of ['metro_central', 'london_thames', 'tokyo_shibuya', 'cairo_nile']) {
  if (only.length && !only.includes(id)) continue;
  const at = new URL(`../public/assets/cities/${id}.json`, import.meta.url);
  const file = JSON.parse(fs.readFileSync(at));
  const before = file.buildings.length;
  const { open, ...count } = carry(file);
  fs.writeFileSync(at, JSON.stringify(file));
  console.log(id, JSON.stringify(count), `${file.buildings.length - before} new; still open: ${open.map((b) => `${b[1]} at ${b[3] / 10} m (${b[5][0] / 10}, ${b[5][1] / 10})`).join('; ') || 'none'}`);
}
