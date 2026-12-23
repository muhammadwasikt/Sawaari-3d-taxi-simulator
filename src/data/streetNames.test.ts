import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { readableName } from './streetNames';

test('every street of every city can be read in Latin letters', () => {
  const folder = new URL('../../public/assets/cities/', import.meta.url);
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.json'))) {
    const { names } = JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as { names: string[] };
    for (const name of names.filter(Boolean)) {
      const shown = readableName(name);
      assert.match(shown, /^[\u0020-\u024f\u1e00-\u1eff’–—]+$/, `${file}: ${name} is shown as ${shown}`);
      assert.ok(shown.length > 2);
    }
  }
  assert.equal(readableName('特別区道第990号路線'), 'Side street');
  assert.equal(readableName('Dogen-zaka Street / 特別区道第990号路線'), 'Dogen-zaka Street');
});
