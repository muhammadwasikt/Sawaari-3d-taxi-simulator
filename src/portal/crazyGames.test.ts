import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followMute, Moments, type Sdk } from './crazyGames';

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
