#!/usr/bin/env node
/**
 * Makes the two films of the start page and their first pictures out of what film-shots.mjs has filmed.
 * Usage: node scripts/join-home-film.mjs <folder of the shots> [out-dir]      Needs ffmpeg, and sharp in TOOLS_DIR.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { SHOTS } from './shots/home.mjs';

const sharp = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'))('sharp');
const [, , folder, out = 'public/assets/site'] = process.argv;
const all = path.join(folder, 'all');
fs.rmSync(all, { recursive: true, force: true });
fs.mkdirSync(all);
let n = 0;
for (const name of Object.keys(SHOTS)) for (const f of fs.readdirSync(path.join(folder, name)).sort()) fs.copyFileSync(path.join(folder, name, f), path.join(all, `${String(n++).padStart(4, '0')}.jpg`));
const film = (file, crf, more = []) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '24', '-i', path.join(all, '%04d.jpg'), ...more, '-c:v', 'libx264', '-preset', 'slow', '-crf', crf, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(out, file)]);
film('home-film.mp4', '31');
film('home-film-phone.mp4', '31', ['-vf', 'crop=576:720:392:0']);
const first = path.join(all, '0000.jpg');
await sharp(first).webp({ quality: 70, effort: 6 }).toFile(path.join(out, 'home-poster.webp'));
await sharp(first).extract({ left: 392, top: 0, width: 576, height: 720 }).webp({ quality: 68, effort: 6 }).toFile(path.join(out, 'home-poster-phone.webp'));
console.log(n, 'pictures,', (n / 24).toFixed(1), 's');
