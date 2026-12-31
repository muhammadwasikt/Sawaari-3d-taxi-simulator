#!/usr/bin/env node
/** Writes the cabin measurements of the vehicles a player can drive, for the view from the driver's seat. */
import fs from 'node:fs';
import { CLASSES } from './cars/classes.mjs';
import { curve } from './cars/mesh.mjs';
import { wipersOf } from './cars/wipers.mjs';
import { cushionOf, floorOf } from './cars/parts.mjs';

const round = (v) => Math.round(v * 1000) / 1000;
const FILE = new URL('../src/3d/vehicles/cabins.json', import.meta.url);
const out = {};
// The rickshaw comes from Blender: its numbers are measured on the model and stay as they are
const { tuk_tuk } = JSON.parse(fs.readFileSync(FILE, 'utf8'));
for (const id of ['hatchback', 'sedan', 'taxi_modern', 'suv', 'van', 'pickup', 'jeep_4x4', 'sport_coupe', 'tuk_tuk', 'police_sedan', 'ambulance', 'ambulance_box']) {
  if (id === 'tuk_tuk') {
    out[id] = tuk_tuk;
    continue;
  }
  const c = CLASSES[id];
  const g = c.cabin;
  const top = curve(c.top);
  out[id] = {
    base: round(g.base), cowl: round(g.cowl), header: round(g.header), rearHeader: round(g.rearHeader), rearBase: round(g.rearBase),
    baseHalf: round(g.baseHalf), roofHalf: round(g.roofHalf), roofFront: round(curve(g.roof)(1)), roof: round(Math.max(...g.roof.map((p) => p[1]))),
    bonnet: round(top(g.cowl / (c.length / 2))), doorFront: round(c.door.front), pillar: round(c.door.split),
    floor: round(floorOf(c) + 0.02), seatX: c.rickshaw ? 0 : round(g.baseHalf * 0.43), seatY: round(c.seatY), ...(CLASSES[`${id}_hd`] ? { cushion: round(cushionOf(c)) } : {}), seats: c.seats.map(round), wheelY: round(c.wheelY),
  };
  const w = wipersOf(out[id], id === 'tuk_tuk');
  console.log(id, 'wiped', (w.glass * 100).toFixed(1), 'before the driver', (w.eyes * 100).toFixed(1));
  const flat = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)]));
  out[id].wipers = { low: round(w.low), top: round(w.top), high: round(w.high), blades: w.blades.map(flat) };
}
fs.writeFileSync(FILE, `${JSON.stringify(out, null, 2)}\n`);
