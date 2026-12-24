/**
 * The small script in index.html: information pages in a sheet and the back
 * gesture. It is there before the game is, so links on the loading screen work too.
 */
export interface Shell {
  isOpen(): boolean;
  /** Goes one page back or closes the sheet. False when none is open. */
  back(): boolean;
  scroll(by: number): void;
  /** The back gesture with no page open. False lets the next one leave the game. */
  onBack: (() => boolean) | null;
  /** Something opens in another tab. */
  onAway: (() => void) | null;
}

declare global {
  interface Window {
    sawariShell: Shell;
    /**
     * Throws away what is stored of the game's files, never the save, fetches them again and loads
     * the page. The second time the worker goes as well. False when that is used up or there is no connection.
     */
    sawariRepair: (full?: boolean) => Promise<boolean>;
    /** Words for the address of the next start, where nothing can be stored. */
    sawariNext?: Record<string, string>;
    /** Shows a page to read in place of the game, which cannot start. */
    sawariPlain: (code: string, reason?: string, facts?: string) => void;
  }
}
