import type * as THREE from 'three';

interface SessionManager {
  addEventListener(type: 'sessionstart' | 'sessionend', cb: () => void): void;
  initialize(): Promise<void>;
  startSession(): void;
  endSession(): Promise<void>;
  isXRSupported(): boolean | undefined;
  dispose(): Promise<void>;
}

/** Immersive VR entry. XR Blocks is only downloaded on devices that report a usable headset. */
export class XRSessionController {
  private manager: SessionManager | null = null;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private onActiveChange: (active: boolean) => void
  ) {}

  async probe(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.xr) return false;
    try {
      if (!(await navigator.xr.isSessionSupported('immersive-vr'))) return false;
      const { WebXRSessionManager } = await import('xrblocks');
      const referenceSpace = 'local-floor';
      this.renderer.xr.enabled = true;
      this.renderer.xr.setReferenceSpaceType(referenceSpace);
      const manager = new WebXRSessionManager(
        this.renderer,
        { optionalFeatures: [referenceSpace] },
        'immersive-vr'
      ) as unknown as SessionManager;
      manager.addEventListener('sessionstart', () => this.onActiveChange(true));
      manager.addEventListener('sessionend', () => this.onActiveChange(false));
      await manager.initialize();
      this.manager = manager;
      return manager.isXRSupported() === true;
    } catch (err) {
      console.warn('WebXR is unavailable:', err);
      return false;
    }
  }

  start(): void {
    this.manager?.startSession();
  }

  async end(): Promise<void> {
    await this.manager?.endSession();
  }

  dispose(): void {
    void this.manager?.dispose();
  }
}
