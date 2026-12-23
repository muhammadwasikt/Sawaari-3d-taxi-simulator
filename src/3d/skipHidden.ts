import * as THREE from 'three';

function updateWhenShown(this: THREE.Object3D, force?: boolean): void {
  if (this.visible) THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
}

/** three.js moves every part of a hidden model each frame. Models marked here wait until they are shown. */
export function skipWhenHidden(...objects: (THREE.Object3D | null)[]): void {
  for (const o of objects) if (o) o.updateMatrixWorld = updateWhenShown;
}

/** Fixes the place of everything inside, so it costs nothing per frame. */
export function freeze(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  root.updateMatrixWorld = () => {};
}
