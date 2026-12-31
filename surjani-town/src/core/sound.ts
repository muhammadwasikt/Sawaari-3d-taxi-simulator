import { settings } from './settings.ts';

const PITCH: Record<string, [low: number, high: number, wave: OscillatorType]> = { motorcycle: [34, 118, 'sawtooth'], rickshaw: [30, 92, 'sawtooth'], hatchback: [26, 84, 'triangle'], van: [24, 74, 'triangle'] };
const HORN: Record<string, number[]> = { motorcycle: [520, 655], rickshaw: [410, 415], hatchback: [440, 554], van: [370, 466] };

/** Engine, horn and the air of the street, made on the spot: no files to load */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private engine: { a: OscillatorNode; b: OscillatorNode; g: GainNode; f: BiquadFilterNode } | null = null;
  private horn: { o: OscillatorNode[]; g: GainNode } | null = null;
  private step = 0;

  /** Browsers allow sound only after a touch or a key */
  wake(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    this.out = this.ctx.createGain();
    this.out.connect(this.ctx.destination);
    // Far traffic and wind: soft brown noise
    const n = this.ctx.sampleRate * 3, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
    let v = 0;
    for (let i = 0; i < n; i++) { v = v * 0.992 + (Math.random() * 2 - 1) * 0.03; d[i] = v * Math.min(1, i / 9000, (n - i) / 9000); }
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b; s.loop = true; g.gain.value = 0.35;
    s.connect(g).connect(this.out); s.start();
  }
  /** Engine and horn fall silent; the street goes on behind the menus */
  hush(): void { this.update(null, 0, 1, 0, false, 0); }
  sleep(): void { void this.ctx?.suspend(); }

  /** Menus answer: a wooden tick for moving, two notes for yes, one falling for back */
  tick(kind: 'move' | 'ok' | 'back' | 'given' | 'win' | 'lose' | 'coin'): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.out.gain.value = settings.get().sound;
    const notes = { move: [[1250, 0, 0.03]], ok: [[587, 0, 0.09], [880, 0.07, 0.16]], back: [[660, 0, 0.07], [440, 0.05, 0.12]], given: [[784, 0, 0.12], [1175, 0.09, 0.3]], coin: [[1568, 0, 0.05], [2093, 0.03, 0.09]], lose: [[392, 0, 0.25], [330, 0.2, 0.25], [262, 0.4, 0.6]],
      win: [[587, 0, 0.16], [740, 0.13, 0.16], [880, 0.26, 0.16], [1175, 0.39, 0.7], [880, 0.39, 0.7], [587, 0.39, 0.9]] }[kind];
    for (const [f, at, long] of notes) {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(kind === 'move' ? 0.05 : 0.11, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
      o.connect(g).connect(this.out); o.start(t); o.stop(t + long + 0.02);
    }
  }

  /** A small brass bell, `away` metres off; pan -1 left to 1 right */
  bell(away: number, pan: number, dull: boolean): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const v = 0.2 * Math.max(0, 1 - away / 200) ** 2.2;
    if (v < 0.0008) return;
    const p = c.createStereoPanner(), f = c.createBiquadFilter(), t = c.currentTime;
    p.pan.value = pan * 0.9; f.type = 'lowpass'; f.frequency.value = Math.max(1500, 9000 - away * 45) * (dull ? 0.55 : 1); // what is behind sounds duller
    f.connect(p).connect(this.out);
    for (const [h, a, long] of [[1, 1, 0.7], [2.76, 0.5, 0.35], [5.4, 0.25, 0.16]]) for (const at of [0, 0.13]) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = 1180 * h * (at ? 1.012 : 1); g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(v * a, t + at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + at + long);
      o.connect(g).connect(f); o.start(t + at); o.stop(t + at + long + 0.02);
    }
  }

  /** Something heard from a place: the drum of a wedding, a horn, a goat */
  from(what: 'beat' | 'beat2' | 'horn' | 'bleat', away: number, pan: number): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const v = Math.max(0, 1 - away / 90) ** 2;
    if (v < 0.004) return;
    const t = c.currentTime, p = c.createStereoPanner(), g = c.createGain();
    p.pan.value = pan * 0.8; g.connect(p).connect(this.out);
    if (what === 'beat' || what === 'beat2') { // the deep skin and the thin one
      const o = c.createOscillator(), low = what === 'beat';
      o.frequency.setValueAtTime(low ? 150 : 420, t); o.frequency.exponentialRampToValueAtTime(low ? 62 : 300, t + 0.09);
      g.gain.setValueAtTime(v * (low ? 0.5 : 0.13), t); g.gain.exponentialRampToValueAtTime(0.0001, t + (low ? 0.26 : 0.08));
      o.connect(g); o.start(t); o.stop(t + 0.3);
    } else if (what === 'horn') {
      for (const q of [520, 655]) for (const at of [0, 0.22]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = q; o.connect(g); o.start(t + at); o.stop(t + at + 0.15); }
      g.gain.value = v * 0.07;
    } else { // a bleat: a rough voice that trembles, through a narrow throat
      const o = c.createOscillator(), f = c.createBiquadFilter(), w = c.createOscillator(), d = c.createGain(), long = 0.75;
      o.type = 'sawtooth'; o.frequency.setValueAtTime(330, t); o.frequency.linearRampToValueAtTime(410, t + 0.12); o.frequency.linearRampToValueAtTime(300, t + long);
      f.type = 'bandpass'; f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1500, t + 0.15); f.Q.value = 2.2;
      w.frequency.value = 9; d.gain.value = v * 0.13; w.connect(d).connect(g.gain);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v * 0.26, t + 0.06); g.gain.setValueAtTime(v * 0.26, t + long * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + long);
      o.connect(f).connect(g); o.start(t); w.start(t); o.stop(t + long); w.stop(t + long);
    }
  }

  private tap(): void {
    const c = this.ctx!, n = 900, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = b; f.type = 'lowpass'; f.frequency.value = 900 + Math.random() * 500; g.gain.value = 0.16;
    s.connect(f).connect(g).connect(this.out); s.start();
  }

  update(kind: string | null, speed: number, top: number, gas: number, horn: boolean, walked: number): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    this.out.gain.setTargetAtTime(settings.get().sound, t, 0.1);
    if (!kind) { this.step += walked; if (this.step > 0.78) { this.step = 0; this.tap(); } }
    if (kind && !this.engine) {
      const a = c.createOscillator(), b = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      a.type = PITCH[kind][2]; b.type = 'square'; g.gain.value = 0; f.type = 'lowpass';
      a.connect(f); b.connect(f); f.connect(g).connect(this.out); a.start(); b.start();
      this.engine = { a, b, g, f };
    } else if (!kind && this.engine) {
      const e = this.engine; this.engine = null;
      e.g.gain.setTargetAtTime(0, t, 0.08); e.a.stop(t + 0.5); e.b.stop(t + 0.5);
    }
    if (kind && this.engine) {
      const [lo, hi] = PITCH[kind], v = Math.abs(speed) / top, gears = kind === 'motorcycle' ? 4 : 3, k = v * gears, turn = v > 0.98 ? 1 : 0.25 + 0.75 * (k - Math.floor(k)) + 0.1 * Math.floor(k) / gears;
      const f = lo + (hi - lo) * (v < 0.02 ? 0.05 + Math.abs(gas) * 0.2 : turn);
      this.engine.a.frequency.setTargetAtTime(f, t, 0.06); this.engine.b.frequency.setTargetAtTime(f * 0.501, t, 0.06);
      this.engine.f.frequency.setTargetAtTime(260 + 900 * Math.abs(gas) + 500 * v, t, 0.08);
      this.engine.g.gain.setTargetAtTime(0.045 + 0.05 * Math.abs(gas) + 0.03 * v, t, 0.08);
    }
    if (horn && kind && !this.horn) {
      const g = c.createGain(); g.gain.value = 0.09; g.connect(this.out);
      this.horn = { g, o: HORN[kind].map((q) => { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = q; o.connect(g); o.start(); return o; }) };
    } else if (!(horn && kind) && this.horn) { const h = this.horn; this.horn = null; h.g.gain.setTargetAtTime(0, t, 0.02); for (const o of h.o) o.stop(t + 0.2); }
  }
}
