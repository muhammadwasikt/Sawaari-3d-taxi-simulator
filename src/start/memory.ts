import { isMemory } from './failure';

const PAUSES_MS = [500, 1500, 4000];

/**
 * A phone short of memory may refuse a WebAssembly program that it takes a moment later. Physics
 * and the reader of the models both ask only once and keep the refusal, so the asking itself is
 * made patient, before any of them is loaded.
 */
export function patientWasm(tell: (waits: boolean) => void): void {
  if (typeof WebAssembly === 'undefined') return;
  const ask = WebAssembly.instantiate as (...a: unknown[]) => Promise<unknown>;
  let waiting = 0;
  WebAssembly.instantiate = (async (...a: unknown[]) => {
    for (const ms of PAUSES_MS) {
      try {
        return await ask.apply(WebAssembly, a);
      } catch (err) {
        if (!isMemory(err)) throw err;
        tell(++waiting > 0);
        await new Promise((go) => setTimeout(go, ms));
        tell(--waiting > 0);
      }
    }
    return ask.apply(WebAssembly, a);
  }) as typeof WebAssembly.instantiate;
}
