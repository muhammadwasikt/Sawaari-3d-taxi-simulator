/**
 * Joins the pictures and sound of scripts/film-shots.mjs to the clips that SawariSocial.tsx is cut from.
 *   node promo-video/scripts/join-social-clips.mjs <folder> <wide|upright>
 */
import { mkdirSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const [folder, shape] = process.argv.slice(2);
const out = new URL(`../public/clips/${shape}/`, import.meta.url).pathname;
mkdirSync(out, { recursive: true });
for (const name of readdirSync(folder, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
  const sound = `${folder}/${name}.wav`;
  const heard = existsSync(sound);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${folder}/${name}/%04d.jpg`, ...(heard ? ['-i', sound] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '13', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', `${out}${name}.mp4`], { stdio: 'inherit' });
  console.log('ok  ', shape, name, heard ? '' : '(no sound)');
}
