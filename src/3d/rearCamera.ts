import * as THREE from 'three';

/** What the picture behind the car needs to know. */
export interface RearView {
  on: boolean;
  dt: number;
  steerRad: number;
  /** Metres to whatever stands in the way behind, or null when nothing does. */
  gapM: number | null;
}

const [W, H] = [480, 300];
/** Zones of the guide lines and the bars, in metres behind the car. */
const RED_M = 0.7;
const YELLOW_M = 1.7;
const GREEN_M = 3.4;
const RED = '#ff3b30';
const YELLOW = '#ffc21a';
const GREEN = '#35d07f';
const _p = new THREE.Vector3();

/**
 * The tablet in the middle of the dashboard while the car reverses: a live picture from the
 * tail, lines on the ground that bend with the steering, and bars that fill towards an
 * obstacle. It swings out to where the player sees it whole.
 */
export class RearCamera {
  readonly group = new THREE.Group();
  readonly camera = new THREE.PerspectiveCamera(66, W / H, 0.08, 70);
  private target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  private ctx: CanvasRenderingContext2D;
  private lines: THREE.CanvasTexture;
  private key = '';
  private out = 0;
  private drawn = false;
  private lastMs = 0;
  private parts: { dispose(): void }[] = [];

  /**
   * `rest` is the place of the screen in the dashboard, `size` its width there, `front` the
   * place in the driver's view and the width it has then. All in the car's own axes.
   */
  constructor(
    private rest: { at: THREE.Vector3; tilt: number; width: number },
    private front: () => { at: THREE.Vector3; eye: THREE.Vector3; width: number },
    private car: { halfW: number; halfL: number; wheelbase: number; height: number },
    font: string
  ) {
    const keep = <T extends { dispose(): void }>(t: T): T => {
      this.parts.push(t);
      return t;
    };
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [W, H];
    this.ctx = canvas.getContext('2d')!;
    this.ctx.font = `600 22px ${font}`;
    this.font = font;
    this.lines = keep(new THREE.CanvasTexture(canvas));
    this.lines.userData.live = true;
    this.lines.colorSpace = THREE.SRGBColorSpace;
    const [w, h] = [1, H / W];
    const frame = new THREE.Mesh(keep(new THREE.BoxGeometry(w + 0.05, h + 0.05, 0.035)), keep(new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.35 })));
    frame.position.z = 0.02;
    // Seen from the driver's side, and as the eye would see it, not as in a mirror
    const picture = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h).rotateY(Math.PI)), keep(new THREE.MeshBasicMaterial({ map: this.target.texture, color: 0xeef0f2 })));
    const overlay = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h).rotateY(Math.PI)), keep(new THREE.MeshBasicMaterial({ map: this.lines, transparent: true, depthWrite: false, toneMapped: false })));
    overlay.position.z = -0.004;
    overlay.renderOrder = 5;
    this.group.add(frame, picture, overlay);
    this.group.visible = false;
    this.camera.position.set(0, Math.min(1.05, car.height * 0.6), -car.halfL - 0.04);
    this.camera.rotation.set(-0.5, 0, 0);
    this.camera.matrixAutoUpdate = false;
    this.camera.updateMatrix();
  }
  private font: string;

  get shown(): boolean {
    return this.out > 0.02;
  }

  update(v: RearView): void {
    this.out += ((v.on ? 1 : 0) - this.out) * (1 - Math.exp(-(v.on ? 14 : 9) * v.dt));
    this.group.visible = this.shown;
    if (!this.shown) return;
    const k = this.out;
    const { at, eye, width } = this.front();
    this.group.position.lerpVectors(this.rest.at, at, k);
    this.group.scale.setScalar(THREE.MathUtils.lerp(this.rest.width, width, k));
    _p.copy(at).sub(eye).normalize();
    this.group.rotation.set(THREE.MathUtils.lerp(this.rest.tilt, -Math.asin(_p.y), k), THREE.MathUtils.lerp(0, Math.atan2(_p.x, _p.z), k), 0, 'YXZ');
    const steer = Math.round(v.steerRad * 60) / 60;
    const gap = v.gapM === null ? null : Math.round(v.gapM * 10) / 10;
    const key = `${steer} ${gap}`;
    if (key === this.key) return;
    this.key = key;
    this.draw(steer, gap);
  }

  /** A point on the ground behind the car, as it lies in the picture; null when it is not in it. */
  private spot(x: number, z: number): [number, number] | null {
    _p.set(x, 0.02, z).applyMatrix4(_inverse.copy(this.camera.matrix).invert());
    if (_p.z > -0.1) return null;
    _p.applyMatrix4(this.camera.projectionMatrix);
    return [(0.5 + _p.x / 2) * W, (0.5 - _p.y / 2) * H];
  }

  private draw(steer: number, gap: number | null): void {
    const { ctx } = this;
    ctx.clearRect(0, 0, W, H);
    const { halfW, halfL, wheelbase } = this.car;
    const turn = Math.tan(steer) / wheelbase;
    const tail = halfL - wheelbase / 2;
    /** Where the edge of the car will be after `s` metres backwards. */
    const edge = (s: number, side: number): [number, number] | null => {
      const a = -s * turn;
      const [x, z] = Math.abs(turn) < 1e-4 ? [0, -s] : [(1 - Math.cos(a)) / turn, Math.sin(a) / turn];
      return this.spot(x + Math.cos(a) * side * halfW - Math.sin(a) * tail, z - wheelbase / 2 - Math.sin(a) * side * halfW - Math.cos(a) * tail);
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const zones: [number, number, string][] = [[0.15, RED_M, RED], [RED_M, YELLOW_M, YELLOW], [YELLOW_M, GREEN_M, GREEN]];
    for (const pass of [0, 1]) for (const [from, to, colour] of zones) {
      ctx.strokeStyle = pass ? colour : 'rgba(0,0,0,.55)';
      ctx.lineWidth = pass ? 6 : 10;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        for (let i = 0; i <= 8; i++) {
          const p = edge(from + ((to - from) * i) / 8, side);
          if (p) ctx.lineTo(...p);
        }
        ctx.stroke();
      }
      const [a, b] = [edge(to, -1), edge(to, 1)];
      if (a && b) {
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(a[0] + (b[0] - a[0]) * 0.22, a[1] + (b[1] - a[1]) * 0.22);
        ctx.moveTo(...b);
        ctx.lineTo(b[0] + (a[0] - b[0]) * 0.22, b[1] + (a[1] - b[1]) * 0.22);
        ctx.stroke();
      }
    }
    // Title and distance
    ctx.fillStyle = 'rgba(8,10,13,.66)';
    ctx.fillRect(0, 0, W, 40);
    ctx.fillStyle = '#f4f1ea';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `600 24px ${this.font}`;
    ctx.fillText('REAR CAMERA', 14, 21);
    const near = gap === null || gap > GREEN_M ? 0 : gap > YELLOW_M ? 1 : gap > RED_M ? 2 : 3;
    [GREEN, YELLOW, RED].forEach((colour, i) => {
      ctx.fillStyle = i < near ? colour : 'rgba(255,255,255,.22)';
      ctx.fillRect(W - 14 - (3 - i) * 40, 12, 34, 17);
    });
    if (near > 0) {
      ctx.textAlign = 'right';
      ctx.fillStyle = [GREEN, YELLOW, RED][near - 1];
      ctx.font = `700 28px ${this.font}`;
      ctx.fillText(gap! < 0.3 ? 'STOP' : `${gap!.toFixed(1)} m`, W - 146, 21);
    }
    this.lines.needsUpdate = true;
  }

  /** Takes the picture. `everyMs` spares weak phones; `before` and `after` hide and bring back what is not to be seen. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, chassis: THREE.Object3D, wide: number, everyMs: number): void {
    const now = performance.now();
    if (this.drawn && now - this.lastMs < everyMs) return;
    this.lastMs = now;
    this.target.setSize(wide, Math.round((wide * H) / W));
    const { camera } = this;
    camera.matrixWorld.multiplyMatrices(chassis.matrixWorld, camera.matrix);
    camera.matrixWorldAutoUpdate = false;
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const { autoUpdate } = renderer.shadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = autoUpdate;
    this.drawn = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.target.dispose();
    this.parts.forEach((p) => p.dispose());
  }
}

const _inverse = new THREE.Matrix4();
