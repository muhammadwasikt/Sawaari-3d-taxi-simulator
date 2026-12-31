import test from 'node:test';
import assert from 'node:assert/strict';
import { average, cell, csv, filtered, nameOf, plainWords, type Item } from './items';

const item = (more: Partial<Item>): Item => ({ id: 'fb_1', rating: 5, category: 'general', message: 'Nice game', cityId: 'cairo_nile', vehicleId: 'city_tuk_tuk', at: Date.UTC(2026, 11, 31, 10), ...more });

test('a cell that begins like a formula stays text', () => {
  for (const start of ['=1+1', '+44 20', '-5', '@SUM(A1)', '\t=1', '\r=1', '  =1']) assert.match(cell(start), /^"?'/, JSON.stringify(start));
  assert.equal(cell('fine = good'), 'fine = good');
  assert.equal(cell(5), '5');
});

test('commas, quotes and new lines are kept in one cell', () => {
  assert.equal(cell('a, "b"\nc'), '"a, ""b""\nc"');
  assert.equal(csv([item({ message: '=HYPERLINK("x")' })]), '\ufefftime,stars,kind,message,city,vehicle,id\r\n2026-12-31T10:00:00.000Z,5,general,"\'=HYPERLINK(""x"")",Cairo,City tuk tuk,fb_1\r\n');
});

test('filters by kind, stars and words', () => {
  const all = [item({ id: 'a' }), item({ id: 'b', category: 'bug', rating: 1, message: 'The door is stuck', cityId: 'london_thames' }), item({ id: 'c', rating: 1 })];
  const ids = (f: object) => filtered(all, { category: '', rating: 0, text: '', ...f }).map((i) => i.id).join('');
  assert.equal(ids({}), 'abc');
  assert.equal(ids({ category: 'bug' }), 'b');
  assert.equal(ids({ rating: 1 }), 'bc');
  assert.equal(ids({ text: 'DOOR london' }), 'b');
  assert.equal(ids({ text: 'door cairo' }), '');
  assert.equal(average(all)?.toFixed(2), '2.33');
  assert.equal(average([]), null);
});

test('names and plain words', () => {
  assert.equal(nameOf('metro_central'), 'New York');
  assert.equal(nameOf(''), '-');
  assert.match(plainWords('auth/popup-blocked', true), /pop-ups/);
  assert.match(plainWords('auth/unauthorized-domain', true), /authorised domains/);
  assert.equal(plainWords('permission-denied', true), 'This account has no access.');
  assert.match(plainWords('', false), /No connection/);
});
