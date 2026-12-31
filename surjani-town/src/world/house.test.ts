import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildChunk, dealOut } from './blocks.ts';
import { twins } from './house.ts';
import { readKit } from './kit.ts';
import type { SectorPack } from './pack.ts';

const file = (n: string) => fs.readFileSync(new URL(`../../public/packs/${n}`, import.meta.url));
const pack = JSON.parse(file('s01.json').toString()) as SectorPack;
const blob = file('kit.bin');
const kit = readKit(JSON.parse(file('kit.json').toString()), blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.length) as ArrayBuffer);
const { chunks, houses, streets } = dealOut(pack);

test('the plan is the same every time', () => {
  assert.deepEqual(dealOut(pack).houses[100], houses[100]);
});

test('no two neighbours look the same', () => {
  let pairs = 0;
  for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
    const a = houses[i], b = houses[j];
    if (Math.hypot(a.plot.x - b.plot.x, a.plot.z - b.plot.z) < 10 && twins(a, b)) pairs++;
  }
  assert.ok(pairs <= houses.length * 0.002, `${pairs} pairs of twins`);
});

test('openings lie within their front and do not overlap', () => {
  for (const h of houses) {
    const o = [...h.openings].sort((a, b) => a.x - b.x);
    assert.ok(o[0].x - o[0].w / 2 >= -h.plot.w / 2 - 0.01, `${JSON.stringify(h.plot)}`);
    assert.ok(o.at(-1)!.x + o.at(-1)!.w / 2 <= h.plot.w / 2 + 0.01);
    for (let i = 1; i < o.length; i++) assert.ok(o[i].x - o[i].w / 2 >= o[i - 1].x + o[i - 1].w / 2 - 0.01);
  }
});

test('every square can be built at every distance, with sound numbers', () => {
  const tri = [0, 0, 0], worst = [0, 0, 0];
  const t = performance.now();
  for (const c of chunks) for (const lod of [0, 1, 2] as const) {
    const m = buildChunk(c, lod, kit);
    const n = m.pos.length / 3;
    for (const i of m.idx) if (i >= n) assert.fail('index beyond the vertices');
    for (const v of m.pos) if (!Number.isFinite(v)) assert.fail('broken position');
    tri[lod] += m.idx.length / 3; worst[lod] = Math.max(worst[lod], m.idx.length / 3);
  }
  console.log(`${chunks.length} squares, triangles ${tri}, worst square ${worst}, ${houses.length} houses, ${streets.items.length} things, ${streets.wires.length} wires, ${((performance.now() - t) / chunks.length).toFixed(1)} ms a square`);
});
