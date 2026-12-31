/**
 * Films in parts. Cloudflare's static files answer a Range request with the whole file, and Safari plays no film that way.
 * Only the addresses in `run_worker_first` of wrangler.jsonc come here; all else stays plain files.
 */
import { alreadyHas, askedSpan, sameFile, type Span } from './range';
import { SIZE_HEADER } from './cloudflare';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** Of the Workers runtime: a stream of known length, which is what gives the answer its Content-Length. */
declare const FixedLengthStream: new (length: number) => TransformStream<Uint8Array, Uint8Array>;

/** Of the Workers runtime as well: waits until so many bytes are there. Few large pieces cost a tenth of many small ones. */
interface PieceReader extends ReadableStreamBYOBReader {
  readAtLeast(bytes: number, into: Uint8Array): Promise<ReadableStreamReadResult<Uint8Array>>;
}
const PIECE = 512 * 1024;

/** The bytes of `span`, never more than a piece at a time in memory. Up to the end of the file the runtime copies without this code. */
async function copy(body: ReadableStream<Uint8Array>, out: WritableStream<Uint8Array>, { start, end }: Span, size: number): Promise<void> {
  const reader = body.getReader({ mode: 'byob' }) as PieceReader;
  let buffer = new ArrayBuffer(Math.min(PIECE, Math.max(start, end - start + 1)));
  const next = async (left: number): Promise<Uint8Array> => {
    const bytes = Math.min(left, buffer.byteLength);
    const { value } = await reader.readAtLeast(bytes, new Uint8Array(buffer, 0, bytes));
    if (!value?.length) throw new Error('The file is shorter than it should be');
    buffer = value.buffer as ArrayBuffer;
    return value;
  };
  for (let left = start; left > 0; ) left -= (await next(left)).length;
  if (end === size - 1) {
    reader.releaseLock();
    return body.pipeTo(out);
  }
  const writer = out.getWriter();
  for (let left = end - start + 1; left > 0; ) {
    const piece = await next(left);
    left -= piece.length;
    await writer.write(piece);
  }
  await Promise.all([writer.close(), reader.cancel()]);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // The part and the tags are seen to here; asked with a Range, the static files leave their Cache-Control out
    const plain = new Request(request);
    for (const name of ['Range', 'If-Range', 'If-None-Match']) plain.headers.delete(name);
    const file = await env.ASSETS.fetch(plain);
    // Not found, or a method files do not know
    if (file.status !== 200) return file;

    const headers = new Headers(file.headers);
    const size = Number(headers.get(SIZE_HEADER) ?? headers.get('Content-Length') ?? NaN);
    headers.delete(SIZE_HEADER);
    if (!Number.isSafeInteger(size)) return new Response(file.body, { headers });
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Length', String(size));

    const etag = headers.get('ETag');
    if (alreadyHas(request.headers.get('If-None-Match'), etag)) {
      await file.body?.cancel();
      headers.delete('Content-Length');
      return new Response(null, { status: 304, headers });
    }
    if (request.method === 'HEAD' || !file.body) return new Response(null, { headers });

    const asked = sameFile(request.headers.get('If-Range'), etag) ? askedSpan(request.headers.get('Range'), size) : 'whole';
    if (asked === 'none') {
      await file.body.cancel();
      headers.delete('Content-Length');
      headers.set('Content-Range', `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    const span = asked === 'whole' ? { start: 0, end: size - 1 } : asked;
    const length = span.end - span.start + 1;
    headers.set('Content-Length', String(length));
    if (asked !== 'whole') headers.set('Content-Range', `bytes ${span.start}-${span.end}/${size}`);
    const { readable, writable } = new FixedLengthStream(length);
    // A viewer who leaves breaks the copy off: no fault
    copy(file.body, writable, span, size).catch(() => {});
    return new Response(readable, { status: asked === 'whole' ? 200 : 206, headers });
  },
};
