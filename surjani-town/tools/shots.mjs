// node tools/shots.mjs [level] [names] [hour] [grey] : stills of fixed places of Sector 1 into $OUT
import fs from 'node:fs';
import { freeze, launch, open, OUT, serve, still } from './browser.mjs';

export const VIEWS = {
  chowrangi: [585, -190, 1.9], service: [300, -262, -1.62], lane: [28, -160, 3.1], tertiary: [14, 60, 0.0],
  west: [-398, 40, 0.0], north: [150, 372, -1.5], bazaar: [250, -98, 1.5], flats: [560, 20, 2.6],
  shopsN: [243, 293, 0.95], shopsW: [-50, 250, 2.75], hotel: [-371, -96, -2.15], shopsE: [458, 303, -0.84], rows: [-243, -170, 0.0], rows2: [-54, 200, 3.1],
};
const [level = 'high', list = '', hour, grey] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch(), jobs = list ? list.split(',') : Object.keys(VIEWS);
await Promise.all([0, 1].map(async () => {
  const { page, errors } = await open(browser, s.url, { level, width: 960, height: 540 });
  await freeze(page);
  for (let n; (n = jobs.shift());) {
    const m = await still(page, `${OUT}/${level}-${n}${hour ? `-${hour}` : ''}.jpg`, VIEWS[n], hour ? { hour: +hour, grey: +(grey ?? 0) } : {});
    console.log(level, n, JSON.stringify(m));
  }
  if (errors.length) console.log('ERRORS', errors);
}));
await browser.close(); s.stop();
