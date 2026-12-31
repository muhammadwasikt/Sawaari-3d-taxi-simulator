import { asset } from '../config/paths';
import { patientBytes } from '../net/patient';

const NAMES = [
  'asphalt',
  'asphalt_normal',
  'paving',
  'paving_normal',
  'grass',
  'plaster',
  'brick',
  'bark',
] as const;

export type SurfacePhotos = Record<(typeof NAMES)[number], HTMLImageElement>;

let request: Promise<SurfacePhotos | null> | null = null;

/** Photographed ground and wall surfaces. Resolves to null if they cannot load, and drawn textures are used. */
export function loadSurfacePhotos(): Promise<SurfacePhotos | null> {
  request ??= Promise.all(
    NAMES.map(async (name) => {
      const { bytes } = await patientBytes(asset(`assets/surfaces/${name}.webp`), { tries: 5 });
      const image = new Image();
      image.src = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
      await image.decode();
      return [name, image] as const;
    })
  )
    .then((entries) => Object.fromEntries(entries) as SurfacePhotos)
    .catch((err) => {
      console.warn('Using drawn surface textures:', err);
      request = null;
      return null;
    });
  return request;
}

/** The average colour of each photo; the same few serve for all walls. */
const means = new WeakMap<HTMLImageElement, number[]>();

function meanOf(photo: HTMLImageElement): number[] {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 16;
  const ctx = probe.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(photo, 0, 0, 16, 16);
  const { data } = ctx.getImageData(0, 0, 16, 16);
  const mean = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) mean[c] += data[i + c] / 256;
  return mean;
}

/** Tiles a photo over a canvas and shifts its average colour to `target`. */
export function paintPhoto(
  ctx: CanvasRenderingContext2D,
  photo: HTMLImageElement,
  repeats: number,
  target: readonly [number, number, number]
): void {
  const { width, height } = ctx.canvas;
  const mean = means.get(photo) ?? meanOf(photo);
  means.set(photo, mean);

  const size = width / repeats;
  for (let y = 0; y < height; y += size) for (let x = 0; x < width; x += size) ctx.drawImage(photo, x, y, size, size);
  const gain = target.map((t, c) => t / Math.max(1, mean[c]));
  const lift = Math.max(1, ...gain);
  if (lift > 1.02) {
    // Multiplying can only darken, so brighten first when the target is lighter than the photo
    ctx.globalCompositeOperation = 'color-dodge';
    ctx.fillStyle = `rgb(${[0, 0, 0].map(() => Math.round(255 * (1 - 1 / lift))).join(',')})`;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgb(${gain.map((g) => Math.round((255 * g) / lift)).join(',')})`;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
}
