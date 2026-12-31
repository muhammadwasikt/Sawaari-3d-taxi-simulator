// Unpacks the Rocketbox figures that lie in ../public/assets/people/hd (MIT, see docs/ASSET_INVENTORY.md) for Blender.
// Run it from a folder with: npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
// node <path>/decode-people.mjs <folder of the figures>   writes the .glb files into the current folder
import { createRequire } from 'node:module';
import path from 'node:path';

const need = createRequire(path.join(process.cwd(), 'package.json'));
const load = (n) => import(need.resolve(n));
const { NodeIO } = await load('@gltf-transform/core');
const { ALL_EXTENSIONS } = await load('@gltf-transform/extensions');
const { dequantize } = await load('@gltf-transform/functions');
const { MeshoptDecoder } = await load('meshoptimizer');
const { default: sharp } = await load('sharp');

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const n of ['man_a', 'man_b', 'man_c', 'officer', 'medic_b', 'woman_a', 'woman_b', 'woman_c']) {
  const d = await io.read(path.join(process.argv[2], `${n}.glb`));
  await d.transform(dequantize());
  for (const e of d.getRoot().listExtensionsUsed()) if (/meshopt|webp|quantization/.test(e.extensionName)) e.dispose();
  for (const t of d.getRoot().listTextures()) t.setImage(await sharp(Buffer.from(t.getImage())).png().toBuffer()).setMimeType('image/png');
  await io.write(`${n}.glb`, d);
}
