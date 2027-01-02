import * as THREE from 'three';

let skipping = false;
const own = THREE.Object3D.prototype.updateMatrixWorld;
THREE.Object3D.prototype.updateMatrixWorld = function (force?: boolean): void {
  // Bones are never shown themselves, and whoever is drawn is drawn where they are: a figure without them stays behind
  if (skipping && !this.visible && !(this as THREE.Bone).isBone) {
    // Everything below it is put in its place when it is shown again
    this.matrixWorldNeedsUpdate = true;
    return;
  }
  own.call(this, force);
};

/** Draws without working out where hidden things are; of five hundred things in a street some three hundred and fifty are hidden. */
export function withoutHidden(draw: () => void): void {
  skipping = true;
  try {
    draw();
  } finally {
    skipping = false;
  }
}
