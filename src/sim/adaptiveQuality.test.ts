import assert from 'node:assert/strict';
import test from 'node:test';
import { AdaptiveQuality, type QualityStep } from './adaptiveQuality';

/** Plays `seconds` on a device whose frame time depends on the picture shown. */
function play(q: AdaptiveQuality, cost: (s: QualityStep) => number, seconds: number, from = 0): number {
  let now = from;
  let changes = 0;
  while (now < from + seconds * 1000) {
    const ms = Math.max(16.7, cost(q.step));
    now += ms;
    if (q.sample(ms, now)) changes++;
  }
  return changes;
}

const rank = { lowest: 0, low: 1, medium: 2, high: 3, ultra: 4 };
const device = (speed: number) => (s: QualityStep) => ((6 + 12 * rank[s.tier]) * s.scale) / speed;

test('a slow phone reaches a playable picture within seconds and stays there', () => {
  const q = new AdaptiveQuality('high');
  play(q, device(0.4), 25);
  // Fewer pixels before the plainest streets
  assert.equal(q.step.tier, 'low');
  assert.equal(q.step.scale, 0.75);
  assert.ok(device(0.4)(q.step) <= 37);
  // One look at the next step, and never again
  assert.ok(play(q, device(0.4), 60, 25000) <= 2);
  assert.equal(play(q, device(0.4), 300, 85000), 0);
});

test('a fast device climbs slowly to the ceiling', () => {
  const q = new AdaptiveQuality('low');
  play(q, device(4), 10);
  assert.equal(q.step.tier, 'low');
  play(q, device(4), 60, 10000);
  // Shadows wait for a menu
  assert.equal(q.step.tier, 'low');
  assert.equal(q.rest(70000), true);
  play(q, device(4), 120, 70000);
  assert.deepEqual(q.step, { tier: 'high', scale: 1, streets: 3 });
  const phone = new AdaptiveQuality('low', 'medium');
  play(phone, device(4), 100);
  phone.rest(100000);
  play(phone, device(4), 100, 100000);
  assert.equal(phone.step.tier, 'medium');
});

test('a device between two steps does not flap', () => {
  const q = new AdaptiveQuality('medium');
  const cost = (s: QualityStep) => (rank[s.tier] >= 2 ? 40 : 15);
  play(q, cost, 60);
  assert.equal(q.step.tier, 'low');
  assert.equal(play(q, cost, 600, 60000), 0);
});

test('single hitches do not lower the picture, and a frame limit never raises it', () => {
  const q = new AdaptiveQuality('medium');
  let now = 0;
  for (let i = 0; i < 2000; i++) assert.equal(q.sample(i % 20 === 0 ? 180 : 16.7, (now += 5)), false);
  const capped = new AdaptiveQuality('low');
  for (let i = 0; i < 3000; i++) assert.equal(capped.sample(33.4, (now += 33), true), false);
});

test('the picture settles for good, whatever the device', () => {
  for (const speed of [0.3, 0.5, 0.7, 0.9, 1.1, 1.4, 1.8, 2.5]) for (const start of ['low', 'medium', 'high'] as const) {
    const q = new AdaptiveQuality(start);
    // Streets cost more in some places than in others
    let now = 0;
    const late: number[] = [];
    for (let minute = 0; minute < 20; minute++) {
      const cost = (s: QualityStep) => ((5 + 9 * rank[s.tier] + 3 * s.streets) * s.scale * (minute % 2 ? 1.25 : 1)) / speed;
      const n = play(q, cost, 60, now);
      now += 60000;
      if (q.rest(now) || n) late.push(minute);
    }
    assert.ok(late.length <= 8, `${start} at ${speed}: changed in ${late.length} minutes`);
    assert.ok(late.every((m) => m < 14), `${start} at ${speed}: still changing in minute ${late.at(-1)}`);
  }
});

test('a very weak phone is down at its step within five seconds', () => {
  for (const start of ['low', 'medium'] as const) {
    const q = new AdaptiveQuality(start, 'medium');
    play(q, device(0.16), 5);
    assert.equal(q.step.tier, 'lowest', `${start}: ${JSON.stringify(q.step)}`);
  }
});
