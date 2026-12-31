#!/usr/bin/env node
/**
 * Light copies of the player's cars, `<body>_light.glb`, for the plainest step: there a taxi is about a hundred points
 * wide, and a third of the triangles gives the same picture. Made from `<body>_hd.glb`, which stay as they are.
 *
 * Usage: TOOLS_DIR=… node scripts/build-light-cars.mjs [body …]      (after scripts/build-cars.mjs; tools as named there)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const need = createRequire(path.join(process.env.TOOLS_DIR ?? process.cwd(), 'package.json'));
const { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } = await import(need.resolve('meshoptimizer'));
const { NodeIO, VertexLayout } = await import(need.resolve('@gltf-transform/core'));
const { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } = await import(need.resolve('@gltf-transform/extensions'));
const { quantize, reorder, prune } = await import(need.resolve('@gltf-transform/functions'));
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready]);

/** Metres that the surface of a material may move. */
const ERRORS = { paint_body: 0.006, trim: 0.011, seam: 0.006, taillight: 0.014, brakelight: 0.014, painted_dull: 0.012, painted_body: 0.008, canopy: 0.014, painted_chrome: 0.01 };
const FOLDER = new URL('../public/assets/models/', import.meta.url);
const all = [...fs.readFileSync(new URL('../src/config/hdModels.ts', import.meta.url), 'utf8').matchAll(/'(\w+)'/g)].map((m) => m[1]);
const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE).registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

function lighten(doc, prim, wheel, edge) {
  const name = prim.getMaterial()?.getName() ?? '';
  // Lacquer shows every wrong slope as a stain; plastic and lamps do not
  const paint = /^paint|canopy/.test(name);
  const bend = paint ? 0.11 : 0.012;
  const [index, position, normal, uv] = [prim.getIndices(), ...['POSITION', 'NORMAL', 'TEXCOORD_0'].map((a) => prim.getAttribute(a))];
  if (name.startsWith('far_') || !index || index.getCount() < 120 || !normal) return;
  // Corners that match in place and direction become one, or every edge between two directions would hold all it has
  const ids = new Map();
  const [p, n, u, from] = [[], [], [], []];
  const place = Array.from({ length: position.getCount() }, (_, i) => {
    const [a, b, c] = [position.getElement(i, []), normal.getElement(i, []), uv ? uv.getElement(i, []) : [0, 0]];
    const key = [...a.map((v) => Math.round(v * 4096)), ...b.map((v) => Math.round(v * (paint ? 30 : 6))), ...c.map((v) => Math.round(v * 512))].join();
    if (!ids.has(key)) {
      ids.set(key, from.length);
      from.push(i);
      p.push(...a);
      n.push(...b);
      u.push(...c);
    }
    return ids.get(key);
  });
  const corners = [...index.getArray()].map((i) => place[i]);
  const attributes = new Float32Array(from.length * 5);
  for (let i = 0; i < from.length; i++) attributes.set([...n.slice(i * 3, i * 3 + 3), ...u.slice(i * 2, i * 2 + 2)], i * 5);
  const [small] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(corners), new Float32Array(p), 3, attributes, 5, [bend, bend, bend, 0.5, 0.5], null, 0, wheel ? 0.016 : edge ? edge : ERRORS[name] ?? 0.008, ['ErrorAbsolute']);
  if (small.length === 0) return;
  const used = [...new Set(small)];
  const at = new Map(used.map((i, k) => [i, k]));
  for (const semantic of prim.listSemantics()) {
    const old = prim.getAttribute(semantic);
    const Kind = old.getArray().constructor;
    const size = old.getElementSize();
    const data = new Kind(used.length * size);
    used.forEach((i, k) => data.set(old.getArray().subarray(from[i] * size, from[i] * size + size), k * size));
    prim.setAttribute(semantic, doc.createAccessor().setType(old.getType()).setArray(data).setNormalized(old.getNormalized()).setBuffer(old.getBuffer()));
  }
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new (used.length > 65535 ? Uint32Array : Uint16Array)([...small].map((i) => at.get(i)))).setBuffer(index.getBuffer()));
}

for (const body of process.argv.length > 2 ? process.argv.slice(2) : all) {
  const doc = await io.read(new URL(`${body}_hd.glb`, FOLDER).pathname);
  const count = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, q) => s + q.getIndices().getCount() / 3, 0);
  const before = count();
  for (const mesh of doc.getRoot().listMeshes()) {
    const wheel = mesh.listParents().some((o) => /^wheel_/.test(o.getName()));
    // The black strips lie in the paint: moved a finger's breadth they sink into it here and there, and look torn
    const names = mesh.listParents().map((o) => o.getName());
    const strip = names.includes('bumper_rear_trim') ? 0.003 : names.includes('bumper_front_trim') || names.includes('chassis_trim') ? 0.005 : 0;
    for (const prim of mesh.listPrimitives()) lighten(doc, prim, wheel, strip);
  }
  await doc.transform(prune({ keepLeaves: true, keepAttributes: true, keepExtras: true }), reorder({ encoder: MeshoptEncoder }), quantize({ pattern: /^NORMAL$/, quantizeNormal: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const out = new URL(`${body}_light.glb`, FOLDER).pathname;
  await io.write(out, doc);
  console.log(`${body}: ${before} to ${count()} triangles, ${Math.round(fs.statSync(out).size / 1024)} kB`);
}
