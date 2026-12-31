import { Cell } from './store.ts';

export interface Save {
  version: 1; money: number;
  /** places one has seen */ found: string[];
  /** job: how often done, best time in seconds */ jobs: Record<string, { n: number; best: number }>;
  at: { x: number; z: number; yaw: number } | null; /** a job under way */ job: { id: string; used: number; v: number[] } | null; hour: number; saved: number;
}
export const fresh = (): Save => ({ version: 1, money: 0, found: [], jobs: {}, at: null, job: null, hour: 9, saved: 0 });

/** The state of the player. `kept` tells whether there is something to go on with. */
export const game = new Cell<Save>(fresh());
export const kept = new Cell(false);

/** Anything may stand in a file somebody brings along: only what makes sense is taken */
export function read(raw: unknown): Save | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>, num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
  if (r.version !== 1) return null;
  const money = num(r.money, 0, 1e9), hour = num(r.hour, 0, 24);
  if (money === null || hour === null || typeof r.jobs !== 'object' || r.jobs === null) return null;
  const jobs: Save['jobs'] = {};
  for (const [k, v] of Object.entries(r.jobs as object).slice(0, 500)) {
    const n = num((v as { n?: unknown })?.n, 1, 1e6), best = num((v as { best?: unknown })?.best, 0, 1e6);
    if (!/^[a-z0-9-]{1,40}$/.test(k) || n === null || best === null) return null;
    jobs[k] = { n: Math.floor(n), best };
  }
  const a = r.at as Record<string, unknown> | null, x = num(a?.x, -5000, 5000), z = num(a?.z, -5000, 5000), yaw = num(a?.yaw, -1e4, 1e4);
  const j = r.job as { id?: unknown; used?: unknown; v?: unknown } | null, used = num(j?.used, 0, 1e6);
  const job = j && typeof j.id === 'string' && /^[a-z0-9-]{1,40}$/.test(j.id) && used !== null && Array.isArray(j.v) && j.v.length < 9 && j.v.every((q) => num(q, 0, 1e6) !== null) ? { id: j.id, used, v: j.v as number[] } : null;
  const found = Array.isArray(r.found) ? [...new Set(r.found.filter((q): q is string => typeof q === 'string' && /^[a-z0-9-]{1,40}$/.test(q)))].slice(0, 500) : [];
  return { version: 1, money: Math.floor(money), found, jobs, job, at: x === null || z === null || yaw === null ? null : { x, z, yaw }, hour, saved: num(r.saved, 0, 1e15) ?? 0 };
}

let store: Promise<IDBDatabase> | null = null;
const open = () => (store ??= new Promise((ok, bad) => {
  const q = indexedDB.open('surjani-save', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('save');
  q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error);
}));
async function ask<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((ok, bad) => { const t = db.transaction('save', mode), q = f(t.objectStore('save')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => bad(t.error); });
}

/** Two places are written in turn, so that a crash while writing leaves the other one whole */
let turn = 0;
export async function load(): Promise<void> {
  try {
    const all = (await Promise.all(['a', 'b'].map((k) => ask('readonly', (s) => s.get(k))))).map(read);
    const best = (all[1]?.saved ?? -1) > (all[0]?.saved ?? -1) ? 1 : 0;
    if (all[best]) { game.set(all[best]!); kept.set(true); turn = 1 - best; }
  } catch { /* no storage here: one plays without saving */ }
}

export async function write(): Promise<boolean> {
  const s = { ...game.get(), saved: Date.now() };
  game.set(s);
  try { await ask('readwrite', (q) => q.put(s, turn ? 'b' : 'a')); turn = 1 - turn; kept.set(true); return true; } catch { return false; }
}

export function toFile(): void {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(game.get())], { type: 'application/json' }));
  a.href = url; a.download = `surjani-town-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
/** Asks for a file; true when it was taken */
export function fromFile(): Promise<boolean> {
  return new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = '.json,application/json';
    i.oncancel = () => ok(false);
    i.onchange = async () => {
      const f = i.files?.[0];
      if (!f || f.size > 200_000) return ok(false);
      let s: Save | null = null;
      try { s = read(JSON.parse(await f.text())); } catch { /* not a save */ }
      if (s) { game.set(s); await write(); }
      ok(!!s);
    };
    i.click();
  });
}

/** What counts for the three stars of a sector */
export interface Tally { story: number; side: number; finds: number; stars: [boolean, boolean, boolean] }
export function tally(s: Save, jobs: readonly { id: string; side?: true }[], need: [story: number, side: number, finds: number]): Tally {
  const story = jobs.filter((j) => !j.side && s.jobs[j.id]).length, side = jobs.reduce((a, j) => a + (j.side ? s.jobs[j.id]?.n ?? 0 : 0), 0), finds = s.found.length;
  return { story, side, finds, stars: [story >= need[0], side >= need[1], finds >= need[2]] };
}
