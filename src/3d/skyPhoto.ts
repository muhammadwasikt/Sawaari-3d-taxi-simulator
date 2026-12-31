import * as THREE from 'three';
import { asset } from '../config/paths';
import { slice } from './pace';
import type { TimeOfDay, WeatherMode } from '../types';

export type SkyKey = 'day' | 'dusk' | 'rain' | 'night';
export const skyKey = (time: TimeOfDay, weather: WeatherMode): SkyKey => (time === 'night' ? 'night' : weather === 'rain' ? 'rain' : time === 'sunset' ? 'dusk' : 'day');

const skies = new Map<SkyKey, THREE.DataTexture>();

/** Photographed skies for light and reflection, made by `scripts/light/bake-skies.py`. Null while one is missing. */
export const skyPhoto = (key: SkyKey): THREE.DataTexture | null => skies.get(key) ?? null;

const domes = new Map<SkyKey, THREE.Texture>();
/** The sky one sees, from `scripts/light/sky-dome.py`; only by day and at dusk. */
export const skyDome = (key: SkyKey): THREE.Texture | null => domes.get(key) ?? null;

/** Looked for, and there: the light of the hour is then that of the photograph. */
const known = new Set<SkyKey>();
export const skyKnown = (key: SkyKey): boolean => known.has(key);

const coming = new Map<string, Promise<void>>();
/** Asked for by the title, the drive and the weather, often for the same one at the same time: made once. */
export function loadSkyPhoto(key: SkyKey, /** Only what one sees of it, for devices on which nothing mirrors it. */ seenOnly = false): Promise<void> {
  const name = seenOnly ? `${key} seen` : key;
  let sky = coming.get(name);
  if (!sky) {
    sky = makeSky(key, seenOnly).finally(() => known.has(key) || coming.delete(name));
    coming.set(name, sky);
  }
  return sky;
}

/** Colour in the upper half of the picture, its power of two in the lower. The sun stands at +X. */
async function makeSky(key: SkyKey, seenOnly: boolean): Promise<void> {
  try {
    if ((key === 'day' || key === 'dusk') && !domes.has(key)) {
      const seen = await new THREE.TextureLoader().loadAsync(asset(`assets/light/sky_${key}.webp`));
      seen.colorSpace = THREE.SRGBColorSpace;
      seen.wrapS = THREE.RepeatWrapping;
      domes.set(key, seen);
    }
    if (seenOnly) {
      known.add(key);
      return;
    }
    const blob = await (await fetch(asset(`assets/light/${key}.webp`))).blob();
    const image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const [w, h] = [image.width, image.height / 2];
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h * 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    image.close();
    const px = ctx.getImageData(0, 0, w, h * 2).data;
    const out = new Uint16Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      if (y % 8 === 7) await slice();
      for (let x = 0; x < w; x++) {
        const from = (y * w + x) * 4;
        const to = ((h - 1 - y) * w + x) * 4;
        const scale = 2 ** (px[from + w * h * 4] - 128) / 255;
        for (let c = 0; c < 3; c++) out[to + c] = THREE.DataUtils.toHalfFloat(Math.min(12, px[from + c] * scale));
        out[to + 3] = 15360;
      }
    }
    const texture = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping);
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.wrapS = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    known.add(key);
    skies.set(key, texture);
  } catch (error) {
    console.warn('No sky photograph; the calculated sky lights the street', error);
  }
}
