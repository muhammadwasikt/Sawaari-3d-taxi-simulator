import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Where things go in one cabin, in the car's own axes; x points to the left, z forward. */
export interface CabinPlaces {
  /** Lower end of the cord at the inside mirror. */
  hook: THREE.Vector3;
  eye: THREE.Vector3;
  /** Licence of the driver: its middle, on the passenger's side. */
  licence: THREE.Vector3;
  /** A rickshaw is dressed by its owner. */
  rickshaw: null | {
    /** Points along the upper edge of the windscreen, from right to left. */
    header: THREE.Vector3[];
    /** The shelf below the windscreen: middle, width and depth. */
    shelf: { at: THREE.Vector3; w: number; d: number };
    /** The panel before the knees: middle of its face, width, height and lean. */
    panel: { at: THREE.Vector3; w: number; h: number; lean: number };
  };
}

const W = 512, H = 256;
const GOLD = '#d9a441', RED = '#a62a22', TEAL = '#1f7a72', CREAM = '#efe3c4', INK = '#17181a';

/** All pictures on one sheet, so that everything that hangs still is one draw. */
function sheet(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [W, H];
  const p = canvas.getContext('2d')!;
  // 0..64: border with a fringe, 16 tassels
  p.fillStyle = RED;
  p.fillRect(0, 0, W, 26);
  for (let i = 0; i < 32; i++) {
    const x = i * 16 + 8;
    p.fillStyle = i % 2 ? GOLD : CREAM;
    p.beginPath();
    p.moveTo(x, 3);
    p.lineTo(x + 7, 13);
    p.lineTo(x, 23);
    p.lineTo(x - 7, 13);
    p.fill();
    p.fillStyle = TEAL;
    p.fillRect(x - 2, 11, 4, 4);
  }
  p.fillStyle = GOLD;
  p.fillRect(0, 25, W, 4);
  for (let i = 0; i < 32; i++) {
    const x = i * 16 + 8;
    p.fillStyle = [RED, GOLD, TEAL, GOLD][i % 4];
    p.fillRect(x - 1, 28, 2, 10);
    p.beginPath();
    p.arc(x, 40, 5, 0, 7);
    p.fill();
    for (const k of [-4, -2, 0, 2, 4]) p.fillRect(x + k - 0.6, 42, 1.4, 19);
  }
  // 64..128: woven cloth
  p.fillStyle = '#6e1f1a';
  p.fillRect(0, 64, W, 64);
  for (let i = -1; i < 17; i++) for (const [r, c] of [[26, GOLD], [20, '#2b1512'], [13, TEAL], [7, CREAM]] as const) {
    p.fillStyle = c;
    p.beginPath();
    p.moveTo(i * 32 + 16 - r * 0.6, 96);
    p.lineTo(i * 32 + 16, 96 - r);
    p.lineTo(i * 32 + 16 + r * 0.6, 96);
    p.lineTo(i * 32 + 16, 96 + r);
    p.fill();
  }
  p.fillStyle = GOLD;
  for (const y of [66, 122]) p.fillRect(0, y, W, 3);
  // Licence: a figure without a face, and lines where words would be
  p.fillStyle = '#f4f1e8';
  p.fillRect(0, 130, 160, 100);
  p.fillStyle = '#e8b21a';
  p.fillRect(0, 130, 160, 22);
  p.fillStyle = INK;
  p.font = '700 17px system-ui, sans-serif';
  p.textBaseline = 'middle';
  p.fillText('TAXI DRIVER', 8, 142);
  p.fillStyle = '#b9c4cb';
  p.fillRect(8, 160, 48, 60);
  p.fillStyle = '#4a5a66';
  p.beginPath();
  p.arc(32, 182, 11, 0, 7);
  p.ellipse(32, 219, 20, 20, 0, Math.PI, 0);
  p.fill();
  p.fillStyle = '#6b6f73';
  for (const [y, w] of [[164, 84], [178, 64], [192, 78], [206, 52]]) p.fillRect(66, y, w, 6);
  // Pendant with checks
  p.fillStyle = GOLD;
  p.beginPath();
  p.arc(216, 180, 46, 0, 7);
  p.fill();
  p.save();
  p.beginPath();
  p.arc(216, 180, 39, 0, 7);
  p.clip();
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
    p.fillStyle = (x + y) % 2 ? INK : '#f2c01e';
    p.fillRect(171 + x * 15, 135 + y * 15, 15, 15);
  }
  p.restore();
  // Plain colours for what is turned or bent: see `plain`
  [GOLD, RED, TEAL, CREAM, INK, '#9aa0a4', '#c8322a', '#2f9e5a'].forEach((c, i) => {
    p.fillStyle = c;
    p.fillRect(272 + i * 30, 132, 30, 40);
  });
  return canvas;
}

const plain = (g: THREE.BufferGeometry, i: number): THREE.BufferGeometry => {
  const uv = g.getAttribute('uv');
  for (let k = 0; k < uv.count; k++) uv.setXY(k, (287 + i * 30) / W, 1 - 152 / H);
  return g;
};
/** Shows the picture from (x0, y0) to (x1, y1) of the sheet to somebody who looks forward, along z. */
const face = (w: number, h: number, [x0, y0, x1, y1]: number[], segments = 1): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(w, h, segments, 1).rotateY(Math.PI);
  const uv = g.getAttribute('uv');
  for (let k = 0; k < uv.count; k++) uv.setXY(k, THREE.MathUtils.lerp(x0, x1, uv.getX(k)) / W, 1 - THREE.MathUtils.lerp(y1, y0, uv.getY(k)) / H);
  return g;
};

/** What a driver has brought along: a licence, a charm at the mirror, and in a rickshaw cloth, fringe, switches and a key. */
export class CabinThings {
  readonly group = new THREE.Group();
  private charm = new THREE.Group();
  private speed = { x: 0, z: 0 };
  private owned: { dispose(): void }[] = [];

  constructor({ hook, eye, licence, rickshaw }: CabinPlaces) {
    const map = new THREE.CanvasTexture(sheet());
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new THREE.MeshStandardMaterial({ map, roughness: 0.85, alphaTest: 0.5, side: THREE.DoubleSide });
    const still: THREE.BufferGeometry[] = [];

    const card = face(0.092, 0.058, [0, 130, 160, 230]);
    const towards = Math.atan2(licence.x - eye.x, licence.z - eye.z);
    still.push(card.rotateX(0.28).rotateY(towards).translate(licence.x, licence.y, licence.z));
    still.push(plain(new THREE.BoxGeometry(0.098, 0.064, 0.004), 4).translate(0, 0, 0.0035).rotateX(0.28).rotateY(towards).translate(licence.x, licence.y, licence.z));

    if (rickshaw) {
      const { header, shelf, panel } = rickshaw;
      // Fringe along the glass: a ribbon through the points
      const ribbon = new THREE.PlaneGeometry(1, 1, header.length - 1, 1);
      const [p, uv] = [ribbon.getAttribute('position'), ribbon.getAttribute('uv')];
      for (let k = 0; k < p.count; k++) {
        const i = k % header.length, low = k >= header.length;
        const a = header[i];
        // Tassels hang straight down; near the middle they are shorter, for the view
        p.setXYZ(k, a.x, a.y - (low ? 0.062 : 0), a.z - 0.016);
        uv.setXY(k, i / (header.length - 1), 1 - (low ? 63 : 1) / H);
      }
      ribbon.computeVertexNormals();
      still.push(ribbon);
      // Cloth on the shelf, hanging over its front edge
      const cloth = face(shelf.w, shelf.d, [0, 66, 512, 126]).rotateX(Math.PI / 2 - 0.02).translate(shelf.at.x, shelf.at.y + 0.004, shelf.at.z);
      const hem = face(shelf.w, 0.034, [0, 0, 512, 63]).translate(shelf.at.x, shelf.at.y - 0.014, shelf.at.z - shelf.d / 2 - 0.003);
      still.push(cloth, hem);
      // On the panel: a painted band, three switches, a key with its tag, and an open pocket
      const on = (g: THREE.BufferGeometry, x: number, y: number, out: number) =>
        g.translate(x, y, -out).rotateX(-panel.lean).translate(panel.at.x, panel.at.y, panel.at.z);
      still.push(on(face(panel.w, 0.03, [0, 66, 512, 126]), 0, panel.h / 2 - 0.05, 0.002));
      for (const [i, x] of [-0.05, 0, 0.05].entries()) {
        still.push(on(plain(new THREE.CylinderGeometry(0.013, 0.013, 0.008, 14).rotateX(Math.PI / 2), 5), -0.2 + x, panel.h / 2 - 0.105, 0.004));
        still.push(on(plain(new THREE.CapsuleGeometry(0.0042, 0.018, 3, 8).rotateX(i === 1 ? 1.0 : 2.1), [6, 7, 5][i]), -0.2 + x, panel.h / 2 - 0.105, 0.016));
      }
      still.push(on(plain(new THREE.CylinderGeometry(0.016, 0.018, 0.012, 18).rotateX(Math.PI / 2), 5), 0.2, panel.h / 2 - 0.105, 0.006));
      still.push(on(plain(new THREE.BoxGeometry(0.004, 0.022, 0.026), 0), 0.2, panel.h / 2 - 0.105, 0.022));
      still.push(on(plain(new THREE.BoxGeometry(0.002, 0.05, 0.003), 5), 0.2, panel.h / 2 - 0.138, 0.032));
      still.push(on(plain(new THREE.BoxGeometry(0.024, 0.036, 0.005), 6), 0.2, panel.h / 2 - 0.176, 0.032));
      for (const s of [-1, 1]) still.push(on(plain(new THREE.BoxGeometry(0.17, 0.008, 0.05), 4), s * 0.28, -panel.h / 2 + 0.11, 0.024));
    }
    const all = mergeGeometries(still.map((g) => (g.index ? g.toNonIndexed() : g)));
    still.forEach((g) => g.dispose());
    this.group.add(new THREE.Mesh(all, material));

    // The charm swings on its cord
    const parts = [plain(new THREE.CylinderGeometry(0.0016, 0.0016, 0.05, 6).translate(0, -0.025, 0), 4)];
    if (rickshaw) for (let i = 0; i < 9; i++) parts.push(plain(new THREE.SphereGeometry(0.0055, 10, 7).translate(0, -0.03 - i * 0.0105, 0), [0, 2, 1][i % 3]));
    const end = rickshaw ? -0.142 : -0.066;
    parts.push(face(0.034, 0.034, [170, 134, 262, 226]).translate(0, end, 0));
    const hung = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
    parts.forEach((g) => g.dispose());
    this.charm.add(new THREE.Mesh(hung, material));
    this.charm.position.copy(hook);
    this.group.add(this.charm);
    this.owned.push(map, material, all, hung);
  }

  /** `side` and `ahead`: how fast the car is being pushed to the left and forward, in metres a second squared. */
  update(dt: number, side: number, ahead: number): void {
    const { rotation } = this.charm;
    const step = Math.min(dt, 0.05);
    const most = 0.6;
    this.speed.z += (-rotation.z * 62 - THREE.MathUtils.clamp(side, -8, 8) * 5 - this.speed.z * 1.5) * step;
    this.speed.x += (-rotation.x * 62 + THREE.MathUtils.clamp(ahead, -8, 8) * 5 - this.speed.x * 1.5) * step;
    rotation.z = THREE.MathUtils.clamp(rotation.z + this.speed.z * step, -most, most);
    rotation.x = THREE.MathUtils.clamp(rotation.x + this.speed.x * step, -most, most);
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
  }
}
