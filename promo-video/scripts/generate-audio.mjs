/**
 * Music and signs of the films, all of it reckoned here: no recording of anybody else is in it.
 *   node promo-video/scripts/generate-audio.mjs            the first film, 80 s
 *   node promo-video/scripts/generate-audio.mjs wide       for social media, to the cuts of src/socialCuts.json
 *   node promo-video/scripts/generate-audio.mjs upright
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const OUT_DIR = path.resolve(process.cwd(), 'promo-video/public/audio');
fs.mkdirSync(OUT_DIR, { recursive: true });

const FILM = process.argv[2];
const cuts = FILM ? JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'promo-video/src/socialCuts.json'), 'utf8'))[FILM] : null;

const SAMPLE_RATE = cuts ? 48000 : 44100;
const DURATION_SEC = cuts ? cuts.reduce((n, c) => n + c[1], 0) / 2 : 80;
const TOTAL_SAMPLES = SAMPLE_RATE * DURATION_SEC;
const BPM = cuts ? 120 : 124;
const BEAT = 60 / BPM;

const left = new Float32Array(TOTAL_SAMPLES);
const right = new Float32Array(TOTAL_SAMPLES);

function clamp(v) {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

function addStereo(idx, l, r = l) {
  if (idx < 0 || idx >= TOTAL_SAMPLES) return;
  left[idx] += l;
  right[idx] += r;
}

// Deterministic pseudo-random noise
let seed = 42197;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 0xffffffff) * 2 - 1;
}

// Helper: punchy kick drum
function addKick(startSec, gain = 0.58) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(0.24 * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 148 * Math.exp(-t * 24) + 46;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.exp(-t * 14);
    const click = Math.exp(-t * 220) * 0.25;
    const val = (Math.sin(phase) * env + click) * gain;
    addStereo(s0 + i, val, val);
  }
}

// Helper: tight snare / clap
function addSnare(startSec, gain = 0.22) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(0.16 * SAMPLE_RATE);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const n = rand();
    lp += (n - lp) * 0.35;
    const body = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 28) * 0.35;
    const env = Math.exp(-t * 22);
    const val = ((n - lp * 0.6) * env * 0.75 + body) * gain;
    addStereo(s0 + i, val * 0.96, val * 1.04);
  }
}

// Helper: crisp hi-hat
function addHat(startSec, gain = 0.08, open = false) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor((open ? 0.14 : 0.045) * SAMPLE_RATE);
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const n = rand();
    const hp = n - prev;
    prev = n * 0.7;
    const env = Math.exp(-t * (open ? 24 : 95));
    const pan = (i & 1) ? 1.06 : 0.94;
    addStereo(s0 + i, hp * env * gain * pan, hp * env * gain * (2 - pan));
  }
}

// Helper: warm saw-like bass note
function addBassNote(startSec, durSec, freq, gain = 0.22) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const saw = 2 * ((freq * t) % 1) - 1;
    const sub = Math.sin(2 * Math.PI * freq * t);
    const raw = saw * 0.52 + sub * 0.58;
    lp += (raw - lp) * 0.16;
    const env = Math.min(1, t * 80) * Math.exp(-t * 4.5);
    const v = lp * env * gain;
    addStereo(s0 + i, v, v);
  }
}

// Helper: sparkling synth pluck/arp
function addPluck(startSec, durSec, freq, gain = 0.09, pan = 0) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  const lG = 0.5 * (1 - pan * 0.75);
  const rG = 0.5 * (1 + pan * 0.75);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const mod = Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t * 16) * 0.8;
    const tone = Math.sin(2 * Math.PI * freq * t + mod);
    const env = Math.min(1, t * 140) * Math.exp(-t * 7.5);
    const v = tone * env * gain;
    addStereo(s0 + i, v * lG * 2, v * rG * 2);
  }
}

// Helper: lush pad chord
function addPad(startSec, durSec, freqs, gain = 0.055) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const att = Math.min(1, t / 0.35);
    const rel = Math.min(1, (durSec - t) / 0.5);
    const env = att * Math.max(0, rel);
    let sumL = 0;
    let sumR = 0;
    for (let fIdx = 0; fIdx < freqs.length; fIdx++) {
      const f = freqs[fIdx];
      const detune = (fIdx - 1) * 0.35;
      sumL += Math.sin(2 * Math.PI * (f - detune) * t);
      sumR += Math.sin(2 * Math.PI * (f + detune) * t);
    }
    addStereo(s0 + i, (sumL / freqs.length) * env * gain, (sumR / freqs.length) * env * gain);
  }
}

// Helper: cinematic whoosh
function addWhoosh(centerSec, gain = 0.2) {
  const dur = 0.55;
  const s0 = Math.floor((centerSec - dur * 0.55) * SAMPLE_RATE);
  const len = Math.floor(dur * SAMPLE_RATE);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const env = Math.sin(Math.PI * u) ** 2;
    const cutoff = 0.02 + u * 0.42;
    const n = rand();
    lp += (n - lp) * cutoff;
    const pan = -0.5 + u;
    addStereo(s0 + i, lp * env * gain * (1 - pan * 0.45), lp * env * gain * (1 + pan * 0.45));
  }
}

// Helper: crisp cash/achievement chime
function addChime(startSec, notes = [880, 1174.66, 1567.98], gain = 0.14) {
  notes.forEach((f, idx) => addPluck(startSec + idx * 0.075, 0.55, f, gain, idx % 2 === 0 ? -0.3 : 0.3));
}

// Helper: crisp UI click pop
function addClickPop(startSec, gain = 0.22) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(0.065 * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 960 * Math.exp(-t * 32) + 260;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.exp(-t * 58);
    const val = Math.sin(phase) * env * gain;
    addStereo(s0 + i, val, val);
  }
}

// Helper: grounded collision impact thud
function addImpactThud(startSec, gain = 0.55) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(0.42 * SAMPLE_RATE);
  let phase = 0;
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 120 * Math.exp(-t * 14) + 36;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const n = rand();
    lp += (n - lp) * 0.14;
    const env = Math.exp(-t * 7.5);
    const val = (Math.sin(phase) * 0.72 + lp * 0.55) * env * gain;
    addStereo(s0 + i, val, val);
  }
}

// Helper: subtle police siren sting
function addSirenSting(startSec, durSec = 4.6, gain = 0.062) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, t / 0.25) * Math.min(1, (durSec - t) / 0.75);
    const freq = 670 + Math.sin(2 * Math.PI * 1.45 * t) * 210;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const v = Math.sin(phase) * env * gain;
    addStereo(s0 + i, v * 0.9, v * 1.1);
  }
}

// Helper: rising tension sweep
function addRiser(startSec, durSec, gain = 0.16) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  let lp = 0;
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const t = i / SAMPLE_RATE;
    const freq = 140 * Math.pow(6, u);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const n = rand();
    lp += (n - lp) * (0.04 + u * 0.45);
    const env = u * u;
    const v = (lp * 0.65 + Math.sin(phase) * 0.35) * env * gain;
    addStereo(s0 + i, v, v);
  }
}

// Progression in D minor -> Bb -> F -> C
const progression = [
  { root: 73.42, chord: [293.66, 349.23, 440.0, 587.33] }, // Dm
  { root: 58.27, chord: [233.08, 293.66, 349.23, 466.16] }, // Bb
  { root: 87.31, chord: [261.63, 349.23, 440.0, 523.25] }, // F
  { root: 65.41, chord: [261.63, 329.63, 392.0, 523.25] }, // C
];

function firstFilm() {
  const totalBeats = Math.floor(DURATION_SEC / BEAT);
  const barSec = BEAT * 4;
  const totalBars = Math.ceil(DURATION_SEC / barSec);

  // Pads & bass & arpeggio
  for (let bar = 0; bar < totalBars; bar++) {
    const tBar = bar * barSec;
    if (tBar >= DURATION_SEC) break;
    const p = progression[bar % progression.length];
    const isIntro = tBar < 4.8;
    const isPolice = tBar >= 47.0 && tBar < 61.0;
    const isOutro = tBar >= 74.0;

    addPad(tBar, Math.min(barSec, DURATION_SEC - tBar), p.chord, isIntro ? 0.065 : isPolice ? 0.04 : 0.055);

    if (!isIntro && !isOutro) {
      // Driving 8th-note bass
      for (let e = 0; e < 8; e++) {
        const tb = tBar + e * (BEAT * 0.5);
        if (tb >= DURATION_SEC - 0.5) break;
        const accent = e % 2 === 0 ? 0.21 : 0.14;
        const f = e === 7 ? p.root * 1.122 : p.root;
        addBassNote(tb, BEAT * 0.42, f, isPolice ? accent * 0.95 : accent);
      }

      // Bright arpeggio melody
      for (let s = 0; s < 8; s++) {
        const ts = tBar + s * (BEAT * 0.5);
        if (ts >= DURATION_SEC - 0.8) break;
        const note = p.chord[s % p.chord.length] * (s >= 6 ? 2 : 1);
        addPluck(ts, 0.28, note, isPolice ? 0.042 : 0.075, Math.sin(s * 0.9) * 0.6);
      }
    } else if (isOutro) {
      addBassNote(tBar, Math.min(barSec, DURATION_SEC - tBar), 73.42, 0.2);
    }
  }

  // Drums
  for (let b = 0; b < totalBeats; b++) {
    const tb = b * BEAT;
    if (tb >= DURATION_SEC - 1.2) break;
    const isIntro = tb < 4.8;
    const isOutro = tb >= 74.0;
    if (isIntro) {
      if (b % 2 === 0) addKick(tb, 0.25);
      continue;
    }
    if (isOutro) {
      if (b === Math.floor(74.0 / BEAT)) addKick(tb, 0.65);
      continue;
    }
    addKick(tb, 0.52);
    if (b % 2 === 1) addSnare(tb, 0.22);
    addHat(tb + BEAT * 0.5, 0.075, b % 4 === 3);
    if (b % 2 === 0) addHat(tb + BEAT * 0.25, 0.045, false);
    addHat(tb + BEAT * 0.75, 0.04, false);
  }

  // Signature trailer transitions & synced gameplay-guide SFX cues
  addRiser(2.4, 2.4, 0.17);
  addWhoosh(5.0, 0.22);
  addClickPop(6.6, 0.24); // Click on Start Shift
  addWhoosh(8.4, 0.18);
  addWhoosh(11.0, 0.2);
  addClickPop(13.4, 0.26); // Click on Accept Ride (+5)
  addChime(13.55, [784, 1046.5, 1318.5], 0.13); // Dispatch accepted (+5 Priority)
  addWhoosh(18.0, 0.2);
  addWhoosh(21.8, 0.16); // Switch to live driving reel
  addWhoosh(26.0, 0.2);
  addChime(28.5, [659.25, 987.77, 1318.5], 0.12); // Passenger boarding chime
  addWhoosh(33.0, 0.2);
  addWhoosh(35.8, 0.17);
  addChime(37.6, [880, 1174.66], 0.13); // Dropoff zone arrival
  addWhoosh(40.0, 0.2);
  addChime(41.4, [880, 1108.73, 1318.51, 1760], 0.15); // Driver payout 85% chime!
  addChime(44.0, [1046.5, 1318.5, 1567.98], 0.12); // Achievement unlocked sparkle
  addRiser(45.5, 1.5, 0.17);
  addImpactThud(47.1, 0.52); // Accident impact!
  addSirenSting(47.4, 4.8, 0.068); // Police pursuit & EMS siren
  addWhoosh(51.4, 0.2);
  addWhoosh(54.2, 0.18);
  addChime(57.2, [587.33, 440], 0.14); // Fine handover alert ($150)
  addWhoosh(61.0, 0.22);
  addWhoosh(64.5, 0.18);
  addWhoosh(68.0, 0.2);
  addWhoosh(71.0, 0.18);
  addWhoosh(74.0, 0.24);
  addChime(74.2, [587.33, 880, 1174.66], 0.13); // Grand finale sting
}

// A chord of saws that opens at once: what carries the beat
function addStab(startSec, durSec, freqs, gain) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durSec * SAMPLE_RATE);
  let [lpL, lpR] = [0, 0];
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    let [l, r] = [0, 0];
    for (const f of freqs) {
      l += ((f * 0.996 * t) % 1) + ((f * 1.003 * t) % 1) - 1;
      r += ((f * 1.004 * t) % 1) + ((f * 0.997 * t) % 1) - 1;
    }
    const cutoff = 0.05 + 0.3 * Math.exp(-t * 9);
    lpL += (l - lpL) * cutoff;
    lpR += (r - lpR) * cutoff;
    const env = Math.min(1, t * 200) * Math.exp(-t * 5) * Math.min(1, (durSec - t) * 60);
    addStereo(s0 + i, (lpL / freqs.length) * env * gain, (lpR / freqs.length) * env * gain);
  }
}

function addCrash(startSec, gain = 0.12) {
  const s0 = Math.floor(startSec * SAMPLE_RATE);
  let [pl, pr] = [0, 0];
  for (let i = 0; i < 1.6 * SAMPLE_RATE; i++) {
    const [a, b] = [rand(), rand()];
    const env = Math.exp((-i / SAMPLE_RATE) * 3.4) * gain;
    addStereo(s0 + i, (a - pl) * env, (b - pr) * env);
    [pl, pr] = [a * 0.8, b * 0.8];
  }
}

/** Every cut falls on a beat; the music is thin under the accident and full again for the night. */
function socialFilm() {
  const starts = {};
  let at = 0;
  for (const [name, beats] of cuts) {
    starts[name] = at;
    at += beats;
  }
  const thin = (b) => b >= starts.medics && b < starts.night;
  const over = (b) => b >= starts.end;

  // First all that sounds, then it gives way to every kick, then the drums
  for (let b = 0; b < at; b++) {
    const p = progression[Math.floor(b / 4) % 4];
    const t = b * BEAT;
    if (over(b)) continue;
    if (b % 4 === 0) addPad(t, Math.min(4 * BEAT + 0.3, DURATION_SEC - t), p.chord, 0.07);
    if (thin(b)) {
      addBassNote(t, BEAT * 0.9, p.root, 0.16);
      continue;
    }
    for (const [q, g] of [[0.25, 0.7], [0.5, 1], [0.75, 0.8]]) addBassNote(t + q * BEAT, BEAT * 0.24, p.root * (q === 0.5 ? 2 : 1), 0.3 * g);
    for (const q of b % 4 === 3 ? [0, 0.75] : b % 2 ? [0.5] : [0.75]) addStab(t + q * BEAT, BEAT * 0.7, p.chord, 0.2);
    // The tune: from the offer on, four notes a beat
    if (b >= starts.offer || b < 4) for (let q = 0; q < 4; q++) addPluck(t + q * BEAT * 0.25, 0.2, p.chord[[0, 2, 1, 3, 2, 0, 3, 1][(b * 4 + q) % 8]] * 2, 0.045, q % 2 ? 0.6 : -0.6);
  }
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const duck = 2.6 - 1.6 * Math.exp(-((i / SAMPLE_RATE) % BEAT) * 11);
    left[i] *= duck;
    right[i] *= duck;
  }
  for (let b = 0; b < starts.end; b++) {
    const t = b * BEAT;
    if (thin(b)) {
      if ((b - starts.medics) % 2 === 0) addKick(t, 0.42);
      continue;
    }
    addKick(t, 0.5);
    if (b % 2) addSnare(t, 0.3);
    addHat(t + BEAT * 0.5, 0.1, true);
    for (const q of [0.25, 0.75]) addHat(t + BEAT * q, 0.05);
    if (b === starts.offer - 1 || b === starts.garage - 1) for (const q of [0, 0.25, 0.5, 0.75]) addSnare(t + BEAT * q, 0.12 + q * 0.16);
  }
  for (const [name] of cuts) if (starts[name]) addWhoosh(starts[name] * BEAT - 0.04, 0.2);
  for (const name of ['hook', 'offer', 'garage', 'night', 'end']) addCrash(starts[name] * BEAT);
  addImpactThud(0, 0.5);
  addImpactThud(starts.medics * BEAT, 0.5);
  addRiser((starts.night - 4) * BEAT, 4 * BEAT, 0.2);
  addClickPop(starts.offer * BEAT + 1.5, 0.3);
  addChime(starts.offer * BEAT + 1.56, [784, 1046.5, 1318.5], 0.12);
  addChime(starts.paying * BEAT + 2.2, [880, 1108.73, 1318.51, 1760], 0.13);
  // The last chord
  const end = starts.end * BEAT;
  addImpactThud(end, 0.55);
  addKick(end, 0.6);
  addStab(end, 1.6, progression[0].chord, 0.3);
  addPad(end, DURATION_SEC - end, progression[0].chord, 0.1);
  addBassNote(end, 2.5, 73.42, 0.35);
  addChime(end + BEAT, [587.33, 880, 1174.66], 0.12);
}

if (cuts) socialFilm();
else firstFilm();

// Soft master limiter + clean fade in/out
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  const t = i / SAMPLE_RATE;
  const fadeIn = cuts ? 1 : Math.min(1, t / 0.35);
  const fadeOut = Math.min(1, (DURATION_SEC - t) / (cuts ? 1.2 : 1.8));
  const env = fadeIn * Math.max(0, fadeOut);
  left[i] = clamp(Math.tanh(left[i] * 0.92) * env);
  right[i] = clamp(Math.tanh(right[i] * 0.92) * env);
}

// Write 16-bit PCM WAV
const wavPath = '/tmp/sawari_promo_audio.wav';
const dataSize = TOTAL_SAMPLES * 4;
const buf = Buffer.alloc(44 + dataSize);
buf.write('RIFF', 0);
buf.writeUInt32LE(36 + dataSize, 4);
buf.write('WAVE', 8);
buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SAMPLE_RATE, 24);
buf.writeUInt32LE(SAMPLE_RATE * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write('data', 36);
buf.writeUInt32LE(dataSize, 40);

let offset = 44;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  buf.writeInt16LE(Math.round(left[i] * 32767), offset);
  buf.writeInt16LE(Math.round(right[i] * 32767), offset + 2);
  offset += 4;
}
fs.writeFileSync(wavPath, buf);

const mp3Path = path.join(OUT_DIR, cuts ? `social-${FILM}.mp3` : 'soundtrack.mp3');
execFileSync('ffmpeg', ['-y', '-i', wavPath, '-codec:a', 'libmp3lame', '-b:a', '192k', mp3Path], {
  stdio: 'inherit',
});
console.log('GENERATED_AUDIO:', mp3Path, fs.statSync(mp3Path).size, 'bytes');
