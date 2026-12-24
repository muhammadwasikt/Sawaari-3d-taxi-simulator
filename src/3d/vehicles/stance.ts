import type * as THREE from 'three';
import type { VehicleModelInstance } from '../vehicleBuilder';

/**
 * Every wheel on its own piece of ground. The body follows the wheels three quarters of the way,
 * the springs take up the rest. Only for show: the physics carry a level box.
 */
export class Stance {
  /** Ground below each wheel, eased so that a kerb is climbed and not jumped. */
  readonly ground: number[] = [];
  pitch = 0;
  roll = 0;
  y = 0;

  reset(): void {
    this.ground.length = 0;
  }

  /** `dt` 0 puts it down at once. */
  settle(model: VehicleModelInstance, x: number, z: number, headingRad: number, floor: (x: number, z: number) => number, dt: number, speedMs = 0): void {
    const [sin, cos] = [Math.sin(headingRad), Math.cos(headingRad)];
    const { wheels } = model;
    if (wheels.length === 0) return;
    const ease = dt > 0 && this.ground.length === wheels.length ? 1 - Math.exp(-dt * (13 + Math.abs(speedMs) * 2.5)) : 1;
    let [n, sy, sz2, sx2, sxy, szy, sx, sz] = [wheels.length, 0, 0, 0, 0, 0, 0, 0];
    for (const w of wheels) [sx, sz] = [sx + w.steerPivot.position.x / n, sz + w.steerPivot.position.z / n];
    wheels.forEach((w, i) => {
      const { x: lx, z: lz } = w.steerPivot.position;
      const now = floor(x + cos * lx + sin * lz, z - sin * lx + cos * lz);
      this.ground[i] = (this.ground[i] ?? now) + (now - (this.ground[i] ?? now)) * ease;
      sy += this.ground[i] / n;
    });
    wheels.forEach((w, i) => {
      const [dx, dz, dy] = [w.steerPivot.position.x - sx, w.steerPivot.position.z - sz, this.ground[i] - sy];
      sx2 += dx * dx;
      sz2 += dz * dz;
      sxy += dx * dy;
      szy += dz * dy;
    });
    this.pitch = sz2 > 0.01 ? -(szy / sz2) * 0.75 : 0;
    this.roll = sx2 > 0.01 ? (sxy / sx2) * 0.75 : 0;
    this.y = sy - Math.sin(-this.pitch) * sz - Math.sin(this.roll) * sx;
    const { root } = model as { root: THREE.Object3D };
    root.position.set(x, this.y, z);
    root.rotation.set(this.pitch, headingRad, this.roll, 'YXZ');
    wheels.forEach((w, i) => {
      const { x: lx, z: lz } = w.steerPivot.position;
      w.steerPivot.position.y = w.restLocalY + this.ground[i] - (this.y + Math.sin(this.roll) * lx + Math.sin(-this.pitch) * lz);
    });
  }
}
