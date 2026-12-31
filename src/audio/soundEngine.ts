import type { GameSettings, SurfaceType, VehicleSpec } from '../types';
import { voiceOf } from './voices';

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
  private subGain: GainNode | null = null;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private beatOsc: OscillatorNode | null = null;
  private beatGain: GainNode | null = null;
  private skidGain: GainNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;
  private cityGain: GainNode | null = null;
  private voice = voiceOf('sedan');
  private farHornAt = 0;
  private lastGear = 'N';
  private shiftUntil = 0;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  /** The player's own switch. */
  private off = localFlag(MUTED_KEY);
  /** Silence for other reasons, which leaves that switch alone. */
  private hushes = new Set<string>();
  private get muted(): boolean {
    return this.off || this.hushes.size > 0;
  }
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

  /** Another car, another engine. */
  setVehicle(vehicleClass: VehicleSpec['vehicleClass']): void {
    this.voice = voiceOf(vehicleClass);
    this.tuneEngine();
  }

  private tuneEngine(): void {
    if (!this.ctx || !this.engineOsc || !this.subGain) return;
    this.engineOsc.type = this.voice.wave;
    this.subGain.gain.setTargetAtTime(this.voice.deep, this.ctx.currentTime, 0.05);
  }

  /** The driver sits behind closed windows. */
  setInside(inside: boolean): void {
    if (this.isInside === inside) return;
    this.isInside = inside;
    if (this.outside && this.ctx) this.outside.frequency.setTargetAtTime(inside ? 650 : 18000, this.ctx.currentTime, 0.12);
  }

  setMuted(muted: boolean): void {
    this.off = muted;
    try {
      localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
    } catch {
      // Without storage it holds until the page is closed
    }
    this.level();
  }

  /** Quiet for a reason of its own, until that one is over. */
  hush(why: string, on: boolean): void {
    if (on) this.hushes.add(why);
    else this.hushes.delete(why);
    this.level();
  }

  private level(): void {
    if (this.masterGain && this.ctx) this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.settings.masterVolume, this.ctx.currentTime, 0.04);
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
    return this.off;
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

      this.subGain = this.ctx.createGain();
      this.engineOsc.connect(this.engineFilter);
      this.engineSubOsc.connect(this.subGain);
      this.subGain.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      // The strokes of a small engine beat through its loudness; an electric motor sings above it
      this.beatOsc = this.ctx.createOscillator();
      this.beatOsc.frequency.value = 12;
      this.beatGain = this.ctx.createGain();
      this.beatGain.gain.value = 0;
      this.beatOsc.connect(this.beatGain);
      this.beatGain.connect(this.engineGain.gain);
      this.beatOsc.start();
      this.humOsc = this.ctx.createOscillator();
      this.humOsc.type = 'sine';
      this.humOsc.frequency.value = 300;
      this.humGain = this.ctx.createGain();
      this.humGain.gain.value = 0;
      this.humOsc.connect(this.humGain);
      this.humGain.connect(this.masterGain);
      this.humOsc.start();
      this.tuneEngine();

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
      [this.skidFilter, this.skidGain] = branch('bandpass', 1250, 5);
      this.cityGain = branch('lowpass', 210, 0.3)[1];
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
      for (const gain of [this.engineGain, this.exhaustGain, this.tyreGain, this.windGain, this.humGain, this.beatGain, this.skidGain, this.cityGain]) gain?.gain.setTargetAtTime(0, t, 0.06);
      return;
    }
    // The note dips for a moment at each gear change
    if (gear !== this.lastGear) {
      if (Number(gear) > 1) this.shiftUntil = t + 0.16;
      this.lastGear = gear;
    }
    const load = t < this.shiftUntil ? 0 : Math.min(1, Math.max(0, throttle));
    const { voice } = this;
    const baseFreq = voice.idle + rpmNormalized * voice.climb;
    this.engineOsc.frequency.setTargetAtTime(baseFreq, t, 0.09);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.09);
    // Under load the engine sounds brighter and louder; coasting it goes quiet
    this.engineFilter.frequency.setTargetAtTime((130 + rpmNormalized * (260 + load * 420)) * voice.bright, t, 0.08);
    const volume = this.settings.engineVolume;
    const loud = (0.045 + load * 0.04) * volume * voice.loud;
    this.engineGain.gain.setTargetAtTime(loud, t, 0.08);
    this.beatOsc?.frequency.setTargetAtTime(baseFreq / 4, t, 0.09);
    this.beatGain?.gain.setTargetAtTime(loud * voice.beat * (1 - rpmNormalized * 0.55), t, 0.08);
    this.humOsc?.frequency.setTargetAtTime(190 + rpmNormalized * 760, t, 0.12);
    this.humGain?.gain.setTargetAtTime(voice.hum * (0.003 + rpmNormalized * 0.008 + load * 0.006) * volume, t, 0.1);
    this.exhaustFilter?.frequency.setTargetAtTime(baseFreq * 1.5, t, 0.08);
    this.exhaustGain?.gain.setTargetAtTime((0.03 + load * 0.07) * volume * voice.exhaust, t, 0.08);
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

  /** Tyres that slide or are braked hard. `slide` from 0 to 1. */
  updateSkid(slide: number, surface: SurfaceType): void {
    if (!this.ctx || !this.skidGain || !this.skidFilter || this.muted) return;
    const t = this.ctx.currentTime;
    // On a wet road rubber hisses instead of screaming
    const wet = surface !== 'asphalt';
    this.skidFilter.frequency.setTargetAtTime((wet ? 2300 : 1120) + slide * 260 + Math.sin(t * 23) * 45, t, 0.05);
    this.skidFilter.Q.setTargetAtTime(wet ? 0.7 : 6, t, 0.1);
    this.skidGain.gain.setTargetAtTime(slide * (wet ? 0.05 : 0.3) * this.settings.sfxVolume, t, slide > 0.05 ? 0.05 : 0.12);
  }

  /** The city all round: a low hum of traffic, and now and then a horn some streets away. */
  updateCity(busy: number): void {
    if (!this.ctx || !this.cityGain || !this.outside || this.muted) return;
    const t = this.ctx.currentTime;
    const volume = this.settings.sfxVolume;
    this.cityGain.gain.setTargetAtTime(busy * (0.05 + 0.012 * Math.sin(t * 0.23) + 0.008 * Math.sin(t * 0.61)) * volume, t, 0.6);
    if (t < this.farHornAt) return;
    const first = this.farHornAt === 0;
    this.farHornAt = t + 9 + (Math.random() * 26) / Math.max(0.2, busy);
    if (first || busy <= 0) return;
    const far = this.ctx.createBiquadFilter();
    far.type = 'lowpass';
    far.frequency.value = 620 + Math.random() * 500;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const pitch = 0.86 + Math.random() * 0.3;
    const blows = Math.random() < 0.4 ? 2 : 1;
    let at = t + 0.02;
    for (let i = 0; i < blows; i++) {
      const long = 0.12 + Math.random() * 0.4;
      gain.gain.setTargetAtTime((0.012 + Math.random() * 0.014) * volume, at, 0.02);
      gain.gain.setTargetAtTime(0, at + long, 0.06);
      at += long + 0.16;
    }
    for (const note of [392, 494]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = note * pitch;
      osc.connect(far);
      osc.start(t);
      osc.stop(at + 0.5);
    }
    far.connect(gain);
    gain.connect(this.outside);
  }

  /** The catch of a door that opens, or the thud with which it shuts. */
  playDoor(shuts: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noise?.buffer || this.muted) return;
    const t = this.ctx.currentTime;
    const volume = this.settings.sfxVolume;
    const click = this.ctx.createBufferSource();
    click.buffer = this.noise.buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = shuts ? 420 : 1900;
    filter.Q.value = 0.9;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime((shuts ? 0.3 : 0.1) * volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0005, t + (shuts ? 0.11 : 0.045));
    click.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    click.start(t, Math.random(), 0.14);
    if (!shuts) return;
    const osc = this.ctx.createOscillator();
    const body = this.ctx.createGain();
    osc.frequency.setValueAtTime(96, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.12);
    body.gain.setValueAtTime(0.26 * volume, t);
    body.gain.exponentialRampToValueAtTime(0.0008, t + 0.17);
    osc.connect(body);
    body.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.18);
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
    // No two knocks alike
    const pitch = 0.82 + Math.random() * 0.4;
    osc.frequency.setValueAtTime(110 * pitch, t);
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
    filter.frequency.value = 950 * pitch;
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
    const oscs = this.voice.horn.map((freq) => {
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
      this.humOsc?.stop();
      this.beatOsc?.stop();
      this.noise?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}
