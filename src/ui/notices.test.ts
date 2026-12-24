import test from 'node:test';
import assert from 'node:assert/strict';
import { Notices, weightOf } from './notices';

(globalThis as unknown as { window: unknown }).window = globalThis;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('messages take turns in one place, the most important first', async () => {
  const seen: string[] = [];
  const n = new Notices((m) => seen.push(m));
  n.add('camera', 1, 40);
  n.add('fine', 3, 40);
  n.add('too fast', 2, 40);
  n.add('ambulance', 3, 40);
  n.add('ambulance', 3, 40);
  assert.equal(n.message, 'fine');
  await wait(220);
  assert.deepEqual(seen, ['camera', 'fine', 'ambulance', 'too fast', '']);
});

test('people and money come before advice', () => {
  assert.ok(weightOf('hitPerson') > weightOf('ruleNext') && weightOf('ruleNext') > weightOf('installed'));
  assert.equal(weightOf('ruleFined'), 3);
});
