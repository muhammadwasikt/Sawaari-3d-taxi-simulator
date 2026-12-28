import * as THREE from 'three';

/** Pictures of one size as the layers of one texture. The canvases are given back. */
function stack(pictures: THREE.CanvasTexture[]): THREE.DataArrayTexture {
  const { width, height } = pictures[0].image as HTMLCanvasElement;
  const data = new Uint8Array(width * height * 4 * pictures.length);
  const scratch = document.createElement('canvas');
  scratch.width = width;
  scratch.height = height;
  const ctx = scratch.getContext('2d', { willReadFrequently: true })!;
  // Canvases are uploaded upside down, a block of numbers is not
  ctx.setTransform(1, 0, 0, -1, 0, height);
  pictures.forEach((p, i) => {
    const canvas = p.image as HTMLCanvasElement;
    ctx.drawImage(canvas, 0, 0, width, height);
    data.set(ctx.getImageData(0, 0, width, height).data, i * width * height * 4);
    canvas.width = canvas.height = 1;
  });
  const tex = new THREE.DataArrayTexture(data, width, height, pictures.length);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = pictures[0].anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * All kinds of house wall in one material, so that a block of houses is one draw call and not six.
 * The geometry says with `layer` which of the pictures it wears.
 */
export function layeredWalls(walls: readonly { map: THREE.CanvasTexture; lights: THREE.CanvasTexture }[], like: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const maps = stack(walls.map((w) => w.map));
  const lights = stack(walls.map((w) => w.lights));
  // A speck: three only asks whether there is a picture, the real ones are looked up below
  const speck = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  speck.needsUpdate = true;
  const material = like.clone();
  material.map = material.emissiveMap = speck;
  material.name = 'walls';
  material.userData.layered = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wallMaps = { value: maps };
    shader.uniforms.wallLights = { value: lights };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float layer;\nvarying float vLayer;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvLayer = layer;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray wallMaps;\nuniform sampler2DArray wallLights;\nvarying float vLayer;')
      .replace('#include <map_fragment>', 'diffuseColor *= texture( wallMaps, vec3( vMapUv, floor( vLayer + 0.5 ) ) );')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= texture( wallLights, vec3( vEmissiveMapUv, floor( vLayer + 0.5 ) ) ).rgb;');
  };
  material.customProgramCacheKey = () => 'layered-walls';
  material.addEventListener('dispose', () => [maps, lights, speck].forEach((t) => t.dispose()));
  return material;
}

/**
 * Ground, kerbs, markings, posts, roofs and trunks in one material: a colour in every point, and for the ground a
 * picture on top. Layer 0 has none. `tones` darkens the pictures when it is wet.
 */
export function layeredCity(pictures: readonly THREE.Texture[], size: number): { material: THREE.MeshStandardMaterial; tones: THREE.Color[] } {
  const data = new Uint8Array(size * size * 4 * (pictures.length + 1)).fill(255);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(1, 0, 0, -1, 0, size);
  pictures.forEach((p, i) => {
    ctx.drawImage(p.image as CanvasImageSource, 0, 0, size, size);
    data.set(ctx.getImageData(0, 0, size, size).data, (i + 1) * size * size * 4);
  });
  canvas.width = canvas.height = 1;
  const maps = new THREE.DataArrayTexture(data, size, size, pictures.length + 1);
  maps.colorSpace = THREE.SRGBColorSpace;
  maps.wrapS = maps.wrapT = THREE.RepeatWrapping;
  maps.magFilter = THREE.LinearFilter;
  maps.minFilter = THREE.LinearMipmapLinearFilter;
  maps.generateMipmaps = true;
  maps.anisotropy = pictures[0].anisotropy;
  maps.needsUpdate = true;
  const speck = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  speck.needsUpdate = true;
  const tones = [new THREE.Color(1, 1, 1), ...pictures.map(() => new THREE.Color(1, 1, 1))];
  const material = new THREE.MeshStandardMaterial({ name: 'one_city', map: speck, vertexColors: true, roughness: 0.9 });
  material.userData.layered = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.groundMaps = { value: maps };
    shader.uniforms.tones = { value: tones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float layer;\nuniform vec3 tones[${tones.length}];\nvarying float vLayer;\nvarying vec3 vTone;`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvLayer = layer;\nvTone = tones[int(layer + 0.5)];');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray groundMaps;\nvarying float vLayer;\nvarying vec3 vTone;')
      .replace('#include <map_fragment>', 'diffuseColor.rgb *= texture( groundMaps, vec3( vMapUv, floor( vLayer + 0.5 ) ) ).rgb * vTone;');
  };
  material.customProgramCacheKey = () => 'one-city';
  material.addEventListener('dispose', () => [maps, speck].forEach((t) => t.dispose()));
  return { material, tones };
}

/** Several geometries with the same attributes as one, each marked with a number of its own. */
export function withLayer(geometry: THREE.BufferGeometry, layer: number): THREE.BufferGeometry {
  return geometry.setAttribute('layer', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(layer), 1));
}

/** Gives a geometry the colour of its material, on top of a tint it may have. */
export function withColour(geometry: THREE.BufferGeometry, colour: THREE.Color): THREE.BufferGeometry {
  const n = geometry.getAttribute('position').count;
  const tint = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = tint ? tint.getX(i) : 1;
    data[i * 3] = colour.r * t;
    data[i * 3 + 1] = colour.g * t;
    data[i * 3 + 2] = colour.b * t;
  }
  return geometry.setAttribute('color', new THREE.BufferAttribute(data, 3));
}
