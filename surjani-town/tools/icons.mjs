// node tools/icons.mjs : icon.svg -> public/play/icon-*.png
import fs from 'node:fs';
import { launch } from './browser.mjs';

const svg = fs.readFileSync(new URL('icon.svg', import.meta.url), 'utf8'), b = await launch(), page = await b.newPage();
for (const [name, size, zoom] of [['icon-180', 180, 1], ['icon-192', 192, 1], ['icon-512', 512, 1], ['icon-mask-512', 512, 0.86]]) {
  await page.setViewportSize({ width: size, height: size });
  // A mask may cut a fifth off at each side: the drawing gets smaller, ground and road go on to the edge
  await page.setContent(`<style>body{margin:0;background:linear-gradient(#8e2a1f 72%,#2a1a17 0)}svg{display:block;width:${size}px;height:${size}px;transform:scale(${zoom})}</style>${svg}`);
  await page.screenshot({ path: new URL(`../public/play/${name}.png`, import.meta.url).pathname });
}
await b.close();
