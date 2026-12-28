import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlayerSaveData, WalletTransaction } from '../types';
import { createDefaultSaveData } from './economy';
import { IndexedDBPersistence, migrateAndValidateSaveData } from './saveManager';
import { mergeSaves } from './saveMerge';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
const entry = (id: string, amount: number): WalletTransaction => ({ id, type: 'ride_fare', label: id, amount, timestamp: 1 });
const base = (): PlayerSaveData => migrateAndValidateSaveData({ ...createDefaultSaveData(), wallet: 4321, xp: 900, transactions: [entry('old', 10)] });
const car = (save: PlayerSaveData) => ({ ...save.ownedVehicles.compact_hatch, id: 'classic_sedan' });

/** A tab with a store of its own kind: without IndexedDB, as in a private window. */
async function tab() {
  const persistence = new IndexedDBPersistence();
  const t = { save: await persistence.loadSave(), persistence, write: (next: PlayerSaveData) => ((t.save = next), persistence.writeSave(next)) };
  persistence.onOther = (change) => (t.save = change(t.save));
  return t;
}

test('nobody else has written: the save of this tab goes in as it is', () => {
  const mine = { ...base(), wallet: 5 };
  const seen = base();
  assert.equal(mergeSaves(seen, mine, { ...seen }), mine);
});

test('what both tabs earned, spent and bought is in the save', () => {
  const seen = base();
  const mine = { ...seen, wallet: 4321 + 200, xp: 950, transactions: [entry('b', 200), ...seen.transactions] };
  const stored = { ...seen, wallet: 4321 - 1200, ownedVehicles: { ...seen.ownedVehicles, classic_sedan: car(seen) }, selectedVehicleId: 'classic_sedan', transactions: [entry('car', -1200), ...seen.transactions] };
  const both = mergeSaves(seen, mine, stored);
  assert.equal(both.wallet, 4321 + 200 - 1200);
  assert.equal(both.xp, 950);
  assert.ok(both.ownedVehicles.classic_sedan);
  assert.deepEqual(both.transactions.map((t) => t.id), ['b', 'car', 'old']);
  assert.equal(both.selectedVehicleId, 'compact_hatch');
});

test('upgrades, paint and damage of one car from two tabs', () => {
  const seen = base();
  const [mine, stored] = [structuredClone(seen), structuredClone(seen)];
  mine.ownedVehicles.compact_hatch.damage.front = 30;
  stored.ownedVehicles.compact_hatch.upgrades.engine = 2;
  stored.ownedVehicles.compact_hatch.paintHex = '#123456';
  const both = mergeSaves(seen, mine, stored).ownedVehicles.compact_hatch;
  assert.deepEqual([both.damage.front, both.upgrades.engine, both.paintHex], [30, 2, '#123456']);
});

test('the sums of a day add up, and yesterday is not added to today', () => {
  const book = (date: string, fares: number) => ({ date, rides: 1, fares, tips: 0, bonuses: 0, damage: 0, platform: 0, fuel: 0, repairs: 0, fines: 0 });
  const seen = { ...base(), dailyDateKey: '2026-12-27', dailyEarnings: 90, day: book('2026-12-27', 90) };
  const mine = { ...seen, dailyDateKey: '2026-12-28', dailyEarnings: 20, day: book('2026-12-28', 20) };
  const stored = { ...seen, dailyDateKey: '2026-12-28', dailyEarnings: 30, day: book('2026-12-28', 30) };
  const both = mergeSaves(seen, mine, stored);
  assert.deepEqual([both.dailyEarnings, both.day?.fares, both.day?.rides], [50, 50, 2]);
  assert.equal(mergeSaves(seen, seen, stored).dailyEarnings, 30);
  assert.equal(mergeSaves(seen, mine, { ...seen, wallet: 5000 }).dailyEarnings, 20);
});

test('three tabs without a database, writing at the same time', async () => {
  store.clear();
  store.set('sawari_save_backup_v1', JSON.stringify(base()));
  const [a, b, c] = [await tab(), await tab(), await tab()];
  await b.write({ ...b.save, wallet: b.save.wallet + 1000 });
  await a.write({ ...a.save, driverPriority: 60 });
  assert.equal(a.save.wallet, 5321);
  // Several at once from one tab, the second made before the first was joined
  const first = c.write({ ...c.save, wallet: c.save.wallet + 10 });
  const second = c.write({ ...c.save, wallet: c.save.wallet + 5 });
  await Promise.all([first, second]);
  assert.equal(c.save.wallet, 5336);
  await a.persistence.catchUp();
  await b.persistence.catchUp();
  assert.deepEqual([a.save.wallet, b.save.wallet], [5336, 5336]);
  assert.equal((await tab()).save.wallet, 5336);
});

test('damage written into the held save after joining still counts as this tab\'s own', async () => {
  store.clear();
  store.set('sawari_save_backup_v1', JSON.stringify(base()));
  const [a, b] = [await tab(), await tab()];
  await b.write({ ...b.save, wallet: 1 });
  await a.persistence.catchUp();
  a.save.ownedVehicles.compact_hatch.damage = { ...a.save.ownedVehicles.compact_hatch.damage, front: 44 };
  await b.write({ ...b.save, wallet: 2 });
  await a.write(a.save);
  const end = (await tab()).save;
  assert.deepEqual([end.wallet, end.ownedVehicles.compact_hatch.damage.front], [2, 44]);
});

test('an unreadable or older store takes nothing away', async () => {
  store.clear();
  store.set('sawari_save_backup_v1', JSON.stringify(base()));
  const a = await tab();
  for (const broken of ['{"wallet":', '"text"', 'null', JSON.stringify({ wallet: 'a lot' }), JSON.stringify({ ...base(), wallet: 3, lastSavedAt: 1000 })]) {
    store.set('sawari_save_backup_v1', broken);
    await a.persistence.catchUp();
    await a.write({ ...a.save, wallet: a.save.wallet + 1 });
  }
  assert.equal(a.save.wallet, 4326);
  assert.equal((await tab()).save.wallet, 4326);
});
