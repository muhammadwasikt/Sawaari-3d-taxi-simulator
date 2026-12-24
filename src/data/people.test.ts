import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBAL_CITIES } from './cities';
import { isWoman, nameFor, PEOPLE } from './people';

test('names fit the figure and the city, and no two are offered at once', () => {
  assert.equal(isWoman(0), false);
  assert.equal(isWoman(PEOPLE.indexOf('woman_d')), true);
  const all = GLOBAL_CITIES.map((c) => [new Set<string>(), new Set<string>(), c.id] as const);
  for (const [men, women, city] of all) {
    for (let seed = 0; seed < 300; seed++) (isWoman(seed) ? women : men).add(nameFor(seed, city));
    assert.ok(men.size === 8 && women.size === 8, city);
    assert.ok([...men].every((n) => !women.has(n)), city);
    const taken = new Set<string>();
    for (const seed of [0, 9, 18, 27]) taken.add(nameFor(seed, city, taken));
    assert.equal(taken.size, 4);
  }
  assert.ok(!all[2][0].has('Omar'));
});

test('rides one after another bring many different names', () => {
  // As the rides are numbered
  const names = Array.from({ length: 24 }, (_, k) => nameFor(k * 5 + (k % 3) * 3, 'cairo_nile'));
  assert.ok(new Set(names).size >= 10, String(new Set(names).size));
  assert.ok(names.every((n, i) => i < 2 || !(n === names[i - 1] && n === names[i - 2])));
});
