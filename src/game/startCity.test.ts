import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCityGeography } from '../data/cities';
import { resolveStartCity, type CitySource } from './startCity';

function fakeSource(owned: string[], online = true): CitySource & { downloads: string[] } {
  const have = new Set(owned);
  const downloads: string[] = [];
  return {
    downloads,
    getCityGeography: async (id) => (have.has(id) ? buildCityGeography(id) : null),
    downloadCity: async (id) => {
      downloads.push(id);
      if (online) have.add(id);
      return online;
    },
  };
}

test('a city link downloads and opens a city the device does not have', async () => {
  const source = fakeSource(['metro_central']);
  const start = await resolveStartCity(source, 'cairo_nile', 'metro_central');
  assert.equal(start.cityId, 'cairo_nile');
  assert.equal(start.geography?.cityId, 'cairo_nile');
  assert.deepEqual(source.downloads, ['cairo_nile']);
});

test('an offline city link falls back to the last city and says which one is missing', async () => {
  const start = await resolveStartCity(fakeSource(['metro_central'], false), 'cairo_nile', 'metro_central');
  assert.equal(start.cityId, 'metro_central');
  assert.equal(start.unavailableCityId, 'cairo_nile');
});

test('unknown city links are ignored', async () => {
  const source = fakeSource(['metro_central']);
  const start = await resolveStartCity(source, 'atlantis', 'metro_central');
  assert.equal(start.cityId, 'metro_central');
  assert.equal(start.unavailableCityId, undefined);
  assert.deepEqual(source.downloads, []);
});

test('the city of the save is downloaded when its map is missing', async () => {
  const source = fakeSource(['tokyo_shibuya']);
  const start = await resolveStartCity(source, null, 'london_thames');
  assert.equal(start.cityId, 'london_thames');
  assert.equal(start.unavailableCityId, undefined);
  assert.deepEqual(source.downloads, ['london_thames']);
});

test('only when it cannot be had another city steps in, and says so', async () => {
  const start = await resolveStartCity(fakeSource(['tokyo_shibuya'], false), null, 'london_thames');
  assert.equal(start.cityId, 'tokyo_shibuya');
  assert.equal(start.unavailableCityId, 'london_thames');
});
