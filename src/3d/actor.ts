import * as THREE from 'three';
import type { HumanRig } from './humanBuilder';
import { Hands } from './hands';
import { giveJaw } from './speech';

export type Clip = 'idle' | 'walk' | 'run' | 'hail' | 'sit' | 'lie' | 'kneel';
export type Side = 'l' | 'r';

interface Reach {
  target: THREE.Vector3;
  weight: number;
  wanted: number;
  /** How fast the hand gets there, a second. */
  rate: number;
  /** The palm itself has to be there, for whoever holds something. */
  exact: boolean;
  /** The elbow is held out to the side instead of hanging, 0 to 1. */
  out: number;
}

/** Something flat between thumb and fingers: where its middle is in the world, and how it lies. */
interface Hold {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
  weight: number;
}

/** What a figure measures, for whoever has to find room for it. */
export interface Build {
  thigh: number;
  shin: number;
  /** Height of the hips above the root while sitting. */
  sitsAt: number;
  /**
   * Sitting with the back leaning by `back` and the neck bent forward by `neck`: the least that `above(y, z)` gives for
   * any point of head and hair, seen from the hips, and how far before the hips the shoulder blades are.
   */
  sitting(back: number, neck: number, above: (y: number, z: number) => number): { room: number; shoulders: number };
}
/** Lower and upper half of the back, neck and head: how they share a lean and a nod. */
const SHARE = { spine: 0.6, chest: 0.4, neck: 0.55, head: 0.45 };
/** Outline of a head with its hair: for heights above its joint the farthest that anything stands off, whichever way it turns. */
const outlines = new WeakMap<THREE.BufferGeometry, [y: number, r: number][]>();

/** What had to give so that a hand came to its place; all 0 when the arm did it with ease. */
export interface Strain {
  /** Turn of the hand about the forearm, and bend of the wrist, in radians, as wanted. */
  twist: number;
  bend: number;
  /** Metres by which the arm was too short. */
  short: number;
}

/** A forearm turns the hand by some eighty degrees to either side, a wrist bends by some fifty with ease. */
export const MOST_TWIST = 1.36;
export const MOST_BEND = 0.87;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _s = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _p1 = new THREE.Vector3();
const _goal = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _level = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);
/** From the sole of a shoe to the joint above it. */
const ANKLE_M = 0.1;
/** A sheet lies along the fingers, its face towards the palm. */
const FLAT = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));

/** The turn that takes the x axis to `along` and the y axis to `up`, which stand square to each other. */
function basis(along: THREE.Vector3, up: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, up, along.clone().cross(up)));
}

/**
 * A person who can act: blends the recorded clips by weight, and on top of them bends
 * the arms so that a hand meets a point in the world, and turns the head to look at one.
 */
export class Actor {
  readonly position = new THREE.Vector3();
  yaw = 0;
  /** Lean of the whole body, for sitting in a car that tilts. */
  tilt = new THREE.Quaternion();
  private mix = new Map<Clip, { weight: number; wanted: number }>();
  private bones: Record<string, THREE.Object3D> = {};
  private reaches: Record<Side, Reach> = {
    l: { target: new THREE.Vector3(), weight: 0, wanted: 0, rate: 10, exact: false, out: 0 },
    r: { target: new THREE.Vector3(), weight: 0, wanted: 0, rate: 10, exact: false, out: 0 },
  };
  private look: { target: THREE.Vector3; weight: number; wanted: number } = { target: new THREE.Vector3(), weight: 0, wanted: 0 };
  private clean = new Map<THREE.Object3D, THREE.Quaternion>();
  private twists: Record<Side, { now: number; wanted: number }> = { l: { now: 0, wanted: 0 }, r: { now: 0, wanted: 0 } };
  private hands: Hands | null = null;
  private holds: Record<Side, Hold> = {
    l: { at: new THREE.Vector3(), turn: new THREE.Quaternion(), weight: 0 },
    r: { at: new THREE.Vector3(), turn: new THREE.Quaternion(), weight: 0 },
  };
  /** How hard each arm had it in the last picture. */
  readonly strain: Record<Side, Strain> = { l: { twist: 0, bend: 0, short: 0 }, r: { twist: 0, bend: 0, short: 0 } };
  /** Arm, forearm and hand at rest: the lines of the bones, and the axis about which the elbow bends. */
  private limbs: Partial<Record<Side, { upper: THREE.Vector3; lower: THREE.Vector3; hinge: THREE.Vector3 }>> = {};
  private jaw: ReturnType<typeof giveJaw> = null;
  private says = 0;
  private saysWanted = 0;
  private clock = Math.random() * 9;
  private bow = 0;
  private bowWanted = 0;
  /** Bows further by itself while a hand that has to be somewhere does not get there. */
  bowsForHands = false;
  private further = 0;
  private roll = 0;
  private rollWanted = 0;
  private legTuck = 0;
  private legTuckWanted = 0;
  private isNew = true;
  private stance: { hip: number; knee: number; out: number; toe: number } | null = null;
  private hipsAt: THREE.Vector3 | null = null;
  /** Where the feet rest while sitting: height of the floor and how far ahead of the hips, in the body's axes. */
  private footFloor = 0;
  private footAhead = 0.5;
  /** Less than 1 where there is no room to either side. */
  private footApart = 1;

  constructor(readonly rig: HumanRig, clip: Clip = 'idle') {
    rig.root.traverse((o) => {
      if ((o as THREE.Bone).isBone || /^(hips|spine|chest|neck|head|clavicle|arm|forearm|hand|thigh|shin|foot|toe)/.test(o.name)) this.bones[o.name] ??= o;
    });
    for (const name of ['spine', 'chest', 'neck', 'head', 'arm_l', 'forearm_l', 'arm_r', 'forearm_r', 'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r']) {
      const bone = this.bones[name];
      if (bone) this.clean.set(bone, bone.quaternion.clone());
    }
    rig.mixer.stopAllAction();
    for (const [name, action] of Object.entries(rig.actions)) {
      action.enabled = true;
      action.setEffectiveTimeScale(1);
      action.setEffectiveWeight(name === clip ? 1 : 0);
      action.play();
      this.mix.set(name as Clip, { weight: name === clip ? 1 : 0, wanted: name === clip ? 1 : 0 });
    }
    const stands = rig.actions.idle?.getClip().tracks.find((t) => t.name === 'hips.position')?.values[1];
    if (stands) this.hipsM = stands * rig.body.scale.y;
    // The clips are driven by weight alone from here on
    rig.currentClipName = clip;
  }

  /** Which clips to blend towards; at once when `snap` is set. */
  play(weights: Partial<Record<Clip, number>>, snap = false): this {
    for (const [name, m] of this.mix) {
      m.wanted = weights[name] ?? 0;
      if (snap) m.weight = m.wanted;
    }
    return this;
  }

  place(x: number, y: number, z: number, yaw: number): this {
    this.position.set(x, y, z);
    this.yaw = yaw;
    // Wherever that is, it is not the seat of a car
    this.planted = {};
    return this.slouch(0, 0).handsOnLap(false);
  }

  turnTo(yaw: number, dt: number, rate = 9): this {
    let d = yaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * rate);
    return this;
  }

  /**
   * Puts the soles of somebody who sits on the floor of the car, `floor` above the body's own origin and at
   * most `ahead` before the hips. With `weight` 0 the legs are as in the recorded pose.
   */
  seatLegs(weight: number, floor = this.footFloor, ahead = this.footAhead, apart = 1): this {
    this.footApart = apart;
    this.legTuckWanted = THREE.MathUtils.clamp(weight, 0, 1);
    this.footFloor = floor;
    this.footAhead = ahead;
    return this;
  }

  /**
   * On both knees (0), over a crouch, to standing (1), with the feet or knees always on the ground.
   * `dip` bends the knees of somebody who stands, for whoever puts down something heavy. Null: as in the clip.
   */
  rise(k: number | null, dip = 0): this {
    if (k === null) this.stance = null;
    else {
      const s = THREE.MathUtils.smoothstep;
      const [up, stand] = [s(k, 0, 0.45), s(k, 0.4, 1)];
      const d = dip * stand;
      this.stance = {
        hip: -2 + 56 * up * (1 - stand) + 2 * stand + 34 * d,
        knee: 92 + 6 * up * (1 - stand) - 89 * stand + 52 * d,
        out: 13 * up * (1 - stand) + 7 * d,
        toe: 1 - s(k, 0.12, 0.42),
      };
    }
    return this;
  }

  /** Legs of a stance, and the hips as high as these legs are long. */
  private plant(): void {
    const { stance: p, bones } = this;
    if (!p) return;
    const rad = Math.PI / 180;
    for (const side of ['l', 'r'] as const) {
      const s = side === 'l' ? 1 : -1;
      bones[`thigh_${side}`]?.quaternion.premultiply(_q.setFromEuler(_euler.set(-p.hip * rad, 0, p.out * s * rad)));
      bones[`shin_${side}`]?.quaternion.premultiply(_q.setFromEuler(_euler.set(p.knee * rad, 0, 0)));
      // Flat on the ground as far as an ankle bends, on the toes beyond, stretched back on the knees
      const flat = Math.max(-32, Math.min(38, p.knee - p.hip));
      bones[`foot_${side}`]?.quaternion.premultiply(_q.setFromEuler(_euler.set((-flat * (1 - p.toe) + 30 * p.toe) * rad, 0, -p.out * s * rad)));
    }
    this.rig.root.updateWorldMatrix(true, true);
    let low = Infinity;
    for (const side of ['l', 'r'] as const) for (const [name, above] of [[`foot_${side}`, 0.085], [`toe_${side}`, 0.025], [`shin_${side}`, 0.055]] as const) {
      const bone = bones[name];
      if (bone) low = Math.min(low, bone.getWorldPosition(_a).y - this.position.y - above);
    }
    if (Number.isFinite(low) && bones.hips) bones.hips.position.y -= low;
  }

  /** Height of the hips above the ground, standing: no two figures are the same. Known once they have stood somewhere. */
  hipsM = 0.92;
  private hipsWanted: number | null = null;
  /**
   * Height of the hips in the world for the next picture; the body is moved to fit. The clips have them at different
   * heights, so while one goes over into another nothing else keeps somebody who sits down from sinking too low.
   */
  hipsTo(y: number): this {
    this.hipsWanted = y;
    return this;
  }

  /** Puts a hand on a point in the world. Without a point the arm goes back to the clip. */
  reach(side: Side, target: THREE.Vector3 | null, rate = 10, exact = false, out = 0): this {
    const r = this.reaches[side];
    r.out = out;
    r.exact = exact;
    r.rate = rate;
    r.wanted = target ? 1 : 0;
    if (target) r.target.copy(target);
    return this;
  }

  /** From now on this person has fingers. False for a figure without any. */
  giveFingers(): boolean {
    const { fine, body } = this.rig;
    if (!this.hands && fine) this.hands = new Hands(body, fine);
    return this.hands !== null;
  }

  /** How far a hand is open for something, and how far it has closed on it; 0 and 0 is a hand at rest. */
  grasp(side: Side, open: number, grip: number): this {
    this.hands?.set(side, open, grip);
    return this;
  }

  /**
   * Brings the notes in a hand to a place in the world, the hand and the whole arm with them: `at` is their middle,
   * and `turn` how they lie, the long side away from this hand and the top to its thumb. `weight` 0 leaves the arm alone.
   */
  hold(side: Side, at: THREE.Vector3 | null, turn: THREE.Quaternion | null, weight = 1): this {
    const h = this.holds[side];
    h.weight = at ? THREE.MathUtils.clamp(weight, 0, 1) : 0;
    if (at) h.at.copy(at);
    if (turn) h.turn.copy(turn);
    return this;
  }

  /** How hard it would be for this arm, as the body is now, to hold the notes there. */
  probe(side: Side, at: THREE.Vector3, turn: THREE.Quaternion): Strain {
    const strain = { twist: 0, bend: 0, short: 0 };
    if (this.hands) this.carry(side, { at, turn, weight: 0 }, strain);
    return strain;
  }

  /** Where the notes in this hand are now, and how they lie. */
  held(side: Side, at: THREE.Vector3, turn: THREE.Quaternion): void {
    if (!this.hands) return;
    const hand = this.bones[`hand_${side}`];
    this.hands.held(side, at, turn);
    hand.localToWorld(at);
    turn.premultiply(hand.getWorldQuaternion(_q));
  }

  lookAt(target: THREE.Vector3 | null): this {
    this.look.wanted = target ? 1 : 0;
    if (target) this.look.target.copy(target);
    return this;
  }

  /** Turns the palm of a reaching hand upwards (1), or back down (-1). */
  palm(side: Side, up: number): this {
    this.twists[side].wanted = up;
    return this;
  }

  /** Lips and head move as in talk while this is on. */
  speak(on: boolean): this {
    if (on && !this.jaw) this.jaw = giveJaw(this.rig.root);
    this.saysWanted = on ? 1 : 0;
    return this;
  }

  /** Between thumb and fingers: where something flat is held, and how it lies there. */
  grip(side: Side, out: THREE.Object3D, past = 0): void {
    const hand = this.bones[`hand_${side}`];
    const s = side === 'l' ? 1 : -1;
    hand.localToWorld(out.position.set(s * 0.014, -0.125 - past, 0.022));
    hand.getWorldQuaternion(out.quaternion).multiply(_s.setFromRotationMatrix(FLAT));
  }

  /** Leans the upper body to a side, to the left with more than 0. */
  lean(angle: number): this {
    this.rollWanted = angle;
    return this;
  }

  private posture = { back: 0, neck: 0, backWanted: 0, neckWanted: 0 };
  /** Leans the back of somebody who sits against the seat and bends the neck forward, in radians. */
  slouch(back: number, neck: number): this {
    [this.posture.backWanted, this.posture.neckWanted] = [back, neck];
    return this;
  }

  private measured: Build | null | undefined;
  /** Null for a figure without a head or a way to sit. */
  get build(): Build | null {
    return (this.measured === undefined ? (this.measured = this.measure()) : this.measured);
  }

  private measure(): Build | null {
    const clip = this.rig.actions.sit?.getClip();
    const names = ['hips', 'spine', 'chest', 'neck', 'head'];
    const chain = names.map((n) => this.bones[n]);
    let mesh: THREE.SkinnedMesh | null = null;
    this.rig.body.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && o.name !== 'person_far') mesh = o as THREE.SkinnedMesh;
    });
    if (!clip || !mesh || chain.some((b) => !b)) return null;
    const { geometry, skeleton } = mesh as THREE.SkinnedMesh;
    const scale = this.rig.body.scale.y;
    let outline = outlines.get(geometry);
    if (!outline) {
      const at = skeleton.bones.indexOf(this.bones.head as THREE.Bone);
      const { position, skinIndex, skinWeight } = geometry.attributes;
      const rings = new Map<number, number>();
      for (let i = 0; i < position.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === at) w += skinWeight.getComponent(i, k);
        if (w < 0.5) continue;
        const p = _a.fromBufferAttribute(position, i).applyMatrix4(skeleton.boneInverses[at]);
        const ring = Math.ceil(p.y / 0.025);
        rings.set(ring, Math.max(rings.get(ring) ?? 0, Math.hypot(p.x, p.z)));
      }
      outline = [...rings].filter(([ring]) => ring > 2).map(([ring, r]) => [ring * 0.025, r]);
      outlines.set(geometry, outline);
    }
    // The first picture of the clip: how each joint is turned about the axis from hip to hip
    const start = (bone: string, what: string) => clip.tracks.find((t) => t.name === `${bone}.${what}`)?.values;
    const pitch = names.map((n) => {
      const q = start(n, 'quaternion');
      return q ? 2 * Math.atan2(q[0], q[3]) : 0;
    });
    const steps = chain.slice(1).map((b) => [b.position.y * scale, b.position.z * scale]);
    const crown = outline.map(([y, r]) => [y * scale, r * scale]);
    const sitting: Build['sitting'] = (back, neck, above) => {
      const more = [0, -back * SHARE.spine, -back * SHARE.chest, neck * SHARE.neck, neck * SHARE.head];
      let [y, z, turn, shoulders] = [0, 0, pitch[0], 0];
      steps.forEach(([dy, dz], i) => {
        const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
        [y, z] = [y + dy * cos - dz * sin, z + dy * sin + dz * cos];
        turn += pitch[i + 1] + more[i + 1];
        // Between the shoulder blades, three quarters up the chest
        if (names[i + 1] === 'chest') shoulders = z + Math.sin(turn) * 0.2 * scale;
      });
      const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
      let room = Infinity;
      for (const [dy, r] of crown) for (const s of [-r, 0, r]) room = Math.min(room, above(y + dy * cos - s * sin, z + dy * sin + s * cos));
      return { room, shoulders };
    };
    const long = (n: string) => this.bones[n].position.length() * scale;
    return { thigh: long('shin_l'), shin: long('foot_l'), sitsAt: (start('hips', 'position')?.[1] ?? 0.34) * scale, sitting };
  }

  /** Bends the upper body forward, in radians. */
  bend(angle: number): this {
    this.bowWanted = angle;
    return this;
  }

  /** `tucked`: the side on which there is no room for an elbow. */
  private lap = { now: 0, wanted: 0, tucked: null as Side | null };
  /** Hands that have nothing to do lie on the thighs, the fingers down over them. */
  handsOnLap(on: boolean, tucked: Side | null = null): this {
    this.lap.tucked = tucked;
    this.lap.wanted = on ? 1 : 0;
    return this;
  }

  hand(side: Side, out = new THREE.Vector3()): THREE.Vector3 {
    // A little past the wrist, in the palm
    return this.bones[`hand_${side}`].localToWorld(out.set(side === 'l' ? 0.03 : -0.03, -0.045, 0.035));
  }

  bone(name: string): THREE.Object3D | undefined {
    return this.bones[name];
  }

  /** Goes along with the car in the pose it has. */
  follow(): void {
    const { root } = this.rig;
    root.position.copy(this.position);
    root.quaternion.setFromAxisAngle(_a.set(0, 1, 0), this.yaw).premultiply(this.tilt);
  }

  update(dt: number, stride = 0): void {
    this.clock += dt;
    this.says += (this.saysWanted - this.says) * (1 - Math.exp(-12 * dt));
    // Syllables of uneven length, with short stops between words
    const t = this.clock;
    const syllable = Math.max(0, Math.sin(t * 17 + Math.sin(t * 5.3) * 1.7)) * (Math.sin(t * 2.9 + Math.sin(t * 1.1)) > -0.55 ? 1 : 0.1);
    this.jaw?.open(this.says * (0.12 + 0.88 * syllable));
    const ease = 1 - Math.exp(-9 * dt);
    let sum = 0;
    for (const m of this.mix.values()) sum += m.weight += (m.wanted - m.weight) * ease;
    for (const [name, m] of this.mix) {
      const action = this.rig.actions[name];
      action?.setEffectiveWeight(m.weight / (sum || 1));
      if (name === 'walk') action?.setEffectiveTimeScale(stride > 0 ? stride / 1.15 : 1);
    }
    // The mixer writes a bone only when its clip moves it, so what was added last time is taken off first
    for (const [bone, q] of this.clean) bone.quaternion.copy(q);
    if (this.hipsAt && this.bones.hips) this.bones.hips.position.copy(this.hipsAt);
    this.rig.mixer.update(dt);
    if (this.bones.hips) this.hipsAt = (this.hipsAt ?? new THREE.Vector3()).copy(this.bones.hips.position);
    for (const [bone, q] of this.clean) q.copy(bone.quaternion);
    const { root } = this.rig;
    root.position.copy(this.position);
    root.quaternion.setFromAxisAngle(_a.set(0, 1, 0), this.yaw).premultiply(this.tilt);

    if (this.bowsForHands) {
      // What the last picture showed: how far the worse of the two hands was away
      const off = Math.max(...(['l', 'r'] as const).map((side) => (this.reaches[side].exact && this.reaches[side].wanted && this.reaches[side].weight > 0.9 ? this.hand(side, _a).distanceTo(this.reaches[side].target) : 0)));
      this.further = THREE.MathUtils.clamp(this.further + (off > 0.03 ? Math.min(2.4, off * 22) : -0.9) * dt, 0, 0.75);
    }
    this.bow += (Math.min(1.35, this.bowWanted + this.further) - this.bow) * ease;
    if (Math.abs(this.bow) > 0.003) {
      _q.setFromAxisAngle(_a.set(1, 0, 0), this.bow / 2);
      this.bones.spine?.quaternion.multiply(_q);
      this.bones.chest?.quaternion.multiply(_q);
    }
    const p = this.posture;
    p.back += (p.backWanted - p.back) * (this.isNew ? 1 : ease);
    p.neck += (p.neckWanted - p.neck) * (this.isNew ? 1 : ease);
    if (Math.abs(p.back) + Math.abs(p.neck) > 0.003) for (const [name, by] of [['spine', -p.back * SHARE.spine], ['chest', -p.back * SHARE.chest], ['neck', p.neck * SHARE.neck], ['head', p.neck * SHARE.head]] as const) {
      this.bones[name]?.quaternion.multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), by));
    }
    this.roll += (this.rollWanted - this.roll) * ease;
    if (Math.abs(this.roll) > 0.003) {
      _q.setFromAxisAngle(_a.set(0, 0, 1), -this.roll / 2);
      this.bones.spine?.quaternion.multiply(_q);
      this.bones.chest?.quaternion.multiply(_q);
    }
    this.plant();
    if (this.hipsWanted !== null && this.bones.hips) {
      this.bones.hips.updateWorldMatrix(true, false);
      const by = this.hipsWanted - this.bones.hips.getWorldPosition(_a).y;
      root.position.y = this.position.y += by;
      this.footFloor -= by;
    }
    else if (!this.stance && Math.abs(this.bow) < 0.01 && this.legTuck < 0.01 && this.bones.hips && (this.mix.get('idle')?.weight ?? 0) / (sum || 1) > 0.98) {
      this.bones.hips.updateWorldMatrix(true, false);
      this.hipsM += (this.bones.hips.getWorldPosition(_a).y - root.position.y - this.hipsM) * ease;
    }
    this.hipsWanted = null;
    // Somebody who has just come is sitting already
    this.legTuck += (this.legTuckWanted - this.legTuck) * (this.isNew ? 1 : ease);
    this.isNew = false;
    const steps = Boolean(this.planted.l || this.planted.r);
    const needsTuck = this.legTuck > 0.005 || steps;
    this.look.weight += (this.look.wanted - this.look.weight) * (1 - Math.exp(-5 * dt));
    const rL = this.reaches.l;
    const rR = this.reaches.r;
    rL.weight += (rL.wanted - rL.weight) * (1 - Math.exp(-rL.rate * dt));
    rR.weight += (rR.wanted - rR.weight) * (1 - Math.exp(-rR.rate * dt));
    this.twists.l.now += (this.twists.l.wanted - this.twists.l.now) * (1 - Math.exp(-8 * dt));
    this.twists.r.now += (this.twists.r.wanted - this.twists.r.now) * (1 - Math.exp(-8 * dt));
    this.hands?.update(dt);
    this.lap.now += (this.lap.wanted - this.lap.now) * (1 - Math.exp(-7 * dt));
    const holds = this.hands && this.holds.l.weight + this.holds.r.weight > 0;
    if (!needsTuck && !holds && this.look.weight <= 0.01 && rL.weight <= 0.01 && rR.weight <= 0.01 && this.lap.now <= 0.01) return;

    root.updateWorldMatrix(true, true);
    if (needsTuck) for (const side of ['l', 'r'] as const) this.restFoot(side, this.planted[side] ? 1 : this.legTuck);
    if (this.look.weight > 0.01) this.turnHead();
    if (this.lap.now > 0.01) for (const [side, r] of [['l', rL], ['r', rR]] as const) this.layHand(side, this.lap.now * (1 - r.weight) * (1 - this.holds[side].weight));
    for (const [side, r] of [['l', rL], ['r', rR]] as const) {
      if (r.weight <= 0.01) continue;
      this.bendArm(side, r.target, r.weight);
      // The palm is not in line with the arm: what it missed by is added to the goal
      if (r.exact && r.weight > 0.5) for (let i = 0; i < 2; i++) this.bendArm(side, _goal.copy(i ? _goal : r.target).add(r.target).sub(this.hand(side, _palm)), r.weight);
    }
    if (holds) for (const side of ['l', 'r'] as const) if (this.holds[side].weight > 0) this.carry(side);
  }

  private limb(side: Side): { upper: THREE.Vector3; lower: THREE.Vector3; hinge: THREE.Vector3 } {
    // In the rest pose no bone is turned, so the way to the next joint is the line of the bone
    return (this.limbs[side] ??= (() => {
      const upper = this.bones[`forearm_${side}`].position.clone().normalize();
      const lower = this.bones[`hand_${side}`].position.clone().normalize();
      return { upper, lower, hinge: upper.clone().cross(lower).normalize() };
    })());
  }

  /**
   * The arm that brings a hand to its place. The elbow is a hinge, the forearm turns the hand about its own line and
   * the wrist does the rest, each no further than it can.
   */
  private carry(side: Side, { at, turn, weight }: Hold = this.holds[side], strain = this.strain[side]): void {
    const [upper, lower, hand] = [this.bones[`arm_${side}`], this.bones[`forearm_${side}`], this.bones[`hand_${side}`]];
    const rest = this.limb(side);
    upper.updateWorldMatrix(true, true);
    const shoulder = upper.getWorldPosition(new THREE.Vector3());
    const scale = hand.getWorldScale(_a).x;
    const l1 = lower.position.length() * scale;
    const l2 = hand.position.length() * scale;
    // How the hand must lie, and from that where its wrist is
    const [inHand, lies] = [new THREE.Vector3(), new THREE.Quaternion()];
    this.hands!.held(side, inHand, lies);
    const palm = turn.clone().multiply(lies.invert());
    const wrist = at.clone().sub(inHand.multiplyScalar(scale).applyQuaternion(palm));
    const line = wrist.sub(shoulder);
    strain.short = Math.max(0, line.length() - (l1 + l2 - 0.004));
    const reach = THREE.MathUtils.clamp(line.length(), Math.abs(l1 - l2) + 0.03, l1 + l2 - 0.004);
    line.normalize();
    // Elbows hang, a little out and back
    const s = side === 'l' ? 1 : -1;
    const pole = new THREE.Vector3(s * (0.28 + 0.55 * Math.max(weight > 0 ? 1 - weight : 0, THREE.MathUtils.clamp((-line.y - 0.3) * 3, 0, 1) * THREE.MathUtils.clamp(this.bow * 2 - 0.5, 0, 1))), -1, -0.62).applyQuaternion(this.rig.root.quaternion);
    pole.addScaledVector(line, -pole.dot(line)).normalize();
    const cos = THREE.MathUtils.clamp((l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach), -1, 1);
    const elbow = pole.multiplyScalar(l1 * Math.sqrt(1 - cos * cos)).addScaledVector(line, l1 * cos);
    const [d1, d2] = [elbow.clone().normalize(), line.multiplyScalar(reach).sub(elbow).normalize()];
    const hinge = d1.clone().cross(d2);
    if (hinge.lengthSq() < 1e-6) return;
    hinge.normalize();
    const q1 = basis(d1, hinge).multiply(basis(rest.upper, rest.hinge).invert());
    const q2 = basis(d2, hinge).multiply(basis(rest.lower, rest.hinge).invert());
    // What is left for the hand: a turn about the forearm, then the wrist
    const own = q2.clone().invert().multiply(palm);
    const along = rest.lower.x * own.x + rest.lower.y * own.y + rest.lower.z * own.z;
    let twist = 2 * Math.atan2(along, own.w);
    if (twist > Math.PI) twist -= 2 * Math.PI;
    if (twist < -Math.PI) twist += 2 * Math.PI;
    strain.twist = twist;
    const about = new THREE.Quaternion().setFromAxisAngle(rest.lower, twist);
    const swing = own.multiply(about.invert());
    if (swing.w < 0) swing.set(-swing.x, -swing.y, -swing.z, -swing.w);
    strain.bend = 2 * Math.acos(Math.min(1, swing.w));
    if (strain.bend > MOST_BEND) swing.slerp(_level.identity(), 1 - MOST_BEND / strain.bend);
    twist = THREE.MathUtils.clamp(twist, -MOST_TWIST, MOST_TWIST);
    swing.multiply(about.setFromAxisAngle(rest.lower, twist));
    if (weight === 0) return;
    const inv = upper.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    upper.quaternion.slerp(inv.multiply(q1), weight);
    lower.quaternion.slerp(q1.invert().multiply(q2), weight);
    hand.quaternion.slerp(swing, weight);
    this.hands!.twist(side, rest.lower, twist * weight);
    upper.updateWorldMatrix(false, true);
  }

  /** The feet stand under the hips. */
  private kneesAhead = false;
  private planted: Partial<Record<Side, THREE.Vector3>> = {};
  /** Keeps the sole of a foot on a point in the world while the body moves on; null gives the leg back. */
  plantFoot(side: Side, at: THREE.Vector3 | null, under = false): this {
    this.kneesAhead = under;
    if (at) (this.planted[side] ??= new THREE.Vector3()).copy(at);
    else delete this.planted[side];
    return this;
  }

  /** Bends hip and knee so that the foot stands on the floor before the seat, level as it was. */
  private restFoot(side: Side, weight: number): void {
    const thigh = this.bones[`thigh_${side}`];
    const shin = this.bones[`shin_${side}`];
    const foot = this.bones[`foot_${side}`];
    if (!thigh || !shin || !foot) return;
    const { root } = this.rig;
    const hip = thigh.getWorldPosition(_a);
    const knee = shin.getWorldPosition(_b);
    const ankle = foot.getWorldPosition(_c);
    const l1 = hip.distanceTo(knee);
    const l2 = knee.distanceTo(ankle);
    foot.getWorldQuaternion(_level);
    const from = root.worldToLocal(_d.copy(hip));
    const x = (from.x * 0.6 + (side === 'l' ? 0.055 : -0.055)) * this.footApart;
    // From a high seat the feet hang in the air rather than going back under it
    const most = Math.sqrt(Math.max(0.01, ((l1 + l2) * 0.985) ** 2 - (this.footAhead * 0.88) ** 2));
    // Over the high sill of a low car the foot comes a little above the hip
    const down = Math.max(-0.12, Math.min(most, from.y - this.footFloor - ANKLE_M));
    const far = Math.sqrt(Math.max(0.01, ((l1 + l2) * 0.985) ** 2 - down * down));
    const goal = root.localToWorld(_e.set(x, from.y - down, from.z + Math.min(far, this.footAhead)));
    const planted = this.planted[side];
    if (planted) goal.copy(planted).y += ANKLE_M;
    const line = goal.sub(hip);
    const reach = THREE.MathUtils.clamp(line.length(), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.003);
    const short = planted ? line.length() - reach : 0;
    line.normalize();
    // Over a foot that stands under the hips a knee goes forward, not up
    const pole = (planted && this.kneesAhead ? _d.set(side === 'l' ? 0.1 : -0.1, 0.45, 1) : _d.set(side === 'l' ? 0.12 : -0.12, 1, 0.1)).applyQuaternion(root.quaternion);
    pole.addScaledVector(line, -pole.dot(line)).normalize();
    const cos = THREE.MathUtils.clamp((l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach), -1, 1);
    const newKnee = pole.multiplyScalar(l1 * Math.sqrt(1 - cos * cos)).addScaledVector(line, l1 * cos);
    const newAnkle = line.multiplyScalar(reach).add(hip);
    this.swing(thigh, knee.sub(hip), newKnee, weight);
    thigh.updateWorldMatrix(false, true);
    shin.getWorldPosition(_b);
    foot.getWorldPosition(_c);
    this.swing(shin, _c.sub(_b), newAnkle.sub(_b), weight);
    shin.updateWorldMatrix(false, true);
    // Too short a leg stands on its toes
    if (short > 0.005) _level.premultiply(_q.setFromAxisAngle(_e.set(1, 0, 0).applyQuaternion(root.quaternion), Math.min(0.7, short / 0.14)));
    foot.quaternion.slerp(shin.getWorldQuaternion(_s).invert().multiply(_level), weight);
    foot.updateWorldMatrix(false, true);
  }

  /** A hand flat on its thigh, a little behind the knee, with a loose elbow. */
  private layHand(side: Side, weight: number): void {
    const [thigh, shin, lower, hand] = [this.bones[`thigh_${side}`], this.bones[`shin_${side}`], this.bones[`forearm_${side}`], this.bones[`hand_${side}`]];
    if (weight <= 0.01 || !thigh || !shin || !lower || !hand) return;
    const s = side === 'l' ? 1 : -1;
    const hip = thigh.getWorldPosition(new THREE.Vector3());
    const along = shin.getWorldPosition(new THREE.Vector3()).sub(hip);
    const { quaternion } = this.rig.root;
    // Off the bone by the thickness of the leg, square to it
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion);
    up.addScaledVector(along, -up.dot(along) / along.lengthSq()).normalize();
    // Bowed low there is no room between belly and thigh: then it lies nearer to the knee
    const low = THREE.MathUtils.clamp(this.bow - 0.1, 0, 0.8);
    // A knee drawn up to the chest leaves the hand further down the thigh, not before the face
    const drawn = THREE.MathUtils.clamp(along.y / along.length() - 0.15, 0, 0.6);
    const wrist = hip.addScaledVector(along, 0.57 + 0.35 * low - (this.lap.tucked === side ? 0 : 0.7) * drawn).addScaledVector(up, 0.092 - 0.03 * low).add(_e.set(s * ((this.lap.tucked === side ? 0.07 : 0.11) * low + (this.lap.tucked === side ? 0 : 0.1) * drawn - 0.008), 0, 0).applyQuaternion(quaternion));
    // `bendArm` stops the wrist short of its goal by the length of a palm
    const shoulder = this.bones[`arm_${side}`].getWorldPosition(new THREE.Vector3());
    if (!this.reaches[side].wanted) this.reaches[side].out = -0.2 + (this.lap.tucked === side ? (this.hipsM > 0.93 ? 0.25 : 0.5) : 0.65) * low;
    this.bendArm(side, wrist.addScaledVector(shoulder.sub(wrist).normalize(), -0.07), weight);
    // The palm looks into the leg and the fingers lie along it, turned in a little
    along.normalize().addScaledVector(_e.set(-s, 0, 0).applyQuaternion(quaternion), 0.35).normalize();
    const from = this.palmOf(side);
    const y = along.clone().negate();
    const palm = up.negate().addScaledVector(y, -up.dot(y)).normalize();
    const want = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(palm.clone().cross(y).negate(), y, palm.clone())).multiply(from);
    hand.quaternion.slerp(lower.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(want), weight);
    hand.updateWorldMatrix(false, true);
  }

  private palms: Partial<Record<Side, THREE.Quaternion>> = {};
  /** From the axes of a palm (y to the wrist, z out of the palm) to those of the hand bone, which hangs in the rest pose with the thumb ahead. */
  private palmOf(side: Side): THREE.Quaternion {
    return (this.palms[side] ??= (() => {
      const s = side === 'l' ? 1 : -1;
      const y = new THREE.Vector3(-0.45 * s, 0.85, -0.3).normalize();
      const z = new THREE.Vector3(-0.88 * s, -0.45, 0.045);
      z.addScaledVector(y, -z.dot(y)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)).invert();
    })());
  }

  private turnHead(): void {
    const { head } = this.bones;
    if (!head) return;
    const { root } = this.rig;
    head.getWorldPosition(_a);
    // Where the target lies as seen from the body
    _b.copy(this.look.target).sub(_a).applyQuaternion(_q.copy(root.quaternion).invert());
    const yaw = THREE.MathUtils.clamp(Math.atan2(_b.x, _b.z), -1.15, 1.15) * this.look.weight;
    const pitch = THREE.MathUtils.clamp(-Math.atan2(_b.y, Math.hypot(_b.x, _b.z)), -0.5, 0.6) * this.look.weight + this.says * (0.045 * Math.sin(this.clock * 4.1) + 0.03 * Math.sin(this.clock * 7.7));
    for (const [bone, share] of [[this.bones.neck, 0.35], [head, 0.65]] as const) {
      if (!bone) continue;
      _q.setFromEuler(_euler.set(pitch * share, yaw * share, this.says * 0.035 * Math.sin(this.clock * 2.3) * share, 'YXZ'));
      bone.quaternion.premultiply(_q);
    }
    this.bones.neck?.updateWorldMatrix(false, true);
    // What the body does below the neck turns the face as well: the rest of the way to the one who is looked at
    if (this.look.weight < 0.2) return;
    head.getWorldPosition(_a);
    _b.copy(this.look.target).sub(_a);
    _c.set(0, 0, 1).applyQuaternion(head.getWorldQuaternion(_q));
    let off = Math.atan2(_b.x, _b.z) - Math.atan2(_c.x, _c.z);
    off = Math.atan2(Math.sin(off), Math.cos(off));
    if (Math.abs(off) > 0.9) return;
    _p.setFromAxisAngle(_d.set(0, 1, 0), off * 0.85 * this.look.weight).multiply(_q);
    head.quaternion.copy(head.parent!.getWorldQuaternion(_s).invert().multiply(_p));
    head.updateWorldMatrix(false, true);
  }

  /** Two-bone reach: the elbow hangs down and a little out, as an arm does. */
  private bendArm(side: Side, target: THREE.Vector3, weight: number): void {
    const upper = this.bones[`arm_${side}`];
    const lower = this.bones[`forearm_${side}`];
    const hand = this.bones[`hand_${side}`];
    if (!upper || !lower || !hand) return;
    const shoulder = upper.getWorldPosition(_a);
    const elbow = lower.getWorldPosition(_b);
    const wrist = hand.getWorldPosition(_c);
    const l1 = shoulder.distanceTo(elbow);
    const l2 = elbow.distanceTo(wrist);
    const line = _d.copy(target).sub(shoulder);
    // The palm, not the wrist, has to arrive
    const reach = THREE.MathUtils.clamp(line.length() - 0.07, Math.abs(l1 - l2) + 0.03, l1 + l2 - 0.004);
    line.normalize();
    const out = _e.set(side === 'l' ? 0.45 : -0.45, 0, -0.25).applyQuaternion(this.rig.root.quaternion).addScaledVector(DOWN, 1 - this.reaches[side].out * 1.25);
    out.addScaledVector(line, -out.dot(line)).normalize();
    const cos = THREE.MathUtils.clamp((l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach), -1, 1);
    const sin = Math.sqrt(1 - cos * cos);
    const newElbow = out.multiplyScalar(l1 * sin).addScaledVector(line, l1 * cos).add(shoulder);
    const newWrist = line.multiplyScalar(reach).add(shoulder);
    this.swing(upper, elbow.sub(shoulder), _p1.copy(newElbow).sub(shoulder), weight);
    upper.updateWorldMatrix(false, true);
    lower.getWorldPosition(_b);
    hand.getWorldPosition(_c);
    this.swing(lower, _c.sub(_b), newWrist.sub(_b), weight);
    lower.updateWorldMatrix(false, true);
    // Forearm and hand share the turn about their own line, as two bones in an arm do
    const twist = this.twists[side];
    if (Math.abs(twist.now) < 0.01) return;
    lower.getWorldPosition(_b);
    const axis = hand.getWorldPosition(_c).sub(_b).normalize();
    if (this.hands) {
      const angle = (side === 'l' ? -1 : 1) * twist.now * 1.35 * weight;
      const { lower: own } = this.limb(side);
      hand.quaternion.premultiply(_q.setFromAxisAngle(own, angle));
      this.hands.twist(side, own, angle);
      hand.updateWorldMatrix(false, true);
      return;
    }
    for (const [bone, share] of [[lower, 0.45], [hand, 0.55]] as const) {
      const turn = _q.setFromAxisAngle(axis, (side === 'l' ? -1 : 1) * twist.now * share * 1.35 * weight);
      bone.getWorldQuaternion(_p).premultiply(turn);
      bone.quaternion.copy(bone.parent!.getWorldQuaternion(_s).invert().multiply(_p));
      bone.updateWorldMatrix(false, true);
    }
  }

  private swing(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, weight: number): void {
    _q.setFromUnitVectors(from.normalize(), to.normalize());
    bone.getWorldQuaternion(_p);
    bone.parent!.getWorldQuaternion(_s).invert();
    const goal = _s.multiply(_q.multiply(_p));
    bone.quaternion.slerp(goal, weight);
  }

  dispose(): void {
    this.jaw?.dispose();
    this.rig.root.removeFromParent();
    this.rig.dispose();
  }
}
