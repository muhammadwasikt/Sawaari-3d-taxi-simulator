#!/usr/bin/env node
/**
 * Packs what build_kit.py wrote into one small GLB: a mesh for every part of the kit.
 *
 * Usage: TOOLS_DIR=<folder with @gltf-transform and meshoptimizer> node scripts/city/pack-kit.mjs <folder with kit.json> <out.glb>
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const load = (name) => import(pathToFileURL(need.resolve(name)).href);
const { Document, NodeIO } = await load('@gltf-transform/core');
const { EXTMeshoptCompression, KHRMeshQuantization } = await load('@gltf-transform/extensions');
const { weld, reorder, quantize } = await load('@gltf-transform/functions');
const { MeshoptEncoder } = await load('meshoptimizer');
await MeshoptEncoder.ready;

const [, , from, out] = process.argv;
const kit = JSON.parse(fs.readFileSync(path.join(from, 'kit.json'), 'utf8'));
const bytes = fs.readFileSync(path.join(from, 'kit.bin'));
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene();
const material = doc.createMaterial('kit');
for (const [name, part] of Object.entries(kit)) {
  const read = (label, Type) => new Type(bytes.buffer.slice(bytes.byteOffset + part[label][0], bytes.byteOffset + part[label][0] + part[label][1]));
  const colours = read('color', Float32Array);
  // The kind of surface travels in the fourth channel, eight steps apart so that rounding cannot change it
  for (let i = 3; i < colours.length; i += 4) colours[i] = (colours[i] * 8 + 4) / 255;
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const prim = doc.createPrimitive().setMaterial(material).setIndices(acc('SCALAR', read('index', Uint32Array)))
    .setAttribute('POSITION', acc('VEC3', read('position', Float32Array)))
    .setAttribute('NORMAL', acc('VEC3', read('normal', Float32Array)))
    .setAttribute('COLOR_0', acc('VEC4', colours))
    .setAttribute('TEXCOORD_0', acc('VEC2', read('uv', Float32Array)));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
}
await doc.transform(weld(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeColor: 8, quantizeTexcoord: 12 }));
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
fs.mkdirSync(path.dirname(out), { recursive: true });
await new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(out, doc);
console.log(`${out}: ${Object.keys(kit).length} parts, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
