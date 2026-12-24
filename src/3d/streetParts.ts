import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Painted, as numbered in the kit's material. */
const PAINT = 2;

function crate(w: number, h: number, d: number, at: [number, number, number], turn: number, colour: string): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).rotateY(turn).translate(at[0], at[1] + h / 2, at[2]);
  const c = new THREE.Color(colour);
  const n = g.getAttribute('position').count;
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set([c.r, c.g, c.b, ((PAINT + 0.5) * 8) / 255], i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(data, 4));
  return g;
}

/** Deliveries in front of a shop: cartons with tape, stacked on the pavement. */
export function deliveryBoxes(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const carton = (w: number, h: number, d: number, at: [number, number, number], turn: number, colour: string) => {
    parts.push(crate(w, h, d, at, turn, colour));
    parts.push(crate(w * 0.14, 0.006, d * 1.004, [at[0], at[1] + h, at[2]], turn, '#d9c79f'));
  };
  carton(0.56, 0.42, 0.44, [-0.2, 0, 0], 0.12, '#a9804f');
  carton(0.46, 0.36, 0.4, [-0.17, 0.43, 0.01], -0.18, '#b98f5c');
  carton(0.4, 0.3, 0.34, [0.34, 0, 0.05], 0.5, '#9c7343');
  carton(0.32, 0.22, 0.28, [0.32, 0.31, 0.04], 0.2, '#c49c69');
  const out = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  const index = out.index!;
  out.setIndex(new THREE.BufferAttribute(Uint32Array.from(index.array), 1));
  return out;
}
