import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alreadyHas, askedSpan, sameFile } from '../site/range';

test('a Range header is read as a player means it', () => {
  const asks: [string | null, ReturnType<typeof askedSpan>][] = [
    ['bytes=0-1', { start: 0, end: 1 }],
    ['bytes=0-', { start: 0, end: 99 }],
    ['Bytes= 20-29 ', { start: 20, end: 29 }],
    ['bytes=20-500', { start: 20, end: 99 }],
    ['bytes=99-', { start: 99, end: 99 }],
    ['bytes=-1', { start: 99, end: 99 }],
    ['bytes=-30', { start: 70, end: 99 }],
    ['bytes=-500', { start: 0, end: 99 }],
    [`bytes=5-${'9'.repeat(400)}`, { start: 5, end: 99 }],
    ['bytes=100-', 'none'],
    ['bytes=100-200', 'none'],
    ['bytes=-0', 'none'],
    ...[null, '', 'bytes', 'bytes=', 'bytes=-', 'bytes=9-5', 'bytes=0-1,5-9', 'bytes=a-b', 'bytes=1.5-3', 'bytes=-5-9', 'pages=1-2'].map((r): [string | null, 'whole'] => [r, 'whole']),
  ];
  for (const [range, span] of asks) assert.deepEqual(askedSpan(range, 100), span, String(range));
  assert.equal(askedSpan('bytes=0-', 0), 'none');
  assert.equal(askedSpan('bytes=-5', 0), 'none');
});

test('tags of files are compared as a browser expects', () => {
  for (const list of ['"a"', 'W/"a"', '"b", "a"', '"b",W/"a"', '*']) assert.ok(alreadyHas(list, '"a"'), list);
  assert.ok(alreadyHas('"a"', 'W/"a"'));
  for (const list of [null, '', '"b"', 'a']) assert.ok(!alreadyHas(list, '"a"'), String(list));
  assert.ok(!alreadyHas('*', null));

  assert.ok(sameFile(null, null));
  assert.ok(sameFile('"a"', '"a"'));
  for (const [asked, tag] of [['"b"', '"a"'], ['W/"a"', 'W/"a"'], ['W/"a"', '"a"'], ['Thu, 31 Dec 2026 12:00:00 GMT', '"a"'], ['"a"', null]] as const) assert.ok(!sameFile(asked, tag), asked);
});
