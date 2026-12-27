import * as THREE from 'three';
import { mergeInSteps } from './mergeStatic';
import { slice } from './pace';
import type { VehicleModelInstance } from './vehicleBuilder';

/** Layer of the parts that rest while their joined copy is drawn. No camera looks at it. */
const RESTING = 31;

/**
 * The player's car is made of many parts, because doors, bonnet, bumpers and windows move. As long as none of
 * them does, one joined shape for each material is drawn in their place: a third of the draw calls. The moment
 * something moves or gets a dent, the parts themselves are back.
 */
export class ClosedCar {
  private readonly group = new THREE.Group();
  private parts: THREE.Mesh[] = [];
  private shapes: THREE.BufferGeometry[] = [];
  private builtFor = '';
  private active = false;
  private busy = false;
  private gone = false;
  /** For tests that move the parts themselves. */
  enabled = true;
  private readonly moving: THREE.Object3D[];

  constructor(private model: VehicleModelInstance) {
    this.group.name = 'closed_car';
    this.group.visible = false;
    model.chassisGroup.add(this.group);
    const find = (name: string) => model.root.getObjectByName(name);
    this.moving = [model.passengerDoorPivot, model.driverDoorPivot, model.hoodMesh, model.frontBumper, model.rearBumper, model.leftSideGroup, model.rightSideGroup, find('pane_drv'), find('pane_kerb'), find('rear_door_l'), find('rear_door_r')].filter((o): o is THREE.Object3D => Boolean(o));
  }

  /** How everything that can move stands now, and which parts are shown. */
  private stand(): string {
    let out = this.model.lastDamageKey ?? '';
    for (const { position: p, rotation: r, visible } of this.moving) out += `|${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)},${r.x.toFixed(3)},${r.y.toFixed(3)},${r.z.toFixed(3)},${visible ? 1 : 0}`;
    return out;
  }

  /** Before every picture. `whole`: seen from outside, with nothing taken off for the view from the seat. */
  update(whole: boolean): void {
    const now = whole && this.enabled ? this.stand() : '';
    const fits = now !== '' && now === this.builtFor;
    if (fits !== this.active) this.show(fits);
    if (!fits && now !== '' && !this.busy) this.settle(now);
  }

  private still = '';
  private stillFor = 0;
  /** Joined anew only when it has stood like that for a while: not in the middle of a door that swings. */
  private settle(now: string): void {
    this.stillFor = now === this.still ? this.stillFor + 1 : 0;
    this.still = now;
    if (this.stillFor > 20) void this.build(now);
  }

  private show(on: boolean): void {
    this.active = on;
    this.group.visible = on;
    for (const m of this.parts) {
      if (on) m.layers.set(RESTING);
      else m.layers.set(0);
    }
  }

  private async build(key: string): Promise<void> {
    this.busy = true;
    const { chassisGroup, windshieldCrackPlane, steeringWheelPivot } = this.model;
    const keep = new Set<THREE.Object3D>([this.group, windshieldCrackPlane]);
    if (steeringWheelPivot) keep.add(steeringWheelPivot);
    const parts: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D): void => {
      if (keep.has(o) || !o.visible || (o as THREE.LOD).isLOD || o.name.startsWith('wiper')) return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material) && mesh.geometry.getAttribute('position')) parts.push(mesh);
      o.children.forEach(visit);
    };
    chassisGroup.children.forEach(visit);
    chassisGroup.updateWorldMatrix(true, true);
    const back = chassisGroup.matrixWorld.clone().invert();
    const copy = new THREE.Group();
    for (const m of parts) {
      const twin = new THREE.Mesh(m.geometry, m.material);
      back.clone().multiply(m.matrixWorld).decompose(twin.position, twin.quaternion, twin.scale);
      [twin.castShadow, twin.receiveShadow, twin.renderOrder] = [m.castShadow, m.receiveShadow, m.renderOrder];
      copy.add(twin);
    }
    const work = mergeInSteps(copy);
    let step = work.next();
    while (!step.done) {
      await slice();
      step = work.next();
    }
    this.busy = false;
    if (this.gone) return step.value.forEach((g) => g.dispose());
    if (this.stand() !== key) return step.value.forEach((g) => g.dispose());
    this.show(false);
    this.shapes.forEach((g) => g.dispose());
    this.shapes = step.value;
    this.parts = parts;
    this.group.clear();
    this.group.add(...copy.children);
    this.builtFor = key;
  }

  dispose(): void {
    this.gone = true;
    this.show(false);
    this.group.removeFromParent();
    this.shapes.forEach((g) => g.dispose());
  }
}
