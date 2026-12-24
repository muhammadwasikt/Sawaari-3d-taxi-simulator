import assert from 'node:assert/strict';
import test from 'node:test';
import { HALF_CYCLE_S, runsAlong, SignalClock } from './signals';
import { TrafficRules, type RoadPlace, type RuleEvent, type RuleInput } from './trafficRules';

const road: RoadPlace = { limitKmh: 40, segmentId: 'a+', wrongWay: false, wrongSide: false, toLine: null, signal: null, redFor: 0 };
const calm: RuleInput = { dt: 0.1, speedKmh: 38, place: road, onPavement: false, personAhead: false, excused: false };

function drive(rules: TrafficRules, seconds: number, change: (t: number) => Partial<RuleInput>): RuleEvent[] {
  const events: RuleEvent[] = [];
  for (let t = 0; t < seconds; t += 0.1) {
    const e = rules.update({ ...calm, ...change(t) });
    if (e) events.push(e);
  }
  return events;
}
const ready = () => {
  const r = new TrafficRules();
  drive(r, 5, () => ({}));
  return r;
};
const line = (t: number, redFor: number, signal: RoadPlace['signal'] = 'red') => ({ place: { ...road, toLine: 5 - t * 10, signal, redFor } });

test('careful driving is never disturbed', () => {
  const r = ready();
  assert.deepEqual(drive(r, 300, (t) => ({ speedKmh: 40 + 9 * Math.sin(t) })), []);
  assert.ok(r.clean);
});

test('every offence gets a word first and a fine only when it goes on', () => {
  for (const [offence, change] of Object.entries({
    speed: { speedKmh: 62 },
    side: { place: { ...road, wrongSide: true } },
    oneway: { place: { ...road, wrongWay: true, wrongSide: true } },
    pavement: { onPavement: true },
  })) {
    assert.deepEqual(drive(ready(), 2, () => change), [], `${offence}: too soon`);
    assert.deepEqual(drive(ready(), 5, () => change), [{ kind: 'warn', offence }]);
    assert.deepEqual(drive(ready(), 13, () => change), [{ kind: 'warn', offence }, { kind: 'fine', offence }]);
  }
});

test('red counts at the line, amber and the first moment of red do not', () => {
  assert.deepEqual(drive(ready(), 1, (t) => line(t, 3)), [{ kind: 'warn', offence: 'red' }]);
  assert.deepEqual(drive(ready(), 1, (t) => line(t, 0.2)), []);
  assert.deepEqual(drive(ready(), 1, (t) => line(t, 0, 'amber')), []);
  // Standing at the line, or being past it when it turns red
  assert.deepEqual(drive(ready(), 3, () => ({ speedKmh: 0, ...line(0.2, 3) })), []);
  assert.deepEqual(drive(ready(), 3, () => line(0.8, 3)), []);
});

test('nobody is blamed in the pause of the rules, after a crash or while something is in the way', () => {
  const bad = { speedKmh: 90, onPavement: true, place: { ...road, wrongSide: true } };
  assert.deepEqual(drive(ready(), 20, () => ({ ...bad, excused: true })), []);
  const r = ready();
  r.forgive(5);
  assert.deepEqual(drive(r, 4.9, () => bad), []);
});

test('a red light counts after a bump, with a car waiting ahead, and every time', () => {
  const r = ready();
  const run = () => {
    r.knocked(4);
    let last: string | undefined;
    for (const toLine of [2, 1, 0.4, -0.3, -2]) last = r.update({ dt: 0.1, speedKmh: 20, onPavement: false, personAhead: false, excused: false, hindered: true, place: { ...road, toLine, signal: 'red', redFor: 5 } })?.kind ?? last;
    for (let i = 0; i < 30; i++) r.update({ dt: 0.1, speedKmh: 20, onPavement: false, personAhead: false, excused: false, place: road });
    return last;
  };
  assert.deepEqual([run(), run(), run()], ['warn', 'fine', 'fine']);
});

test('the police come for the third fine and for racing, and a new ride starts clean', () => {
  const r = ready();
  const events = drive(r, 80, () => ({ speedKmh: 62 }));
  assert.deepEqual(events.map((e) => e.kind).slice(0, 4), ['warn', 'fine', 'fine', 'police']);
  r.newRide();
  assert.ok(r.clean);
  assert.equal(drive(ready(), 4, () => ({ speedKmh: 120 })).at(-1)?.kind, 'police');
});

test('the two directions of a signal are never open together', () => {
  const s = new SignalClock();
  let [greens, reds] = [0, 0];
  for (let t = 0; t < HALF_CYCLE_S * 4; t += 0.05) {
    s.update(0.05);
    const [a, b] = [s.colour(true), s.colour(false)];
    assert.ok(a === 'red' || b === 'red');
    if (a === 'green') greens++;
    if (a === 'red' && b === 'red') reds++;
  }
  assert.ok(greens > 300 && reds > 100);
  assert.ok(runsAlong(0, 0, 1) && !runsAlong(0, 1, 0));
});

test('patience is counted in seconds, not in pictures', () => {
  const when = (frame: (i: number) => number) => {
    const rules = new TrafficRules();
    const out: number[] = [];
    for (let i = 0, t = 0; t < 40; i++) {
      t += frame(i);
      const place = { segmentId: 'a+', limitKmh: 40, wrongWay: false, wrongSide: false, toLine: null, signal: null, redFor: 0 };
      if (rules.update({ dt: frame(i), speedKmh: 70, place, onPavement: false, personAhead: false, excused: false } as Parameters<TrafficRules['update']>[0])) out.push(t);
    }
    return out;
  };
  const smooth = when(() => 1 / 60);
  assert.ok(smooth.length >= 2);
  for (const frame of [() => 1 / 30, () => 1 / 12, () => 1 / 8, (i: number) => [0.016, 0.12, 0.05][i % 3]]) {
    const rough = when(frame);
    assert.equal(rough.length, smooth.length);
    rough.forEach((t, i) => assert.ok(Math.abs(t - smooth[i]) < 0.13 * (i + 1) + 0.05, `${t} against ${smooth[i]}`));
  }
});
