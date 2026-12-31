// node tools/shots.mjs [level] [names] [hour] [grey] : stills of fixed places of Sector 1 into $OUT
import fs from 'node:fs';
import { freeze, launch, open, OUT, serve, still } from './browser.mjs';

export const VIEWS = {
  laneA: [63, 81, 1.51], laneB: [-126, -23, 1.52], laneC: [361, -106, 3.12], laneD: [69, 192, -1.63], laneE: [429, 116, -1.63],
  market: [-325, -89, 1.51], market2: [-141, 240, -1.63], market3: [331, -54, 1.51], chowrangi: [585, -190, 1.9], service: [300, -250, -1.62],
  west: [-411, -121, 3.07], north: [150, 372, -1.5], flats: [560, 20, 2.6], main: [-46, 214, 3.1],
};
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
