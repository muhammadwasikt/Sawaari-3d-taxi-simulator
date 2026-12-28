#!/usr/bin/env node
/**
 * What the game holds in memory once it drives, by kind, on an imitated phone (800x360, ratio 2.625).
 * Counted from what the game asks WebGL for, so any build can be measured; what a real driver adds
 * is not in it. The canvas is reckoned with four samples and three pictures for the screen.
 *
 * Usage: node scripts/measure-memory.mjs <folder of a build> [low|lowest|light] [city] [seconds of driving] [list]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { autodrive, pretendGpu } from './lib/autodrive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [, , folder, tier = 'low', city = 'metro_central', seconds = '20', list] = process.argv;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp' };

function count() {
  const G = WebGL2RenderingContext.prototype;
  const held = new Map();
  const bound = {};
  const units = [];
  let unit = 0;
  let most = 0;
  const now = () => { let s = 0; for (const h of held.values()) s += h.bytes; most = Math.max(most, s); };
  const wrap = (name, before) => { const f = G[name]; if (f) G[name] = function (...a) { const r = f.apply(this, a); before(a, r, this); return r; }; };
  const SIZE = { 0x8058: 4, 0x8c43: 4, 0x8229: 1, 0x822b: 2, 0x822d: 2, 0x822e: 4, 0x822f: 4, 0x8230: 8, 0x881a: 8, 0x8814: 16, 0x8c3a: 4, 0x81a5: 2, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8cad: 8, 0x8c41: 4, 0x8051: 4, 0x8d62: 2, 0x1908: 4, 0x1907: 3, 0x8d8e: 4, 0x8235: 4, 0x8236: 4, 0x8d70: 16 };
  const per = (f) => SIZE[f] ?? 4;
  wrap('activeTexture', ([u]) => (unit = u));
  wrap('bindTexture', ([t, x]) => { (units[unit] ??= {})[t] = x; });
  const face = (t) => (t >= 0x8515 && t <= 0x851a ? 0x8513 : t);
  const tex = (t) => { const x = units[unit]?.[face(t)]; if (!x) return null; if (!held.has(x)) held.set(x, { kind: 'textures', bytes: 0, what: '' }); return held.get(x); };
  const chain = (w, h, n) => { let s = 0; for (let i = 0; i < n; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i); return s; };
  wrap('texStorage2D', ([t, n, f, w, h]) => { const x = tex(t); if (x) { x.bytes = chain(w, h, n) * per(f) * (t === 0x8513 ? 6 : 1); x.what = `${w}x${h} ${n} levels ${f.toString(16)}`; now(); } });
  wrap('texStorage3D', ([t, n, f, w, h, d]) => { const x = tex(t); if (x) { x.bytes = chain(w, h, n) * d * per(f); x.what = `${w}x${h}x${d} ${n} levels ${f.toString(16)}`; now(); } });
  wrap('texImage2D', (a) => { const x = tex(a[0]); if (!x) return; const [w, h] = a.length > 6 ? [a[3], a[4]] : [a[5]?.width ?? 0, a[5]?.height ?? 0]; if (a[1] === 0) x.bytes = w * h * per(a[2]); else x.bytes += w * h * per(a[2]); x.what = `${w}x${h}`; now(); });
  wrap('generateMipmap', ([t]) => { const x = tex(t); if (x && !/levels/.test(x.what)) x.bytes = Math.round(x.bytes * 4 / 3); });
  wrap('compressedTexSubImage2D', () => {});
  wrap('deleteTexture', ([x]) => held.delete(x));
  wrap('bindBuffer', ([t, b]) => (bound[t] = b));
  wrap('bufferData', ([t, d]) => { if (bound[t]) held.set(bound[t], { kind: 'geometry', bytes: typeof d === 'number' ? d : (d?.byteLength ?? 0), what: '' }); now(); });
  wrap('deleteBuffer', ([b]) => held.delete(b));
  wrap('bindRenderbuffer', ([, b]) => (bound.rb = b));
  const rb = (w, h, f, n) => { if (bound.rb) held.set(bound.rb, { kind: 'targets', bytes: w * h * per(f) * Math.max(1, n), what: `renderbuffer ${w}x${h} x${n}` }); now(); };
  wrap('renderbufferStorage', ([, f, w, h]) => rb(w, h, f, 1));
  wrap('renderbufferStorageMultisample', ([, n, f, w, h]) => rb(w, h, f, n));
  wrap('deleteRenderbuffer', ([b]) => held.delete(b));
  wrap('framebufferTexture2D', ([, , t, x]) => { const h = held.get(x); if (h) h.kind = 'targets'; });
  const make = WebAssembly.instantiate;
  const wasm = [];
  WebAssembly.instantiate = async (...a) => { const r = await make(...a); const m = (r.instance ?? r).exports.memory; if (m) wasm.push(m); return r; };
  window.__held = () => {
    const out = { textures: 0, targets: 0, geometry: 0 };
    for (const h of held.values()) out[h.kind] += h.bytes;
    const c = document.getElementById('sawari-canvas');
    const gl = c.getContext('webgl2');
    const n = gl.getContextAttributes().antialias ? 4 : 1;
    out.canvas = c.width * c.height * (n > 1 ? 8 * n + 12 : 16);
    out.wasm = wasm.reduce((s, m) => s + m.buffer.byteLength, 0);
    out.heap = performance.memory.usedJSHeapSize;
    out.most = most;
    out.size = `${c.width}x${c.height} x${n}`;
    out.list = [...held.values()].filter((h) => h.kind !== 'geometry').sort((a, b) => b.bytes - a.bytes).slice(0, 40).map((h) => `${(h.bytes / 1e6).toFixed(1)} ${h.kind} ${h.what}`);
    return out;
  };
}

const server = http.createServer((q, r) => {
  const full = path.join(folder, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html').replace(/^\/play$/, '/play.html'));
  if (!fs.existsSync(full)) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': TYPES[path.extname(full)] ?? 'application/octet-stream' }).end(fs.readFileSync(full));
});
await new Promise((done) => server.listen(0, done));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: 800, height: 360 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
await page.route(/googletagmanager|google-analytics|firestore\.googleapis/, (r) => r.abort());
await page.addInitScript(pretendGpu, { graphicsQuality: tier === 'light' ? 'auto' : tier });
await page.addInitScript((t) => localStorage.setItem('sawari_auto_quality_v1', t), tier === 'light' ? 'lowest' : tier);
await page.addInitScript(count);
await page.goto(`http://localhost:${server.address().port}${fs.existsSync(path.join(folder, 'play.html')) ? '/play' : '/'}?debug=1&autostart=1&city=${city}${tier === 'light' ? '&light=1' : ''}${process.env.LOOK ? `&look=${process.env.LOOK}` : ''}`);
await page.waitForFunction(() => window.__sawariEngine && document.body.dataset.state === 'playing', null, { timeout: 180000 });
await page.waitForTimeout(16000);
await page.evaluate(autodrive);
await page.evaluate((s) => { const e = window.__sawariEngine; for (let i = 0; i < s * 30; i++) { if (!e.jobs.activeJob) e.acceptDispatchOffer(); window.__step(i % 15 === 0, 10); } window.gc?.(); }, Number(seconds));
await page.waitForTimeout(1500);
const r = await page.evaluate(() => { window.gc?.(); return window.__held(); });
const mb = (v) => Math.round(v / 1e5) / 10;
const { size, most, list: big, ...kinds } = r;
const gpu = kinds.textures + kinds.targets + kinds.geometry + kinds.canvas;
console.log(path.basename(folder), tier, JSON.stringify({ ...Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, mb(v)])), gpu: mb(gpu), all: mb(gpu + kinds.wasm + kinds.heap), most: mb(most), size }));
if (list) console.log(big.join('\n'));
await browser.close();
server.close();
