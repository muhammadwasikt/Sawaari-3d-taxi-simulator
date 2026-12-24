/**
 * The light start: least memory, simplest picture. It follows a start that failed or during which
 * the phone closed the page, and stays for this device until it has gone well twice. The quality
 * rises from there by itself. index.html reads the same marks before the game is there.
 */
const LIGHT = 'sawari_light_v1';
const RUNNING = 'sawari_running_v1';

interface Marks {
  /** Light starts still to come. */
  left: number;
  fails: number;
}

const read = (): Marks => {
  try {
    const { left = 0, fails = 0 } = JSON.parse(localStorage.getItem(LIGHT) ?? '{}') as Partial<Marks>;
    return { left: Number(left) || 0, fails: Number(fails) || 0 };
  } catch {
    return { left: 0, fails: 0 };
  }
};
const write = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Without storage the address carries the wish, see `restart`
  }
};

export const isLight = (): boolean => typeof window !== 'undefined' && window.__sawariLight === true;
export const hasFailed = (): boolean => read().fails > 0;

/** This start has failed: the next ones are light. A second failure keeps the device light for long. */
export function lightNext(): void {
  const { fails } = read();
  write(LIGHT, JSON.stringify({ left: fails > 0 ? 20 : 2, fails: fails + 1 }));
}

function wentWell(): void {
  const { left, fails } = read();
  if (left > 0) write(LIGHT, JSON.stringify({ left: left - 1, fails }));
}

/**
 * Leaves a mark while the game starts and for the first half minute. A phone short of memory closes
 * the page without a word; then the mark is still there the next time. Leaving the page takes it away.
 */
export function watchStart(firstPicture: Promise<unknown>): void {
  let over = false;
  const mark = () => write(RUNNING, over || document.hidden ? null : String(Date.now()));
  mark();
  document.addEventListener('visibilitychange', mark);
  window.addEventListener('pagehide', () => write(RUNNING, null));
  window.addEventListener('pageshow', (e) => e.persisted && mark());
  void firstPicture.then(() => {
    window.setTimeout(() => {
      over = true;
      mark();
      wentWell();
    }, 30000);
  });
}
