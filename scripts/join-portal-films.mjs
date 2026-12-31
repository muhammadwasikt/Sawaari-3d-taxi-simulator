/**
 * The two preview films for game portals, from the pictures of scripts/film-shots.mjs with scripts/shots/social.mjs, taken with
 * DENSE=2 at SIZE=1920x1080 and SIZE=1080x1620: no sound, no words, plain cuts.
 *   node scripts/join-portal-films.mjs <wide folder> <portrait folder> docs/launch/crazygames
 */
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const [, , wide, portrait, out] = process.argv;
mkdirSync(out, { recursive: true });
/** Name, first picture, how many of 30 a second. */
const SHOTS = [['neon', 0, 75], ['cairo', 0, 57], ['london', 0, 57], ['boarding', 12, 108], ['paying', 14, 80], ['inside', 0, 60], ['night', 0, 69]];

for (const [name, folder, size] of [['preview-landscape-1920x1080', wide, '1920:1080'], ['preview-portrait-1080x1620', portrait, '1080:1620']]) {
  const inputs = SHOTS.flatMap(([shot, start, count]) => ['-framerate', '30', '-start_number', String(start), '-t', String(count / 30), '-i', `${folder}/${shot}/%04d.jpg`]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${SHOTS.map((_, i) => `[${i}]scale=${size}:in_range=full:out_range=tv,setsar=1,format=yuv420p[s${i}]`).join(';')};${SHOTS.map((_, i) => `[s${i}]`).join('')}concat=n=${SHOTS.length}:v=1:a=0[v]`,
    '-map', '[v]', '-an', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '20', '-maxrate', '9M', '-bufsize', '18M', '-r', '30',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', path.join(out, `${name}.mp4`)], { stdio: 'inherit' });
}
