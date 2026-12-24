import * as THREE from 'three';

const COUNT = 10;

/** Dust and steam that rise where two things have run into each other. */
export class Puffs {
  readonly group = new THREE.Group();
  private texture: THREE.CanvasTexture;
  private puffs: { sprite: THREE.Sprite; age: number; size: number; vx: number; vy: number; vz: number }[] = [];
  private next = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const soft = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    soft.addColorStop(0, 'rgba(255,255,255,0.75)');
    soft.addColorStop(0.5, 'rgba(255,255,255,0.28)');
    soft.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, 64, 64);
    this.texture = new THREE.CanvasTexture(canvas);
    for (let i = 0; i < COUNT; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, color: 0xb9b6b0, transparent: true, opacity: 0, depthWrite: false }));
      sprite.visible = false;
      this.group.add(sprite);
      this.puffs.push({ sprite, age: 9, size: 1, vx: 0, vy: 0, vz: 0 });
    }
  }

  burst(at: THREE.Vector3, count: number): void {
    for (let i = 0; i < count; i++) {
      const p = this.puffs[this.next++ % COUNT];
      p.age = -i * 0.03;
      p.size = 0.5 + Math.random() * 0.6;
      [p.vx, p.vy, p.vz] = [(Math.random() - 0.5) * 1.6, 0.5 + Math.random() * 0.7, (Math.random() - 0.5) * 1.6];
      p.sprite.position.set(at.x + (Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.4, at.z + (Math.random() - 0.5) * 0.8);
      p.sprite.material.rotation = Math.random() * 6.28;
    }
  }

  update(dt: number): void {
    for (const p of this.puffs) {
      if (p.age > 1.7) {
        p.sprite.visible = false;
        continue;
      }
      p.age += dt;
      const k = Math.max(0, p.age) / 1.7;
      p.sprite.visible = p.age > 0;
      p.sprite.position.addScaledVector(p.sprite.position.clone().set(p.vx, p.vy, p.vz), dt * (1 - k * 0.6));
      p.sprite.scale.setScalar(p.size * (0.7 + k * 2.2));
      p.sprite.material.opacity = 0.42 * (1 - k) ** 1.5;
    }
  }

  dispose(): void {
    this.texture.dispose();
    for (const p of this.puffs) p.sprite.material.dispose();
  }
}
