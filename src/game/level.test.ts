import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateLevelFromXp, xpRequiredForLevel } from './economy';
import { levelProgress } from './level';

test('level progress always lies inside the current level', () => {
  assert.deepEqual(levelProgress(0), { level: 1, into: 0, need: xpRequiredForLevel(1) });
  const first = xpRequiredForLevel(1);
  assert.deepEqual(levelProgress(first), { level: 2, into: 0, need: xpRequiredForLevel(2) });
  for (let xp = 0; xp < 9000; xp += 137) {
    const p = levelProgress(xp);
    assert.equal(p.level, calculateLevelFromXp(xp));
    assert.ok(p.into >= 0 && p.into < p.need, `${xp} XP`);
  }
});
