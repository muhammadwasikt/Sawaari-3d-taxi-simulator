import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';
import { buildSite } from './site/build.ts';

/** After the build: packs the .bin files (hosts do not compress them) and writes the service worker with the list of all files of the game. */
export function offline(): Plugin {
  let out = '';
  return {
    name: 'surjani-offline', apply: 'build',
    configResolved(c) { out = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      const files: Record<string, string> = {};
      const walk = (dir: string) => {
        for (const e of fs.readdirSync(path.join(out, dir), { withFileTypes: true })) {
          const at = `${dir}/${e.name}`, full = path.join(out, at);
          if (e.isDirectory()) { walk(at); continue; }
          if (at.endsWith('.bin')) { const b = fs.readFileSync(full); if (b[0] !== 0x1f || b[1] !== 0x8b) fs.writeFileSync(full, gzipSync(b, { level: 9 })); }
          if (!/^\/(play|packs|textures)\//.test(at) || at === '/play/sw.js' || /^\/(packs\/(folk|sky)|textures\/fine)\//.test(at)) continue; // the sample's files are fetched only by who opens the sample
          files[at === '/play/index.html' ? '/play/' : at] = createHash('sha256').update(fs.readFileSync(full)).digest('hex').slice(0, 12);
        }
      };
      buildSite(out);
      walk('');
      fs.writeFileSync(path.join(out, 'play/sw.js'), fs.readFileSync(path.join(import.meta.dirname, 'src/pwa/sw.js'), 'utf8').replace('__FILES__', JSON.stringify(files)));
    },
  };
}
