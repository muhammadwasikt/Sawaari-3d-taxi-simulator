/**
 * The one canvas of the game. index.html has opened it before anything else took memory; if the
 * phone refused it there, it is asked for again here, first with less and then after pauses.
 */
export interface Graphics {
  canvas: HTMLCanvasElement;
  antialias: boolean;
  power: WebGLPowerPreference;
  /** Refused at least twice: the game had better start small. */
  scarce: boolean;
}

interface Early {
  canvas: HTMLCanvasElement | null;
  antialias: boolean;
  /** Name of the graphics chip, empty when it is not known. */
  chip: string;
  /** What the browser says about a refusal. */
  said: string;
  refused: number;
}

declare global {
  interface Window {
    __sawariGl?: Early;
    /** This start is a light one, see src/start/light.ts. */
    __sawariLight?: boolean;
  }
}

/** The phone gives no graphics to the page, however often it is asked. */
export class NoGraphics extends Error {
  constructor(readonly said: string) {
    super(`No 3D graphics${said ? `: ${said}` : ''}`);
    this.name = 'NoGraphics';
  }
}

const PAUSES_MS = [0, 500, 1500, 4000, 6000];
const SOFTWARE = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i;

export const graphicsChip = (): string => (typeof window === 'undefined' ? '' : (window.__sawariGl?.chip ?? ''));
export const isSoftware = (chip: string): boolean => SOFTWARE.test(chip);

/** The same as three.js asks for, which then finds this context in the canvas. */
function open(early: Early, antialias: boolean, power: WebGLPowerPreference): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.addEventListener('webglcontextcreationerror', (e) => (early.said = (e as WebGLContextEvent).statusMessage || early.said));
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', { alpha: true, depth: true, stencil: false, antialias, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: power, failIfMajorPerformanceCaveat: false });
  } catch (err) {
    early.said = String(err);
  }
  if (!gl || gl.isContextLost()) {
    early.refused++;
    return null;
  }
  const names = gl.getExtension('WEBGL_debug_renderer_info');
  early.chip ||= String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  return canvas;
}

/** Another canvas takes its place; it must not hold memory, not even if the phone gives it its graphics back. */
export function letGo(canvas: HTMLCanvasElement): void {
  const lose = () => canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  canvas.addEventListener('webglcontextrestored', lose);
  lose();
}

export async function openGraphics(tell: (waits: boolean) => void): Promise<Graphics> {
  const early = (window.__sawariGl ??= { canvas: null, antialias: true, chip: '', said: '', refused: 0 });
  const { canvas } = early;
  early.canvas = null;
  if (canvas && !canvas.getContext('webgl2')?.isContextLost()) {
    // Without a graphics chip smooth edges cost more than they are worth
    if (!early.antialias || !isSoftware(early.chip)) return { canvas, antialias: early.antialias, power: 'high-performance', scarce: false };
  }
  if (canvas) letGo(canvas);
  try {
    for (const ms of PAUSES_MS) {
      if (ms) {
        tell(true);
        await new Promise((go) => setTimeout(go, ms));
      }
      const next = open(early, false, 'default');
      if (next) return { canvas: next, antialias: false, power: 'default', scarce: early.refused > 1 };
    }
  } finally {
    tell(false);
  }
  throw new NoGraphics(early.said);
}
