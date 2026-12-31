import type { SectorPack } from '../world/pack.ts';

/** The sector from above, drawn once; the maps only copy from it. */
export function drawMap(pack: SectorPack, scale: number): HTMLCanvasElement {
  const [x0, y0, x1, y1] = pack.bounds;
  const c = document.createElement('canvas');
  c.width = (x1 - x0) * scale; c.height = (y1 - y0) * scale;
  const g = c.getContext('2d')!;
  g.setTransform(scale, 0, 0, -scale, -x0 * scale, y1 * scale);
  g.fillStyle = '#d8c8a8'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  const shape = (p: number[]) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); };
  g.lineCap = g.lineJoin = 'round';
  for (const rank of [0, 1]) {
    for (const r of pack.roads) {
      if (Number(r.k !== 'residential' && r.k !== 'service') !== rank) continue;
      g.beginPath();
      for (let i = 0; i < r.p.length; i += 2) g.lineTo(r.p[i], r.p[i + 1]);
      g.lineWidth = r.w + 1.5; g.strokeStyle = rank ? '#fff6e2' : '#f1e5cb'; g.stroke();
    }
  }
  for (const s of pack.strips) { shape(s.p); g.fillStyle = s.sunk ? '#7f9a58' : '#b9b08e'; g.fill(); }
  g.fillStyle = '#a58468';
  for (const [x, y, w, d, f] of pack.plots) {
    g.save(); g.translate(x, y); g.rotate(f + Math.PI / 2); g.fillRect(-w / 2 + 0.2, -d / 2 + 0.2, w - 0.4, d - 0.4); g.restore();
  }
  // What cannot be entered yet lies in shade
  g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0);
  for (let i = 0; i < pack.play.length; i += 2) if (i) g.lineTo(pack.play[i], pack.play[i + 1]); else g.moveTo(pack.play[0], pack.play[1]);
  g.closePath(); g.fillStyle = 'rgba(52, 30, 26, .55)'; g.fill('evenodd');
  shape(pack.play); g.lineWidth = 3; g.strokeStyle = '#8c2f27'; g.stroke();
  return c;
}
