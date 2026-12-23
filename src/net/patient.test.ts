import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { NotReached, onWeakConnection, patientBytes, patientJson } from './patient';

const DATA = Buffer.from(Array.from({ length: 200000 }, (_, i) => (i * 31) % 251));

async function serve(answer: (n: number, req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<{ url: string; asked: string[]; close: () => void }> {
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    asked.push(String(req.headers.range ?? 'all'));
    answer(asked.length, req, res);
  });
  await new Promise<void>((done) => server.listen(0, done));
  return { url: `http://localhost:${(server.address() as AddressInfo).port}/file.bin`, asked, close: () => server.close() };
}
const whole = (res: http.ServerResponse) => res.writeHead(200, { 'content-length': DATA.length, 'accept-ranges': 'bytes', etag: '"a"' }).end(DATA);

test('asks again after a broken connection and a wrong answer, and says so', async () => {
  const told: boolean[] = [];
  onWeakConnection((weak) => told.push(weak));
  const s = await serve((n, _, res) => (n === 1 ? res.destroy() : n === 2 ? res.writeHead(500).end('no') : whole(res)));
  const { bytes } = await patientBytes(s.url);
  assert.ok(DATA.equals(bytes));
  assert.deepEqual(told, [false, true, false]);
  onWeakConnection(() => {});
  s.close();
});

test('goes on where it stopped', async () => {
  const s = await serve((n, req, res) => {
    if (n === 1) {
      res.writeHead(200, { 'content-length': DATA.length, 'accept-ranges': 'bytes', etag: '"a"' });
      res.write(DATA.subarray(0, 120000), () => setTimeout(() => res.destroy(), 60));
      return;
    }
    const from = Number(/bytes=(\d+)-/.exec(String(req.headers.range))![1]);
    res.writeHead(206, { 'content-length': DATA.length - from, 'content-range': `bytes ${from}-${DATA.length - 1}/${DATA.length}`, etag: '"a"' }).end(DATA.subarray(from));
  });
  const { bytes } = await patientBytes(s.url);
  assert.ok(DATA.equals(bytes));
  assert.match(s.asked[1], /bytes=\d{3,}-/);
  s.close();
});

test('starts anew when the halves cannot be joined', async () => {
  const s = await serve((n, _, res) => {
    if (n > 1) return void whole(res);
    res.writeHead(200, { 'content-length': DATA.length });
    res.write(DATA.subarray(0, 50000), () => setTimeout(() => res.destroy(), 60));
  });
  const { bytes } = await patientBytes(s.url);
  assert.ok(DATA.equals(bytes));
  assert.equal(s.asked[1], 'all');
  s.close();
});

test('gives up when told how often, or when the file is gone', async () => {
  const s = await serve((_, __, res) => res.writeHead(503).end());
  await assert.rejects(patientBytes(s.url, { tries: 2 }), (e: NotReached) => e instanceof NotReached && e.status === 503 && !/http/.test(e.message));
  assert.equal(s.asked.length, 2);
  s.close();
  const gone = await serve((_, __, res) => res.writeHead(404).end());
  await assert.rejects(patientBytes(gone.url), (e: NotReached) => e.status === 404);
  gone.close();
});

test('a page in place of the data is not taken for it', async () => {
  const s = await serve((n, _, res) => res.writeHead(200).end(n === 1 ? '<html>Log in to the network</html>' : '{"a":1}'));
  assert.deepEqual(await patientJson(s.url), { a: 1 });
  s.close();
});
