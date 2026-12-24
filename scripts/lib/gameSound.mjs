/**
 * The game's own sound (src/audio/soundEngine.ts: engine, tyres, wind, horn, siren, beeps), in step
 * with pictures that are taken one by one. The engine gets an OfflineAudioContext in place of the
 * real one: its clock stands still at every picture until the game has moved on by one step.
 *
 * All three run in the page. Call `startSound` when everything is ready for the first picture.
 */
export function startSound([seconds, fps]) {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const [stop, go] = [ctx.suspend.bind(ctx), ctx.resume.bind(ctx)];
  // What the game itself says to its context must not move this clock
  ctx.suspend = ctx.resume = ctx.close = async () => {};
  window.AudioContext = function () { return ctx; };
  const { sound } = window.__sawariEngine;
  sound.ctx = null;
  sound.unlock();
  const stops = Array.from({ length: Math.round(seconds * fps) }, (_, i) => stop(i / fps));
  window.__sound = { at: (i) => stops[i], go, done: ctx.startRendering() };
}

/** The finished sound as a WAV file, in base64. */
export async function takeSound() {
  const buffer = await window.__sound.done;
  const [l, r] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const bytes = new DataView(new ArrayBuffer(44 + l.length * 4));
  const word = (at, text) => [...text].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  bytes.setUint32(4, 36 + l.length * 4, true);
  word(8, 'WAVEfmt ');
  bytes.setUint32(16, 16, true);
  bytes.setUint16(20, 1, true);
  bytes.setUint16(22, 2, true);
  bytes.setUint32(24, buffer.sampleRate, true);
  bytes.setUint32(28, buffer.sampleRate * 4, true);
  bytes.setUint16(32, 4, true);
  bytes.setUint16(34, 16, true);
  word(36, 'data');
  bytes.setUint32(40, l.length * 4, true);
  const put = (at, v) => bytes.setInt16(at, Math.max(-1, Math.min(1, v)) * 32767, true);
  for (let i = 0; i < l.length; i++) {
    put(44 + i * 4, l[i]);
    put(46 + i * 4, r[i]);
  }
  const all = new Uint8Array(bytes.buffer);
  let text = '';
  for (let i = 0; i < all.length; i += 32768) text += String.fromCharCode(...all.subarray(i, i + 32768));
  return btoa(text);
}
