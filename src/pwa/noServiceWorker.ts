/** Takes the place of the service worker's code on game portals, which do not allow one. */
export const registerSW = (): (() => Promise<void>) => async () => {};
