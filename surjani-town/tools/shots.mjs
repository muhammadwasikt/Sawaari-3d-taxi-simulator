// node tools/shots.mjs [level] [names] [hour] [grey] : stills of fixed places of Sector 1 into $OUT
import fs from 'node:fs';
import { freeze, launch, open, OUT, serve, still } from './browser.mjs';
import { VIEWS } from './views.mjs';

const [level = 'high', list = '', hour, grey] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const s = await serve(), browser = await launch(), jobs = list ? list.split(',') : Object.keys(VIEWS);
await Promise.all([0, 1].map(async () => {
  const { page, errors } = await open(browser, s.url, { level, width: 960, height: 540 });
  await freeze(page);
  for (let n; (n = jobs.shift());) {
    const m = await still(page, `${OUT}/${level}-${n}${hour ? `-${hour}` : ''}.jpg`, VIEWS[n], { hour: +(hour ?? 9), grey: +(grey ?? 0.15) });
    console.log(level, n, JSON.stringify(m));
  }
  if (errors.length) console.log('ERRORS', errors);
}));
await browser.close(); s.stop();
