/** Numbers of the pictures in public/textures, and metres per repeat. Same list as assets-src/blender/shapes.py */
export const L = {
  PLAIN: 0, PLASTER: 1, BLOCK: 2, GROOVE: 3, STONE: 4, TILE: 5, CEMENT: 6, SHUTTER: 7, METAL: 8, IRON: 9, SAND: 10, DUST: 11, ASPHALT: 12,
  /** gates and windows as pictures, for houses some way off; lies in picture 22 */ FRONT: 40,
  GRASS: 13, LITTER: 14, SIGNS: 15, GOODS: 16, BARK: 17, CLOUDS: 18, MARBLE: 19, PAVER: 20, STRIP: 21, GLASS: 22, GLOW: 23, PAINT: 24,
} as const;
export const PICTURES = 23;
export const REPEAT = [2, 2, 1.6, 1, 1.2, 1.2, 2.7, 2, 1, 0.76, 2.5, 2.5, 4, 2, 3, 1, 1, 1, 1, 2, 1.2, 1.2, 2, 2, 2];

export type Colour = readonly [number, number, number];
/** '#rrggbb' to the square root of linear light, 0 to 1: how colours travel in the vertices */
export function dye(hex: string): Colour {
  const f = (i: number) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return Math.sqrt(c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); };
  return [f(1), f(3), f(5)];
}
