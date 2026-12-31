import { useEffect, useMemo, useRef, useState } from 'react';
import { position, trail, useCell } from '../core/store.ts';
import type { SectorPack } from '../world/pack.ts';
import { drawMap } from './drawMap.ts';

const SCALE = 1.5;
const cache = new WeakMap<SectorPack, HTMLCanvasElement>();
export function picture(pack: SectorPack): HTMLCanvasElement {
  let c = cache.get(pack);
  if (!c) cache.set(pack, (c = drawMap(pack, SCALE)));
  return c;
}

function arrow(g: CanvasRenderingContext2D, x: number, y: number, turn: number, r: number): void {
  g.save(); g.translate(x, y); g.rotate(turn);
  g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.72, r * 0.8); g.lineTo(0, r * 0.4); g.lineTo(-r * 0.72, r * 0.8); g.closePath();
  g.fillStyle = '#9c2b23'; g.fill(); g.lineWidth = r * 0.2; g.strokeStyle = '#fff6e2'; g.stroke(); g.restore();
}

type Trail = { way: number[] | null; marks: { x: number; z: number; now: boolean; side?: boolean }[] };
/** The way as a thread of amber. `to` turns a place of the sector into the picture's own dots; k is the width of a line there */
function thread(g: CanvasRenderingContext2D, way: number[] | null, to: (x: number, z: number) => [number, number], k: number): void {
  if (!way) return;
  g.beginPath();
  for (let i = 0; i < way.length; i += 2) g.lineTo(...to(way[i], way[i + 1]));
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = k * 1.7; g.strokeStyle = '#6d2a12'; g.stroke(); g.lineWidth = k; g.strokeStyle = '#ff9d00'; g.stroke();
}
function lozenge(g: CanvasRenderingContext2D, x: number, y: number, r: number, side = false): void {
  g.beginPath(); g.moveTo(x, y - r * 1.3); g.lineTo(x + r * 0.85, y); g.lineTo(x, y + r * 1.3); g.lineTo(x - r * 0.85, y); g.closePath();
  g.fillStyle = side ? '#35b7a0' : '#ffb01f'; g.fill(); g.lineWidth = r * 0.32; g.strokeStyle = '#4a150f'; g.stroke();
}

/** Turns with the view: up is always where one looks. */
export function MiniMap({ pack, onOpen, label }: { pack: SectorPack; onOpen: () => void; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const at = useCell(position), t: Trail = useCell(trail);
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!, n = c.width, zoom = 1.15 * (n / 200);
    const src = picture(pack), [x0, , , y1] = pack.bounds;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#4b312a'; g.fillRect(0, 0, n, n);
    g.translate(n / 2, n / 2); g.rotate(-at.heading); g.scale(zoom / SCALE, zoom / SCALE);
    g.drawImage(src, -(at.x - x0) * SCALE, -(y1 - at.z) * SCALE);
    thread(g, t.way, (x, z) => [(x - at.x) * SCALE, (at.z - z) * SCALE], (n * 0.034 * SCALE) / zoom);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const c0 = Math.cos(at.heading), s0 = Math.sin(at.heading);
    for (const m of t.marks) { // what lies beyond the rim waits at the rim
      const dx = (m.x - at.x) * zoom, dy = (at.z - m.z) * zoom, x = dx * c0 + dy * s0, y = dy * c0 - dx * s0, d = Math.hypot(x, y), most = n * 0.43, k = d > most ? most / d : 1;
      if (m.side && k < 1) continue;
      lozenge(g, n / 2 + x * k, n / 2 + y * k, n * (m.side ? 0.038 : 0.048), m.side);
    }
    arrow(g, n / 2, n / 2, 0, n * 0.06);
  }, [at, pack, t]);
  return <button className="mini" onClick={onOpen} aria-label={label}><canvas ref={ref} width={260} height={260} /></button>;
}

export function BigMap({ pack, seen }: { pack: SectorPack; seen: { x: number; z: number; name: string }[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef(new Map<number, { x: number; y: number }>());
  const at = useMemo(() => position.get(), []);
  useEffect(() => {
    const c = ref.current!;
    const draw = () => {
      const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio);
      c.width = r.width * dpr; c.height = r.height * dpr;
      const g = c.getContext('2d')!, src = picture(pack), [x0, , , y1] = pack.bounds;
      const s = Math.max(Math.min(c.width / src.width, c.height / src.height), 0.32 * dpr) * zoom;
      const px = (at.x - x0) * SCALE, py = (y1 - at.z) * SCALE;
      const fits = src.width * s <= c.width + 1 && zoom === 1;
      const ox = fits ? (c.width - src.width * s) / 2 : c.width / 2 - px * s;
      const oy = fits ? (c.height - src.height * s) / 2 : c.height / 2 - py * s;
      // The sheet of paper never leaves the frame
      const hold = (v: number, size: number, frame: number) => (size <= frame ? (frame - size) / 2 : Math.max(frame - size, Math.min(0, v)));
      g.setTransform(s, 0, 0, s, hold(ox + pan.x * dpr, src.width * s, c.width), hold(oy + pan.y * dpr, src.height * s, c.height));
      g.drawImage(src, 0, 0);
      const t = trail.get(), to = (x: number, z: number): [number, number] => [(x - x0) * SCALE, (y1 - z) * SCALE];
      thread(g, t.way, to, (3.5 * dpr) / s);
      for (const q of t.marks) lozenge(g, ...to(q.x, q.z), ((q.side ? 7 : 9) * dpr) / s, q.side);
      g.font = `600 ${(13 * dpr) / s}px 'Rubik Variable', sans-serif`; g.textAlign = 'center';
      for (const f of seen) { const [fx, fy] = to(f.x, f.z), r = (4 * dpr) / s; g.beginPath(); g.arc(fx, fy, r, 0, 7); g.fillStyle = '#8c2f27'; g.fill(); g.lineWidth = r * 0.8; g.strokeStyle = '#fff6e2'; g.strokeText(f.name, fx, fy - r * 2); g.fillText(f.name, fx, fy - r * 2); }
      const m = g.getTransform().transformPoint({ x: px, y: py });
      g.setTransform(1, 0, 0, 1, 0, 0);
      arrow(g, m.x, m.y, at.heading, 13 * dpr);
    };
    draw();
    addEventListener('resize', draw);
    return () => removeEventListener('resize', draw);
  }, [zoom, pan, pack, at, seen]);
  return (
    <canvas ref={ref} className="big"
      onWheel={(e) => setZoom((z) => Math.max(1, Math.min(6, z * (e.deltaY < 0 ? 1.15 : 0.87))))}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
      onPointerMove={(e) => {
        const d = drag.current, old = d.get(e.pointerId);
        if (!old) return;
        const next = { x: e.clientX, y: e.clientY };
        if (d.size === 1) setPan((p) => ({ x: p.x + next.x - old.x, y: p.y + next.y - old.y }));
        else {
          const other = [...d].find(([id]) => id !== e.pointerId)![1];
          const a = Math.hypot(old.x - other.x, old.y - other.y), b = Math.hypot(next.x - other.x, next.y - other.y);
          setZoom((z) => Math.max(1, Math.min(6, (z * b) / (a || 1))));
        }
        d.set(e.pointerId, next);
      }}
      onPointerUp={(e) => drag.current.delete(e.pointerId)} onPointerCancel={(e) => drag.current.delete(e.pointerId)} />
  );
}
