import { buildChunk, dealOut, type Chunk } from './blocks.ts';
import { readKit, type Kit } from './kit.ts';

let chunks: Chunk[] = [], kit: Kit = {};

onmessage = ({ data }) => {
  if (data.pack) {
    kit = readKit(data.table, data.blob);
    chunks = dealOut(data.pack).chunks;
    postMessage({ ready: true });
    return;
  }
  const mesh = buildChunk(chunks[data.n], data.lod, kit);
  postMessage({ n: data.n, lod: data.lod, mesh }, { transfer: [mesh.pos.buffer, mesh.nor.buffer, mesh.uv.buffer, mesh.col.buffer, mesh.idx.buffer] });
};
