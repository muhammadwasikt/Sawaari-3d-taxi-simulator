import { PORTAL } from '../config/paths';

/**
 * After a release the files of the one before are gone from the server. A window that was open
 * then cannot load a part of its code that it needs only now, such as the view from the
 * driver's seat. It goes on without that part and is loaded again, quietly, as soon as nothing
 * can be lost: in the menu, never during a ride.
 */
const KEY = 'sawari_stale_reload_v1';

export function watchForStaleCode(calm: () => boolean, save: () => Promise<unknown>): void {
  if (PORTAL) return;
  let stale = false;
  const own = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
  const check = async (): Promise<void> => {
    if (stale || !own) return;
    // Without a connection the file may only be out of reach
    const page = await fetch('/play', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''), () => '');
    stale = page.includes('type="module"') && !page.includes(new URL(own).pathname);
  };
  addEventListener('vite:preloadError', () => void check());
  setInterval(() => {
    if (!stale || !calm()) return;
    try {
      // Once is enough; a server that keeps handing out two versions must not make it go on for ever
      if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 600000) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      return;
    }
    stale = false;
    void save().catch(() => {}).then(() => location.reload());
  }, 1500);
}
