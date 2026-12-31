import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createDefaultSaveData } from '../game/economy';
import { migrateAndValidateSaveData } from '../game/saveManager';
import type { PlayerSaveData } from '../types';
import { CloudSave, joinCareers, settle } from './cloudSave';

const here = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => here.get(k) ?? null, setItem: (k: string, v: string) => here.set(k, v) };
beforeEach(() => here.clear());

const save = (at: number, xp: number, more: Partial<PlayerSaveData> = {}): PlayerSaveData => migrateAndValidateSaveData({ ...createDefaultSaveData(), lastSavedAt: at, xp, totalRidesCompleted: xp / 100, wallet: 550 + xp, ...more });
const empty = (at: number) => save(at, 0);
const withCar = (s: PlayerSaveData): PlayerSaveData => ({ ...s, ownedVehicles: { ...s.ownedVehicles, classic_sedan: { ...s.ownedVehicles.compact_hatch, id: 'classic_sedan' } } });
/** A portal; `text` is what it keeps. */
function portal(text: string | null = null) {
  const p = { text, getItem: () => p.text, setItem: (_: string, v: string) => void (p.text = v) };
  return p;
}
const kept = (p: { text: string | null }) => (JSON.parse(p.text!) as { save: PlayerSaveData }).save;
const entry = (s: PlayerSaveData, career = 'A') => JSON.stringify({ career, save: s });

test('nothing or an empty save with the portal: the local one stays, however old', () => {
  const own = save(10, 500);
  assert.equal(settle(own, null, 0), own);
  assert.equal(settle(own, empty(99), 0), own);
  assert.equal(settle(own, empty(99), 10), own);
});

test('nothing earned on this device: the career of the portal, even if it is older', () => {
  const cloud = save(10, 500);
  assert.equal(settle(empty(99), cloud, 0), cloud);
});

test('an older save of the portal never replaces a newer local one', () => {
  const own = save(20, 900);
  assert.equal(settle(own, save(10, 500), 10), own);
  assert.equal(settle(own, save(10, 500), 0).xp, 900);
  // The portal had taken the save of 20 and lost it again
  assert.equal(settle(own, save(10, 500), 20).xp, 900);
});

test('played on elsewhere since: the newer one of the portal, with what was spent there', () => {
  const cloud = { ...save(30, 1200), wallet: 40 };
  assert.equal(settle(save(20, 900), cloud, 20), cloud);
});

test('both have gone on: nothing of either is lost, and joined twice it is the same', () => {
  const a = withCar(save(30, 900));
  const b = { ...save(20, 1500), unlockedAchievements: ['x'] };
  const both = settle(a, b, 10);
  assert.deepEqual([both.xp, both.wallet, both.totalRidesCompleted], [1500, 2050, 15]);
  assert.ok(both.ownedVehicles.classic_sedan && both.unlockedAchievements.includes('x'));
  assert.deepEqual(joinCareers(both, b), both);
  assert.deepEqual(joinCareers(both, a), both);
});

test('the first time the local save is taken over, and later starts agree', () => {
  const p = portal();
  const own = save(20, 900);
  const first = new CloudSave(p);
  assert.equal(first.take(own), own);
  first.put(own);
  assert.equal(kept(p).xp, 900);
  const spent = { ...save(30, 1000), wallet: 5 };
  first.put(spent);
  assert.equal(kept(p).wallet, 5);
  assert.equal(new CloudSave(p).take(spent), spent);
});

test('an empty save never goes over a career', () => {
  const p = portal(entry(save(10, 500)));
  const c = new CloudSave(p);
  c.take(empty(98));
  c.put(empty(99));
  assert.equal(kept(p).xp, 500);
});

test('a joined save is agreed on, so that money spent afterwards stays spent', () => {
  const p = portal(entry(withCar(save(10, 500))));
  const c = new CloudSave(p);
  const held = c.take(save(20, 900));
  assert.ok(held.ownedVehicles.classic_sedan);
  c.put({ ...held, lastSavedAt: 21, wallet: 7 });
  assert.equal(kept(p).wallet, 7);
});

test('something else lies there during the game: that career is joined and not lost, also at the next start', () => {
  const p = portal();
  const c = new CloudSave(p);
  c.take(save(20, 300));
  c.put(save(20, 300));
  p.text = entry(withCar(save(15, 5000)), 'B');
  c.put(save(30, 400));
  assert.equal(kept(p).xp, 5000);
  c.put(save(40, 450));
  assert.equal(kept(p).xp, 5000);
  assert.ok(new CloudSave(p).take(save(40, 450)).ownedVehicles.classic_sedan);
});

test('a portal that throws: the local save goes on and nothing is written blindly', () => {
  let written = 0;
  const c = new CloudSave({ getItem: () => { throw new Error('no'); }, setItem: () => written++ });
  const own = save(20, 900);
  assert.equal(c.take(own), own);
  c.put(own);
  assert.equal(written, 0);
  const full = new CloudSave({ getItem: () => null, setItem: () => { throw new Error('full'); } });
  full.put(own);
});

test('what is damaged there counts as nothing, and a save fits into 1 MB', () => {
  const own = save(20, 900);
  for (const text of ['', '{', 'null', '{"wallet":"x"}', '{"career":"A"}', '{"career":"A","save":{"wallet":"x"}}']) assert.equal(new CloudSave(portal(text)).take(own), own);
  assert.ok(JSON.stringify(own).length < 20_000);
});

test('two accounts and a guest on one device: every career stays with its own', () => {
  const [guest, anna] = [portal(), portal(entry(withCar(save(5, 3000)), 'anna'))];
  let own = save(20, 400);
  const start = (p: ReturnType<typeof portal>) => {
    const c = new CloudSave(p);
    own = c.take(own);
    c.put(own);
    return c;
  };
  start(guest);
  assert.equal(own.xp, 400);
  // The guest logs in to an account with a career; the smaller one stays with the guest
  const c = start(anna);
  assert.equal(own.xp, 3000);
  own = { ...own, xp: 3100, lastSavedAt: 40 };
  c.put(own);
  assert.equal(kept(anna).xp, 3100);
  start(guest);
  assert.deepEqual([own.xp, Object.keys(own.ownedVehicles).length], [400, 1]);
  start(anna);
  assert.equal(own.xp, 3100);
});

test('another account, and what is here never got to a portal: both are joined', () => {
  const own = save(20, 900);
  assert.equal(new CloudSave(portal(entry(withCar(save(30, 200)), 'B'))).take(own).xp, 900);
});

test('switched off by the portal: nothing changes, and once it is on the local career is taken over', () => {
  const off = new CloudSave({ getItem: () => { throw { code: 'dataModuleDisabled' }; }, setItem: () => { throw { code: 'dataModuleDisabled' }; } });
  const own = save(20, 900);
  assert.equal(off.take(own), own);
  off.put(own);
  const p = portal();
  const on = new CloudSave(p);
  on.put(on.take(own));
  assert.equal(kept(p).xp, 900);
});
