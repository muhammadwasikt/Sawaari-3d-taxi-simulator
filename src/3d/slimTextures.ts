import * as THREE from 'three';

const done = new WeakSet<object>();

/**
 * Halves the pictures of everything in `root` until none has more than `most` pixels. A picture
 * holds its size four times over in the graphics memory with its smaller copies, and once more
 * beside it. Pictures that the game goes on drawing into are left alone (`userData.live`).
 */
export function slimTextures(root: THREE.Object3D, most: number, others: Iterable<unknown> = []): void {
  if (!Number.isFinite(most)) return;
  const users = new Map<THREE.Texture['source'], Set<THREE.Texture>>();
  const look = (value: unknown) => {
    const tex = value as THREE.Texture | null;
    if (!tex?.isTexture || tex.isRenderTargetTexture || tex.userData.live) return;
    const image = tex.image as { width?: number; height?: number } | null;
    if (!image?.width || !image.height || image.width * image.height <= most) return;
    if (!(image instanceof HTMLCanvasElement || image instanceof HTMLImageElement || image instanceof ImageBitmap)) return;
    if (!users.has(tex.source)) users.set(tex.source, new Set());
    users.get(tex.source)!.add(tex);
  };
  for (const value of others) look(value);
  root.traverse((o) => {
    const { material } = o as THREE.Mesh;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) for (const value of Object.values(m)) look(value);
  });
  for (const [source, textures] of users) {
    if (done.has(source)) continue;
    done.add(source);
    const from = source.data as HTMLCanvasElement | HTMLImageElement | ImageBitmap;
    let [w, h] = [from.width, from.height];
    while (w * h > most) [w, h] = [w / 2, h / 2];
    const to = document.createElement('canvas');
    to.width = Math.max(1, Math.round(w));
    to.height = Math.max(1, Math.round(h));
    const ctx = to.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(from, 0, 0, to.width, to.height);
    // Already on the card in its old size
    for (const tex of textures) tex.dispose();
    source.data = to;
    for (const tex of textures) tex.needsUpdate = true;
    if (from instanceof ImageBitmap) from.close();
  }
}
