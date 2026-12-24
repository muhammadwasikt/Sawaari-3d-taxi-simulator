/**
 * Downloads for a connection that comes and goes. A file is asked for again with growing pauses,
 * at once when the connection returns, and goes on where it stopped if the server allows that.
 */
const PAUSES_MS = [400, 1200, 3000, 6000, 12000];
/** So long a download may stand still before it is started again. */
const STALL_MS = 15000;

/** All tries used up, or the file is no longer there. */
export class NotReached extends Error {
  constructor(
    readonly file: string,
    readonly status: number | null,
    cause?: unknown
  ) {
    super(`${file}: ${status ?? (cause instanceof Error ? cause.message : 'no answer')}`);
    this.name = 'NotReached';
  }
}

const troubled = new Set<object>();
let listener: (weak: boolean) => void = () => {};
/** Tells whether something that the start waits for does not come through. */
export function onWeakConnection(tell: (weak: boolean) => void): void {
  listener = tell;
  tell(troubled.size > 0);
}

function trouble(who: object, on: boolean): void {
  const before = troubled.size > 0;
  if (on) troubled.add(who);
  else troubled.delete(who);
  if (before !== troubled.size > 0) listener(!before);
}

/** Waits for the pause, or less if the connection comes back. */
export function pause(attempt: number, signal?: AbortSignal): Promise<void> {
  const base = PAUSES_MS[Math.min(attempt, PAUSES_MS.length - 1)];
  return new Promise((resolve, reject) => {
    const end = () => {
      clearTimeout(timer);
      globalThis.removeEventListener?.('online', soon);
      signal?.removeEventListener('abort', stop);
    };
    const soon = () => {
      end();
      // The connection needs a moment before it carries anything
      setTimeout(resolve, 250);
    };
    const stop = () => {
      end();
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      end();
      resolve();
    }, base * (0.8 + Math.random() * 0.4));
    globalThis.addEventListener?.('online', soon);
    signal?.addEventListener('abort', stop);
  });
}

export interface PatientOptions {
  /** Without a number it goes on until the file is there. */
  tries?: number;
  signal?: AbortSignal;
}

export async function patientBytes(url: string, { tries = Infinity, signal }: PatientOptions = {}): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string }> {
  const me = {};
  let parts: Uint8Array[] = [];
  let have = 0;
  /** Set while the part we have can be continued. */
  let tag: string | null = null;
  let type = '';
  let missing = 0;
  try {
    for (let attempt = 0; ; attempt++) {
      const stop = new AbortController();
      const abort = () => stop.abort(signal?.reason);
      signal?.addEventListener('abort', abort);
      let timer = setTimeout(() => stop.abort(new Error('stands still')), STALL_MS);
      let status: number | null = null;
      try {
        signal?.throwIfAborted();
        const answer: Response = await fetch(url, {
          signal: stop.signal,
          ...(attempt ? { cache: 'no-cache' as const } : {}),
          ...(have && tag ? { headers: { Range: `bytes=${have}-`, 'If-Range': tag } } : {}),
        });
        status = answer.status;
        if (!answer.ok) throw new Error(`answer ${status}`);
        if (status !== 206) {
          parts = [];
          have = 0;
        }
        type = answer.headers.get('content-type') ?? type;
        const headers: Headers = answer.headers;
        const etag: string | null = headers.get('etag');
        // Compressed answers cannot be joined from two halves
        tag = !headers.get('content-encoding') && etag?.startsWith('"') && (status === 206 || headers.get('accept-ranges') === 'bytes') ? etag : null;
        if (answer.body) {
          const reader = answer.body.getReader();
          for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
            parts.push(piece.value);
            have += piece.value.length;
            clearTimeout(timer);
            timer = setTimeout(() => stop.abort(new Error('stands still')), STALL_MS);
          }
        }
        const bytes = new Uint8Array(have);
        let at = 0;
        for (const part of parts) {
          bytes.set(part, at);
          at += part.length;
        }
        return { bytes, type };
      } catch (err) {
        signal?.throwIfAborted();
        if (!tag) {
          parts = [];
          have = 0;
        }
        // Gone for good, for example because a newer version of the site has replaced it
        if (status === 404 || status === 410) missing++;
        if (missing >= 3 || attempt + 1 >= tries) throw new NotReached(url.split('/').pop()!.split('?')[0], status, err);
        if (tries === Infinity) trouble(me, true);
        await pause(attempt, signal);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
    }
  } finally {
    trouble(me, false);
  }
}

export async function patientJson<T>(url: string, options?: PatientOptions): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const { bytes } = await patientBytes(url, options);
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as T;
    } catch (err) {
      // The page of a café's network in place of the file, for example
      if (attempt >= 3) throw err;
      await pause(attempt, options?.signal);
    }
  }
}

/** For the physics engine, whose loading code is not ours (vite.config.ts). */
export function offerPatientFetch(): void {
  (globalThis as { sawariFetch?: (url: string | URL) => Promise<Response> }).sawariFetch = async (url) => new Response((await patientBytes(String(url))).bytes);
}

const GO = 'sawari_drive_pressed';
const RESTARTS = 'sawari_restarts';
const session = {
  get: (key: string): string | null => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null): void => {
    try {
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch {
      // Without storage the player presses once more
    }
  },
};

/** Drive was pressed and the game is not there yet; should the page load again, it goes on. */
export function rememberDrive(on: boolean): void {
  pressed = on;
  session.set(GO, on ? String(Date.now()) : null);
}
let pressed = false;
export const driveWasPressed = (): boolean => Date.now() - Number(session.get(GO) ?? 0) < 180000 || new URLSearchParams(location.search).get('drive') === '1';

/** Loads the page again, twice in a row at most. Returns false when that has not helped. */
export function restart(light = false): boolean {
  const here = new URL(location.href);
  const n = Math.max(Number(session.get(RESTARTS) ?? 0), Number(here.searchParams.get('restarts') ?? 0));
  if (n >= 2) return false;
  session.set(RESTARTS, String(n + 1));
  if (session.get(RESTARTS) === String(n + 1)) location.reload();
  else {
    // Where nothing can be stored the address keeps count
    here.searchParams.set('restarts', String(n + 1));
    if (light) here.searchParams.set('light', '1');
    if (pressed) here.searchParams.set('drive', '1');
    location.replace(here);
  }
  return true;
}
/** For the start after a repair (index.html): what cannot be stored goes into the address. */
export function wishLight(): void {
  window.sawariNext = { light: '1', ...(pressed ? { drive: '1' } : {}) };
}

export const startedWell = (): void => {
  session.set('sawari_repairs', null);
  session.set(RESTARTS, null);
  rememberDrive(false);
};
