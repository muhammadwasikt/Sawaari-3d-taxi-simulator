import type { GameSettings, SurfaceType } from '../types';

const MUTED_KEY = 'sawari_muted_v1';

function localFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  /** Everything from outside the car passes here, so closed windows can muffle it. */
  private outside: BiquadFilterNode | null = null;
  private isInside = false;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private exhaustGain: GainNode | null = null;
  private exhaustFilter: BiquadFilterNode | null = null;
  private tyreGain: GainNode | null = null;
  private tyreFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private noise: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private lastGear = 'N';
  private shiftUntil = 0;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private muted = localFlag(MUTED_KEY);
  private settings: GameSettings;

  constructor(settings: GameSettings) {
    this.settings = settings;
  }

  updateSettings(settings: GameSettings): void {
    this.settings = settings;
    if (this.masterGain && this.ctx) {
      const vol = this.muted ? 0 : settings.masterVolume;
      this.masterGain.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.04);
    }
  }

  /** The driver sits behind closed windows. */
  setInside(inside: boolean): void {
    if (this.isInside === inside) return;
    this.isInside = inside;
    if (this.outside && this.ctx) this.outside.frequency.setTargetAtTime(inside ? 650 : 18000, this.ctx.currentTime, 0.12);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
    } catch {
      // Without storage it holds until the page is closed
    }
    if (this.masterGain && this.ctx) {
      const vol = muted ? 0 : this.settings.masterVolume;
      this.masterGain.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.04);
    }
  }

  /** The page is out of sight: silence, whatever was playing. */
  sleep(): void {
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }

  wake(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  /** After the system took the sound away; what the page itself has silenced stays silent. */
  back(): void {
    if (this.ctx && !document.hidden && this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume();
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.settings.masterVolume;
      this.masterGain.connect(this.ctx.destination);
      this.outside = this.ctx.createBiquadFilter();
      this.outside.type = 'lowpass';
      this.outside.frequency.value = this.isInside ? 650 : 18000;
      this.outside.connect(this.masterGain);

      // Continuous procedural engine synth
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 54;

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 27;

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 180;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc.connect(this.engineFilter);
      this.engineSubOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOsc.start();
      this.engineSubOsc.start();

      // One looping noise feeds exhaust rumble, tyre roar and wind through three filters
      const length = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
      this.noise = this.ctx.createBufferSource();
      this.noise.buffer = buffer;
      this.noise.loop = true;
      const branch = (type: BiquadFilterType, frequency: number, q: number): [BiquadFilterNode, GainNode] => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = q;
        const gain = this.ctx!.createGain();
        gain.gain.value = 0;
        this.noise!.connect(filter);
        filter.connect(gain);
        gain.connect(this.outside!);
        return [filter, gain];
      };
      [this.exhaustFilter, this.exhaustGain] = branch('bandpass', 90, 2.2);
      [this.tyreFilter, this.tyreGain] = branch('lowpass', 420, 0.4);
      [this.windFilter, this.windGain] = branch('bandpass', 900, 0.5);
      // Rain: a drumming on the roof for whoever sits under it, a rustle outside
      this.rainFilter = this.ctx.createBiquadFilter();
      this.rainFilter.type = 'bandpass';
      this.rainFilter.Q.value = 0.6;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      this.noise.connect(this.rainFilter);
      this.rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      this.noise.start();

      // Continuous subtle police/ambulance siren oscillator (muted by default)
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'sine';
      this.sirenOsc.frequency.value = 660;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.outside);
      this.sirenOsc.start();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  updateEngine(rpmNormalized: number, active: boolean, throttle = 0, gear = 'N'): void {
    if (!this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.engineFilter) {
      return;
    }
    const t = this.ctx.currentTime;
    if (!active || this.muted) {
      for (const gain of [this.engineGain, this.exhaustGain, this.tyreGain, this.windGain]) gain?.gain.setTargetAtTime(0, t, 0.06);
      return;
    }
    // The note dips for a moment at each gear change
    if (gear !== this.lastGear) {
      if (Number(gear) > 1) this.shiftUntil = t + 0.16;
      this.lastGear = gear;
    }
    const load = t < this.shiftUntil ? 0 : Math.min(1, Math.max(0, throttle));
    const baseFreq = 34 + rpmNormalized * 118;
    this.engineOsc.frequency.setTargetAtTime(baseFreq, t, 0.09);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.09);
    // Under load the engine sounds brighter and louder; coasting it goes quiet
    this.engineFilter.frequency.setTargetAtTime(130 + rpmNormalized * (260 + load * 420), t, 0.08);
    const volume = this.settings.engineVolume;
    this.engineGain.gain.setTargetAtTime((0.045 + load * 0.04) * volume, t, 0.08);
    this.exhaustFilter?.frequency.setTargetAtTime(baseFreq * 1.5, t, 0.08);
    this.exhaustGain?.gain.setTargetAtTime((0.03 + load * 0.07) * volume, t, 0.08);
  }

  /** Tyre roar and wind; call after updateEngine. */
  updateRoad(speedMs: number, surface: SurfaceType): void {
    if (!this.ctx || !this.tyreGain || !this.tyreFilter || !this.windGain || !this.windFilter || this.muted) return;
    const t = this.ctx.currentTime;
    const volume = this.settings.sfxVolume;
    const pace = Math.min(1, speedMs / 35);
    const [loud, bright] = surface === 'wet' ? [1.5, 2600] : surface === 'shoulder' ? [2, 300] : [1, 520];
    this.tyreFilter.frequency.setTargetAtTime(bright * (0.6 + pace * 0.7), t, 0.12);
    this.tyreGain.gain.setTargetAtTime(0.055 * loud * Math.sqrt(pace) * volume, t, 0.12);
    this.windFilter.frequency.setTargetAtTime(500 + pace * 1100, t, 0.15);
    this.windGain.gain.setTargetAtTime(0.09 * pace * pace * volume, t, 0.15);
  }

  updateRain(raining: boolean): void {
    if (!this.ctx || !this.rainGain || !this.rainFilter) return;
    const t = this.ctx.currentTime;
    this.rainFilter.frequency.setTargetAtTime(this.isInside ? 640 : 3800, t, 0.2);
    // Not quite even, as gusts are
    const gust = 1 + 0.12 * Math.sin(t * 0.7) + 0.08 * Math.sin(t * 1.9);
    this.rainGain.gain.setTargetAtTime(raining && !this.muted ? (this.isInside ? 0.085 : 0.022) * gust * this.settings.sfxVolume : 0, t, 0.3);
  }

  updateSiren(active: boolean, phaseSec: number, proximity01 = 0.7): void {
    if (!this.ctx || !this.sirenOsc || !this.sirenGain) return;
    const t = this.ctx.currentTime;
    if (!active || this.muted || proximity01 <= 0.05) {
      this.sirenGain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    // Alternating two-tone hi-lo emergency wail
    const sweep = 0.5 + 0.5 * Math.sin(phaseSec * Math.PI * 2.2);
    const freq = 590 + sweep * 310;
    this.sirenOsc.frequency.setTargetAtTime(freq, t, 0.04);
    this.sirenGain.gain.setTargetAtTime(0.055 * this.settings.sfxVolume * proximity01, t, 0.06);
  }

  playFineAlert(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const notes = [620, 466, 370];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const start = t + idx * 0.09;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.18 * this.settings.sfxVolume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  /** Splintering lamps and windows. */
  /** The motor of a side window, half a second long. */
  playWindow(): void {
    if (!this.ctx || !this.outside || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const soft = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.linearRampToValueAtTime(104, t + 0.5);
    soft.type = 'lowpass';
    soft.frequency.value = 520;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.028 * this.settings.sfxVolume, t + 0.05);
    gain.gain.setValueAtTime(0.028 * this.settings.sfxVolume, t + 0.44);
    gain.gain.linearRampToValueAtTime(0.0001, t + 0.54);
    osc.connect(soft);
    soft.connect(gain);
    gain.connect(this.outside);
    osc.start(t);
    osc.stop(t + 0.56);
  }

  playGlass(intensity: number): void {
    if (!this.ctx || !this.outside || this.muted) return;
    const t = this.ctx.currentTime;
    const loud = Math.min(1, intensity / 20) * this.settings.sfxVolume;
    for (let i = 0; i < 7; i++) {
      const at = t + 0.03 + i * 0.035 * (0.6 + Math.random());
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 2400 + Math.random() * 4200;
      gain.gain.setValueAtTime(0.06 * loud, at);
      gain.gain.exponentialRampToValueAtTime(0.0004, at + 0.07 + Math.random() * 0.12);
      osc.connect(gain);
      gain.connect(this.outside);
      osc.start(at);
      osc.stop(at + 0.22);
    }
  }

  playCollision(intensity: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const scale = Math.min(1, Math.max(0.25, intensity / 18));

    // Low body thud
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.22);
    gain.gain.setValueAtTime((0.45 + 0.35 * scale) * scale * this.settings.sfxVolume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.25);

    // Metallic crunch burst
    const len = Math.floor(this.ctx.sampleRate * 0.16);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.32 * scale * this.settings.sfxVolume, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(t);
  }

  private horn: { gain: GainNode; oscs: OscillatorNode[]; since: number } | null = null;

  /** Sounds for as long as it is held, but never shorter than a tap needs. */
  holdHorn(on: boolean): void {
    const { horn, ctx } = this;
    if (!on) {
      if (!horn || !ctx) return;
      const end = Math.max(ctx.currentTime, horn.since + 0.16);
      horn.gain.gain.setValueAtTime(0.09 * this.settings.sfxVolume, end);
      horn.gain.gain.exponentialRampToValueAtTime(0.001, end + 0.09);
      for (const osc of horn.oscs) osc.stop(end + 0.1);
      this.horn = null;
      return;
    }
    if (horn || !ctx || !this.masterGain || this.muted) return;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0012, 0.09 * this.settings.sfxVolume), ctx.currentTime + 0.02);
    gain.connect(this.masterGain);
    const oscs = [392, 494].map((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start();
      return osc;
    });
    this.horn = { gain, oscs, since: ctx.currentTime };
  }

  /** The short tone of the parking aid, higher when it is close. */
  playParkingBeep(close: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(close ? 1320 : 1050, t);
    gain.gain.setValueAtTime(0.035 * this.settings.sfxVolume, t);
    gain.gain.setValueAtTime(0.035 * this.settings.sfxVolume, t + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.075);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  playHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    for (const freq of [392, 494]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09 * this.settings.sfxVolume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.27);
    }
  }

  /** Till bell and a rising chord, for buying and upgrading. */
  playPurchase(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    [1568, 2093, 523.25, 659.25, 783.99, 1046.5].forEach((frequency, i) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = i < 2 ? 'triangle' : 'sine';
      osc.frequency.value = frequency;
      const start = t + (i < 2 ? i * 0.07 : 0.16 + (i - 2) * 0.05);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.11 * this.settings.sfxVolume + 0.0001, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + (i < 2 ? 0.5 : 0.75));
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.8);
    });
  }

  playChime(kind: 'pickup' | 'fare' | 'click'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const notes =
      kind === 'fare'
        ? [523.25, 659.25, 783.99, 1046.5]
        : kind === 'pickup'
          ? [440, 659.25]
          : [580];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const start = t + idx * 0.07;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.14 * this.settings.sfxVolume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  dispose(): void {
    try {
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
      this.sirenOsc?.stop();
      this.noise?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}
