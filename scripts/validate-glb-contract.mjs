#!/usr/bin/env node
/**
 * Read-only GLB 2.0 inspection utility for the Sawari visual asset prototype.
 *
 * Usage:
 *   node scripts/validate-glb-contract.mjs public/assets/models/sedan.glb --kind vehicle
 *   node scripts/validate-glb-contract.mjs path/to/candidate.glb --kind human --require-animation walk
 *
 * This utility never rewrites or normalizes the input file.
 */
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = { file: null, kind: null, requiredNodes: [], requiredAnimations: [], maxBytes: null };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!args.file && !token.startsWith('--')) {
      args.file = token;
      continue;
    }
    if (token === '--kind') args.kind = argv[++i];
    else if (token === '--require-node') args.requiredNodes.push(argv[++i]);
    else if (token === '--require-animation') args.requiredAnimations.push(argv[++i]);
    else if (token === '--max-bytes') args.maxBytes = Number(argv[++i]);
    else if (token === '--help') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

function readGlb(filePath) {
  const absolute = path.resolve(filePath);
  const bytes = fs.readFileSync(absolute);
  if (bytes.length < 20) throw new Error('File is too small to be a valid GLB.');
  if (bytes.toString('ascii', 0, 4) !== 'glTF') throw new Error('Invalid GLB magic; expected glTF.');
  const version = bytes.readUInt32LE(4);
  const declaredLength = bytes.readUInt32LE(8);
  if (version !== 2) throw new Error(`Unsupported GLB version ${version}; expected 2.`);
  if (declaredLength !== bytes.length) {
    throw new Error(`GLB length mismatch: header says ${declaredLength}, file has ${bytes.length} bytes.`);
  }

  let offset = 12;
  let json = null;
  let binBytes = 0;
  while (offset + 8 <= bytes.length) {
    const chunkLength = bytes.readUInt32LE(offset);
    const chunkType = bytes.readUInt32LE(offset + 4);
    offset += 8;
    if (offset + chunkLength > bytes.length) throw new Error('GLB chunk extends beyond file boundary.');
    if (chunkType === 0x4e4f534a) {
      if (json) throw new Error('GLB contains more than one JSON chunk.');
      json = JSON.parse(bytes.toString('utf8', offset, offset + chunkLength).replace(/\\u0000+$/g, '').trim());
    } else if (chunkType === 0x004e4942) {
      binBytes += chunkLength;
    }
    offset += chunkLength;
  }
  if (!json) throw new Error('GLB has no JSON chunk.');
  if (json.asset?.version !== '2.0') throw new Error('JSON asset.version is not glTF 2.0.');
  const declaredBufferBytes = (json.buffers ?? []).reduce((sum, item) => sum + (item.byteLength ?? 0), 0);
  if (declaredBufferBytes > binBytes) throw new Error('Declared buffer byteLength exceeds embedded BIN chunk.');
  return { absolute, bytes, json, binBytes };
}

function inspect(filePath) {
  const { absolute, bytes, json, binBytes } = readGlb(filePath);
  const nodes = json.nodes ?? [];
  const meshes = json.meshes ?? [];
  const nodeNames = nodes.map((node) => node.name).filter(Boolean);
  const materialNames = (json.materials ?? []).map((material) => material.name).filter(Boolean);
  const animationNames = (json.animations ?? []).map((animation) => animation.name || '(unnamed)');
  let triangleCount = 0;
  for (const mesh of meshes) {
    for (const primitive of mesh.primitives ?? []) {
      if ((primitive.mode ?? 4) !== 4) continue;
      const indexAccessor = primitive.indices == null ? null : json.accessors?.[primitive.indices];
      const positionAccessor = json.accessors?.[primitive.attributes?.POSITION];
      const vertexCount = indexAccessor?.count ?? positionAccessor?.count ?? 0;
      triangleCount += Math.floor(vertexCount / 3);
    }
  }
  return {
    file: path.relative(process.cwd(), absolute),
    bytes: bytes.length,
    embeddedBinBytes: binBytes,
    gltfVersion: json.asset.version,
    generator: json.asset.generator ?? null,
    sceneCount: json.scenes?.length ?? 0,
    nodeCount: nodes.length,
    meshCount: meshes.length,
    materialCount: materialNames.length,
    triangleCount,
    skinCount: json.skins?.length ?? 0,
    animationNames,
    nodeNames,
    materialNames,
    extensionsUsed: json.extensionsUsed ?? [],
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.file) {
    process.stdout.write(
      'Usage: node scripts/validate-glb-contract.mjs <file.glb> [--kind vehicle|human|building] [--require-node NAME] [--require-animation NAME] [--max-bytes N]\\n'
    );
    return;
  }
  const report = inspect(args.file);
  const errors = [];
  const warnings = [];
  if (args.maxBytes != null && report.bytes > args.maxBytes) {
    errors.push(`File size ${report.bytes} exceeds budget ${args.maxBytes} bytes.`);
  }
  for (const name of args.requiredNodes) {
    if (!report.nodeNames.includes(name)) errors.push(`Required node is missing: ${name}`);
  }
  for (const name of args.requiredAnimations) {
    if (!report.animationNames.includes(name)) errors.push(`Required animation is missing: ${name}`);
  }
  if (args.kind === 'vehicle' && report.meshCount === 0) errors.push('Vehicle GLB contains no meshes.');
  if (args.kind === 'human' && (report.skinCount === 0 || report.animationNames.length === 0)) {
    errors.push('Human GLB must contain a skin and at least one animation clip.');
  }
  if (args.kind === 'building' && report.meshCount === 0) errors.push('Building GLB contains no meshes.');
  if (args.kind && !['vehicle', 'human', 'building'].includes(args.kind)) {
    errors.push(`Unknown kind: ${args.kind}`);
  }
  if (report.extensionsUsed.length) {
    warnings.push(`Requires extensions: ${report.extensionsUsed.join(', ')}. Confirm runtime decoder support.`);
  }
  if (!report.materialCount) warnings.push('No named materials found; inspect material appearance before integration.');
  const result = { ...report, errors, warnings, status: errors.length ? 'FAIL' : 'PASS' };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\\n`);
  if (errors.length) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  process.stderr.write(`GLB inspection failed: ${error instanceof Error ? error.message : String(error)}\\n`);
  process.exitCode = 1;
}
