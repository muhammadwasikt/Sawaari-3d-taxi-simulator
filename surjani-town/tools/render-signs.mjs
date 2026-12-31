// Draws the sign boards with the browser, which joins Nastaliq rightly. node tools/render-signs.mjs <out.png>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './browser.mjs';

const root = new URL('..', import.meta.url).pathname;
const server = http.createServer((q, r) => { try { r.end(fs.readFileSync(path.join(root, decodeURI(q.url)))); } catch { r.writeHead(404).end(); } }).listen(3199);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.goto('http://localhost:3199/tools/signs.html');
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: process.argv[2] });
await browser.close(); server.close();
