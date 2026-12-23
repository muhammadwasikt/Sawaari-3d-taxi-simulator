import * as THREE from 'three';
import type { Actor } from '../../3d/actor';
import type { Floor } from './rideScenes';
import { Timeline } from './timeline';

export type RescueStep = 'doors' | 'roll' | 'kneel' | 'lift' | 'back' | 'load' | 'shut';

const BED = 0.6;
const _v = new THREE.Vector3();

export interface Patient {
  position: THREE.Vector3;
  yaw: number;
}

/** Two paramedics bring a stretcher from the back of the ambulance, lift the patient on and take them in. */
export class Rescue {
  readonly timeline: Timeline<RescueStep>;
  readonly group = new THREE.Group();
  private stretcher = new THREE.Group();
  private bin: { dispose(): void }[] = [];
  private pos = new THREE.Vector3();
  private yaw: number;
  private from: THREE.Vector3;
  /** Beside the patient, where the stretcher stops. */
  private beside: THREE.Vector3;
  private next: number;
  private start: Patient;

  constructor(
    private medics: [Actor, Actor],
    private ambulance: { x: number; z: number; headingRad: number; halfLength: number },
    private patient: Patient,
    private floor: Floor,
    /** False when the injured person can stand up again and does not ride along. */
    private takesPatient: boolean,
    private doors: (amount: number) => void,
    /** From behind the ambulance to the patient's side, round whatever is in between. */
    private way: readonly { x: number; z: number }[]
  ) {
    this.start = { position: patient.position.clone(), yaw: patient.yaw };
    this.from = new THREE.Vector3(way[0].x, 0, way[0].z);
    this.beside = new THREE.Vector3(way[way.length - 1].x, 0, way[way.length - 1].z);
    this.pos.copy(this.from);
    this.yaw = Math.atan2(way[1].x - this.from.x, way[1].z - this.from.z);
    this.next = 1;
    const far = way.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - way[i].x, p.z - way[i].z), 0);
    this.build();
    const near = () => this.pos.distanceToSquared(this.beside) < 0.03;
    const home = () => this.pos.distanceToSquared(this.from) < 0.03;
    this.timeline = new Timeline<RescueStep>([
      { name: 'doors', seconds: 0.6 },
      { name: 'roll', seconds: far / 1.6 + 3, until: near },
      { name: 'kneel', seconds: 2.6 },
      { name: 'lift', seconds: takesPatient ? 1.5 : 0.8 },
      { name: 'back', seconds: far / 1.5 + 3, until: home },
      { name: 'load', seconds: 1.1 },
      { name: 'shut', seconds: 0.6 },
    ]);
  }

  /** A point behind the ambulance's rear doors. */
  private behind(gap: number): THREE.Vector3 {
    const a = this.ambulance;
    const d = a.halfLength + gap;
    return new THREE.Vector3(a.x - Math.sin(a.headingRad) * d, 0, a.z - Math.cos(a.headingRad) * d);
  }

  /** The next point of the way the stretcher rolls to; `step` is 1 on the way there and -1 back. */
  private toward(step: 1 | -1): THREE.Vector3 {
    const last = step > 0 ? this.way.length - 1 : 0;
    const p = this.way[this.next];
    if (this.next !== last && Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 0.35) this.next += step;
    const q = this.way[this.next];
    return new THREE.Vector3(q.x, 0, q.z);
  }

  private build(): void {
    const keep = <T extends { dispose(): void }>(x: T): T => {
      this.bin.push(x);
      return x;
    };
    const steel = keep(new THREE.MeshStandardMaterial({ color: 0xc2c7cc, metalness: 0.8, roughness: 0.35 }));
    const pad = keep(new THREE.MeshStandardMaterial({ color: 0x24508a, roughness: 0.85 }));
    const sheet = keep(new THREE.MeshStandardMaterial({ color: 0xf0f2f2, roughness: 0.95 }));
    const rubber = keep(new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.9 }));
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, rz = 0) => {
      const mesh = new THREE.Mesh(keep(g), m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      mesh.castShadow = true;
      this.stretcher.add(mesh);
    };
    add(new THREE.BoxGeometry(0.54, 0.09, 1.85), pad, 0, BED - 0.05, 0);
    add(new THREE.BoxGeometry(0.4, 0.07, 0.3), sheet, 0, BED + 0.02, -0.74);
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.016, 0.016, 2.15, 8).rotateX(Math.PI / 2), steel, s * 0.3, BED - 0.08, 0);
      for (const e of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.013, 0.013, 0.82, 8), steel, s * 0.26, 0.31, e * 0.25, -e * 0.95);
        add(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 14).rotateZ(Math.PI / 2), rubber, s * 0.26, 0.055, e * 0.6);
      }
    }
    for (const e of [-1, 1]) add(new THREE.CylinderGeometry(0.014, 0.014, 0.6, 8).rotateZ(Math.PI / 2), steel, 0, BED - 0.08, e * 1.07);
    this.group.add(this.stretcher);
  }

  private at(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    return out.set(this.pos.x + cos * x + sin * z, y + this.pos.y, this.pos.z - sin * x + cos * z);
  }

  private move(to: THREE.Vector3, speed: number, dt: number, yaw: number): void {
    _v.copy(to).sub(this.pos).setY(0);
    const d = _v.length();
    if (d > 0.01) this.pos.addScaledVector(_v, Math.min(1, (speed * dt) / d));
    let turn = yaw - this.yaw;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    this.yaw += turn * Math.min(1, dt * 3.2);
  }

  update(dt: number): boolean {
    const { timeline: t, medics, patient, floor, start } = this;
    t.update(dt);
    const [a, b] = medics;
    let stride = 0;
    this.doors(t.is('doors') ? t.ease : t.is('shut') || t.done ? 1 - t.ease : 1);
    const loaded = this.takesPatient && (t.is('back', 'load', 'shut') || t.done || (t.is('lift') && t.k > 0.95));
    if (t.is('roll')) {
      const d = this.pos.distanceTo(this.beside);
      const to = this.toward(1);
      this.move(to, d < 1 ? 1 : 2.1, dt, d < 1.6 ? start.yaw : Math.atan2(to.x - this.pos.x, to.z - this.pos.z));
      stride = 1.8;
    } else if (t.is('back')) {
      if (this.next === this.way.length - 1) this.next = this.way.length - 2;
      const to = this.toward(-1);
      const home = Math.atan2(to.x - this.pos.x, to.z - this.pos.z);
      this.move(to, 1.8, dt, this.pos.distanceTo(this.from) < 1.4 ? this.ambulance.headingRad : home);
      stride = 1.7;
    } else if (t.is('load')) this.move(this.behind(0.9 - 2.1 * t.ease), 9, dt, this.ambulance.headingRad);
    this.pos.y += (floor(this.pos.x, this.pos.z) - this.pos.y) * Math.min(1, dt * 10);
    if (t.is('load', 'shut')) this.pos.y = Math.max(this.pos.y, 0.02 + (t.is('load') ? 0.3 * t.ease : 0.3));
    this.stretcher.position.copy(this.pos);
    this.stretcher.rotation.y = this.yaw;
    this.stretcher.visible = !t.is('shut') && !t.done && !(t.is('load') && t.k > 0.92);

    // ---- The patient: on the ground, carried across, then on the bed
    if (this.takesPatient) {
      if (t.is('lift')) {
        const bed = this.at(0, BED - 0.06, 0.06, new THREE.Vector3());
        const k = t.ease;
        patient.position.set(
          THREE.MathUtils.lerp(start.position.x, bed.x, Math.max(0, k * 1.5 - 0.5)),
          THREE.MathUtils.lerp(start.position.y, bed.y, Math.min(1, k * 1.7)),
          THREE.MathUtils.lerp(start.position.z, bed.z, Math.max(0, k * 1.5 - 0.5))
        );
        patient.yaw = start.yaw + shortest(this.yaw - start.yaw) * k;
      } else if (loaded) {
        this.at(0, BED - 0.06, 0.06, patient.position);
        patient.yaw = this.yaw;
      }
    }

    // ---- The two paramedics
    const spots: [Actor, number][] = [[a, 1], [b, -1]];
    for (const [m, end] of spots) {
      m.reach('l', null).reach('r', null).lookAt(null).bend(0);
      if (t.is('doors', 'roll', 'back')) {
        const p = this.at(0, 0, end * 1.42, new THREE.Vector3());
        m.position.set(p.x, floor(p.x, p.z), p.z);
        // One pulls, the other pushes; both look where they are going
        m.turnTo(this.yaw, dt, 12);
        m.play(t.is('doors') ? { idle: 1 } : { walk: 1 });
        for (const s of ['l', 'r'] as const) m.reach(s, this.at(s === 'l' ? 0.2 : -0.2, BED - 0.06, end * 1.1, _v));
      } else if (t.is('kneel', 'lift')) {
        // One at the chest, one at the knees; the head lies backwards
        const chest = end > 0 ? 0.42 : -0.42;
        const [sin, cos] = [Math.sin(start.yaw), Math.cos(start.yaw)];
        const other = -Math.sign((this.pos.x - start.position.x) * cos - (this.pos.z - start.position.z) * sin) || 1;
        const px = start.position.x + cos * other * 0.55 - sin * chest;
        const pz = start.position.z - sin * other * 0.55 - cos * chest;
        m.position.x += (px - m.position.x) * Math.min(1, dt * 5);
        m.position.z += (pz - m.position.z) * Math.min(1, dt * 5);
        m.position.y = floor(px, pz);
        m.turnTo(Math.atan2(-cos * other, sin * other), dt, 8);
        const far = Math.hypot(px - m.position.x, pz - m.position.z) > 0.12;
        m.play(far ? { walk: 1 } : t.is('kneel') ? { kneel: 1 } : { idle: 1 });
        stride = 1.2;
        const y = t.is('lift') ? patient.position.y + 0.1 : start.position.y + 0.2;
        const [bx, bz] = [patient.position.x - Math.sin(patient.yaw) * chest, patient.position.z - Math.cos(patient.yaw) * chest];
        if (!far) for (const s of ['l', 'r'] as const) m.reach(s, _v.set(bx - sin * (s === 'l' ? 0.16 : -0.16) * other, y, bz - cos * (s === 'l' ? 0.16 : -0.16) * other));
        m.lookAt(_v.set(bx, y, bz)).bend(t.is('lift') ? 0.6 * (1 - t.k) : 0.25);
      } else {
        const p = this.at(end * 0.55, 0, -0.9, new THREE.Vector3());
        if (t.is('load')) m.position.set(p.x, floor(p.x, p.z), p.z);
        m.turnTo(this.ambulance.headingRad, dt);
        m.play({ idle: 1 });
      }
      m.rig.root.visible = !t.done;
      m.update(dt, stride);
    }
    return t.done;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.bin.forEach((d) => d.dispose());
  }
}

function shortest(d: number): number {
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
