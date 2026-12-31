import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AdBreak, followMute, Moments, type Sdk } from './crazyGames';

function standIn(fails: 'throws' | 'rejects' | null = null) {
  const said: string[] = [];
  const say = (name: string) => () => {
    said.push(name);
    if (fails === 'throws') throw new Error(name);
    return fails ? Promise.reject(new Error(name)) : undefined;
  };
  const game: Sdk['game'] = { loadingStart: say('loadingStart'), loadingStop: say('loadingStop'), gameplayStart: say('gameplayStart'), gameplayStop: say('gameplayStop') };
  return { said, game };
}

test('every start has its stop and nothing is said twice', () => {
  const { said, game } = standIn();
  const m = new Moments();
  m.attach(game);
  m.set(true, false);
  m.set(true, true);
  m.set(true, true);
  m.set(false, true);
  m.set(false, true);
  m.set(false, false);
  m.set(false, false);
  m.set(false, true);
  // Another city while driving
  m.set(true, true);
  m.set(false, true);
  m.set(false, false);
  assert.deepEqual(said, ['loadingStart', 'loadingStop', 'gameplayStart', 'gameplayStop', 'gameplayStart', 'gameplayStop', 'loadingStart', 'loadingStop', 'gameplayStart', 'gameplayStop']);
});

test('any order of states: starts and stops alternate, and never drive while loading', () => {
  const { said, game } = standIn();
  const m = new Moments();
  m.attach(game);
  let seed = 7;
  const flip = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) >> 8) % 2 === 1;
  for (let i = 0; i < 2000; i++) m.set(flip(), flip());
  m.set(false, false);
  let [loading, driving] = [false, false];
  for (const s of said) {
    if (s === 'loadingStart') { assert.ok(!loading && !driving); loading = true; }
    if (s === 'loadingStop') { assert.ok(loading); loading = false; }
    if (s === 'gameplayStart') { assert.ok(!driving && !loading); driving = true; }
    if (s === 'gameplayStop') { assert.ok(driving); driving = false; }
  }
  assert.ok(said.length > 1000 && !loading && !driving);
});

test('an SDK that comes late hears only what holds then', () => {
  const { said, game } = standIn();
  const m = new Moments();
  m.set(true, false);
  m.set(false, true);
  m.attach(game);
  assert.deepEqual(said, ['gameplayStart']);
});

test('an SDK whose calls fail does no harm', async () => {
  for (const how of ['throws', 'rejects'] as const) {
    const { said, game } = standIn(how);
    const m = new Moments();
    m.attach(game);
    m.set(true, false);
    m.set(false, true);
    m.set(false, false);
    assert.equal(said.length, 4);
  }
  await new Promise((r) => setTimeout(r, 5));
});

test('the sound follows the switch of the portal', () => {
  const { game } = standIn();
  let listener: ((next?: { muteAudio?: boolean }) => void) | null = null;
  game.settings = { muteAudio: true };
  game.addSettingsChangeListener = (l) => (listener = l);
  const heard: boolean[] = [];
  followMute({ game, init: async () => {} }, (on) => heard.push(on));
  game.settings = { muteAudio: false };
  listener!();
  listener!({ muteAudio: true });
  assert.deepEqual(heard, [true, false, true]);
});

type Asked = { adStarted(): void; adFinished(): void; adError(e?: unknown): void };
function adPortal(answer: (c: Asked) => unknown, limits = { begins: 30, ends: 60, between: 0 }) {
  const heard: string[] = [];
  const { game } = standIn();
  const sdk: Sdk = { game, init: async () => {}, ad: { requestAd: (_, c) => (heard.push('asked'), answer(c)) } };
  return { heard, ads: new AdBreak(sdk, (on) => heard.push(on ? 'hold' : 'free'), () => heard.push('late'), limits) };
}
const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('an advertisement: silent from the question to its end', async () => {
  for (const end of ['adFinished', 'adError'] as const) {
    const { heard, ads } = adPortal((c) => { setTimeout(() => c.adStarted(), 5); setTimeout(() => c[end](), 45); });
    await ads.show();
    assert.deepEqual(heard, ['hold', 'asked', 'free']);
  }
});

test('no advertisement: refused, thrown or rejected, the game goes on once', async () => {
  for (const answer of [(c: Asked) => c.adError({ code: 'unfilled' }), () => { throw new Error('x'); }, () => Promise.reject(new Error('x')), (c: Asked) => { c.adError('a'); c.adFinished(); }]) {
    const { heard, ads } = adPortal(answer);
    await ads.show();
    await rest(40);
    assert.deepEqual(heard, ['hold', 'asked', 'free']);
  }
});

test('no answer ever, before or after it began: the game goes on after the limit', async () => {
  for (const answer of [() => new Promise(() => {}), (c: Asked) => c.adStarted()]) {
    const { heard, ads } = adPortal(answer);
    const from = Date.now();
    await ads.show();
    assert.ok(Date.now() - from < 500);
    assert.deepEqual(heard, ['hold', 'asked', 'free']);
  }
});

test('one that begins too late silences and pauses the drive', async () => {
  const { heard, ads } = adPortal((c) => { setTimeout(() => c.adStarted(), 50); setTimeout(() => c.adFinished(), 80); });
  await ads.show();
  await rest(100);
  assert.deepEqual(heard, ['hold', 'asked', 'free', 'hold', 'late', 'free']);
});

test('not again within three minutes, and never without the part for advertisements', async () => {
  const { heard, ads } = adPortal((c) => { c.adStarted(); c.adFinished(); }, { begins: 30, ends: 60, between: 1000 });
  await ads.show();
  await ads.show();
  assert.equal(heard.filter((h) => h === 'asked').length, 1);
  await new AdBreak({ game: standIn().game, init: async () => {} }, () => assert.fail(), () => assert.fail()).show();
});
