import { NotReached } from '../net/patient';
import { graphicsChip, NoGraphics } from './graphics';
import { isLight } from './light';

/** The graphics were taken away and did not come back. */
export class GraphicsGone extends Error {
  constructor() {
    super('The phone took the 3D graphics away');
    this.name = 'GraphicsGone';
  }
}

/** A file came, or was stored, but cannot be read. */
export class DamagedFile extends Error {
  constructor(url: string, cause: unknown) {
    super(`${url.split('/').pop()?.split('?')[0]} cannot be read: ${cause instanceof Error ? cause.message : cause}`);
    this.name = 'DamagedFile';
  }
}

/** Whether something failed for want of memory. A wrong length is not that: then a file is damaged. */
export const isMemory = (err: unknown): boolean => err instanceof Error && /out of memory|cannot allocate|allocation failed/i.test(err.message);

/** A short name for what went wrong, for the page, for a screenshot and for counting. */
export function codeOf(err: unknown): string {
  if (err instanceof NoGraphics) return 'GL-1';
  if (err instanceof GraphicsGone) return 'GL-2';
  if (err instanceof NotReached) return 'NET-1';
  if (err instanceof DamagedFile) return 'FILE-1';
  if (isMemory(err)) return /wasm|WebAssembly/i.test((err as Error).message) ? 'MEM-1' : 'MEM-2';
  if (typeof WebAssembly !== 'undefined' && (err instanceof WebAssembly.CompileError || err instanceof WebAssembly.LinkError)) return 'FILE-1';
  if (err instanceof Error && /WebGL/i.test(err.message)) return 'GL-3';
  return 'RUN-1';
}

/** What happened, without addresses. */
export function reasonOf(err: unknown): string {
  const { name, message, stack } = err instanceof Error ? err : { name: 'Error', message: String(err), stack: '' };
  const place = /([\w.-]+\.(?:js|ts|wasm))[^\s)]*?(:\d+:\d+)/.exec(stack ?? '');
  return `${name}: ${message}`.replace(/https?:\/\/\S+/g, '…').slice(0, 140) + (place ? ` (${place[1]}${place[2]})` : '');
}

type Hints = { getHighEntropyValues?: (names: string[]) => Promise<{ platform?: string; platformVersion?: string; fullVersionList?: { brand: string; version: string }[] }> };

/** Chip, memory, system and browser: nothing that names a person or one single device. */
export async function deviceFacts(): Promise<string> {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: Hints };
  const chip = /Adreno[^,)]*\)? ?\d*|Mali-[^,)]*|PowerVR[^,)]*|Apple[^,)]*GPU/i.exec(graphicsChip())?.[0].trim() ?? (graphicsChip().slice(0, 60) || 'chip unknown');
  const parts = [chip];
  if (nav.deviceMemory) parts.push(`${nav.deviceMemory} GB`);
  const old = /(Android|iPhone OS|CPU OS) ([\d_.]+)/.exec(nav.userAgent);
  const browser = /(Firefox|SamsungBrowser|Edg\w*|CriOS|Chrome|Version)\/(\d+)/.exec(nav.userAgent);
  let system = old ? `${old[1]} ${old[2]}` : '';
  try {
    const wait = new Promise<null>((done) => setTimeout(done, 300, null));
    const more = await Promise.race([nav.userAgentData?.getHighEntropyValues?.(['platformVersion']) ?? null, wait]);
    if (more?.platformVersion) system = `${more.platform ?? ''} ${more.platformVersion.split('.')[0]}`.trim();
  } catch {
    // The browser keeps it to itself
  }
  if (system) parts.push(system);
  if (browser) parts.push(`${browser[1]} ${browser[2]}`);
  parts.push(isLight() ? 'light start' : 'normal start');
  return parts.join(' · ');
}

/** One event for the counting of visits, so that the owner sees on how many devices the game starts. */
export function countStart(event: 'game_started' | 'game_start_failed', facts: string, step: string, code = ''): void {
  const { dataLayer } = window as unknown as { dataLayer?: object[] };
  dataLayer?.push({ event, start_code: code || 'ok', start_device: facts, start_step: step, start_seconds: Math.round(performance.now() / 1000) });
}
