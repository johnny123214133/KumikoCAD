// Drawings for the jig plan PDF: a V-notch setup in section (strip, groove, bit, router base, gauge and fence bar) and a lap
// setup in plan (carrier, stair, strips, far stair, groove, bit line, tilt gauge and fence bar). Drawn into a pdfWriter page.
// Both work in the jig's own coordinates (X across the row, Y along the strips from the datum wall, Z up).

import { mm } from './pdfWriter.js';
import { CARRIER } from '../geometry/jigs/notchJig.js';
import { FAR_BACK } from '../geometry/jigs/lapJig.js';

const C = { jig: '#d6cfbf', jig2: '#efece4', jaw: '#c9c1ad', strip: '#e8b86a', stripEdge: '#8a5a10', scrap: '#f4ecd8', stair: '#9cc9a1', stairEdge: '#2f6b3a', gauge: '#a9d3e6', bar: '#b4bcc2', cut: '#cc0000', ink: '#333333', muted: '#666666' };
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const clipLin = (poly, a, b, g) => { const out = []; for (let i = 0; i < poly.length; i++) { const p0 = poly[i], p1 = poly[(i + 1) % poly.length], f0 = a * p0[0] + b * p0[1] - g, f1 = a * p1[0] + b * p1[1] - g; if (f0 <= 0) out.push(p0); if ((f0 < 0 && f1 > 0) || (f0 > 0 && f1 < 0)) { const t = f0 / (f0 - f1); out.push([p0[0] + t * (p1[0] - p0[0]), p0[1] + t * (p1[1] - p0[1])]); } } return out; };

/** Fit boxes of [x0,y0,x1,y1] model units into maxW × maxH points: { k (points per mm), w, h }. */
function fit(box, maxW, maxH, kMax = 3) { const bw = box[2] - box[0], bh = box[3] - box[1]; const k = Math.min(kMax, maxW / mm(bw), maxH / mm(bh)); return { k, w: mm(bw) * k, h: mm(bh) * k }; }
const bbox = (polys) => { const p = polys.flat(); return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]; };

/**
 * A V-notch setup seen along the router's travel: the carrier's two walls and floor, the strips standing in it with their
 * face flush with its top, the groove, the V-bit at full depth, the router base resting on the carrier and its fence bar
 * against the gauge block. (x, y) is the top-left in points. Returns the height used.
 */
export function drawNotchSection(page, st, c, routerOffset, x, y, maxW, maxH, len) {
  const D = c.design, H = D.H, wall = CARRIER.wall, fl = CARRIER.floor, farY = D.farWall ?? wall, Cy = D.Cy, R = routerOffset;
  const yb = st.yPos, side = st.fence === 'datum' ? -1 : 1; // the fence stands on the datum side (-1) or the far side (+1)
  const fenceFace = yb + side * R, gx = side < 0 ? -wall : Cy + farY; // the gauge block spans from its wall to the fence face
  const half = st.D * Math.tan((st.bit * Math.PI) / 360), baseT = 5;
  const gauge = side < 0 ? rect(fenceFace, 0, -wall, H) : rect(Cy + farY, 0, fenceFace, H);
  const bar = side < 0 ? rect(fenceFace - 8, 0, fenceFace, H + 12) : rect(fenceFace, 0, fenceFace + 8, H + 12);
  const base = rect(yb - R, H, yb + R, H + baseT);
  const parts = [rect(-wall, 0, Cy + farY, H), gauge, bar, base, rect(yb - 12, H + baseT, yb + 12, H + 30)];
  const box = bbox(parts); const f = fit(box, maxW, maxH, 4);
  const ox = x + (maxW - f.w) / 2, px = (q) => [ox + mm(q[0] - box[0]) * f.k, y + 4 + mm(box[3] - q[1]) * f.k];
  const poly = (p, fill, stroke = C.ink) => page.fill(fill).stroke(stroke).lineWidth(0.5).polygon(p.map(px), { fill: true, stroke: true });
  poly(gauge, C.gauge); poly(bar, C.bar);
  poly(rect(-wall, 0, 0, H), C.jig); poly(rect(Cy, 0, Cy + farY, H), C.jig); poly(rect(0, 0, Cy, fl), C.jig2);
  poly(rect(0, fl, Math.min(Cy, c.Ylen), H), C.strip, C.stripEdge);
  poly([[yb - half, H], [yb + half, H], [yb, H - st.D]], '#ffffff', C.cut);
  poly(base, C.jaw); poly(rect(yb - 12, H + baseT, yb + 12, H + 30), C.jig2);
  poly([[yb - half, H], [yb + half, H], [yb, H - st.D]], '#f3b5b5', C.cut); // the bit at full depth, over the groove
  poly(rect(yb - 1.5, H, yb + 1.5, H + baseT + 6), '#999999');
  page.stroke(C.muted).lineWidth(0.4).line(...px([yb, H + baseT + 8]), ...px([fenceFace, H + baseT + 8]));
  page.text(...px([(yb + fenceFace) / 2, H + baseT + 8]).map((v, i) => (i ? v - 8 : v)), `bit center to fence ${len(R)}`, { size: 7, color: C.muted, align: 'center' });
  const lab = (q, t, o = {}) => page.text(...px(q), t, { size: 7, color: C.muted, ...o });
  lab([-wall, H + 2], 'datum wall', {}); lab([(gauge[0][0] + gauge[2][0]) / 2, H / 2 - 1], st.gauge ? `gauge ${st.gauge}` : 'gauge', { align: 'center' }); lab([(gauge[0][0] + gauge[2][0]) / 2, H / 2 - 5], len(st.G), { align: 'center' });
  lab([(bar[0][0] + bar[2][0]) / 2, H + 15], 'fence bar', { align: 'center' });
  return f.h + 22;
}

/**
 * A lap setup in plan: the carrier, stair, strips (scrap, filler and yours), far stair, the groove(s) and bit line, and
 * the tilt gauge with its fence bar. Datum wall at the bottom, like the other plan views in this document.
 */
export function drawLapPlan(page, st, c, L, x, y, maxW, maxH, len) {
  const D = c.design, w = c.w, P = c.places, m = st.m, sq = Math.sqrt(1 + m * m), R = L.settings.routerOffset, wall = CARRIER.wall, FW = D.farWall;
  const steps = []; for (let k = 0; k < P; k++) steps.push((m >= 0 ? k : P - 1 - k) * w * Math.abs(m));
  const tot = Math.max(...steps), s0 = m < 0 ? tot : 0, rowW = P * w, Yb = tot + st.len + FAR_BACK, hh = st.B * sq / 2;
  const nReal = Math.min(st.count, c.nMax), polys = [D.drawing.outer];
  const yl = (a, X) => s0 + a + m * (X - w / 2);
  const pass = st.passes[0], base = pass.side === 'datum' ? -wall : D.Cy + FW, xa = -25, xb = rowW + 25;
  const haveGauge = !!pass.gauge && pass.gS != null;
  const Yf = (X) => (pass.side === 'datum' ? yl(pass.a, X) - R * sq : yl(pass.a, X) + R * sq);
  const gaugeP = [[xa, base], [xb, base], [xb, Yf(xb)], [xa, Yf(xa)]], dir = pass.side === 'datum' ? -1 : 1;
  // a gauge can be 100 mm thick: draw only its first 22 mm from the wall (cropped), so the carrier stays legible
  const gShown = !haveGauge ? null : pass.side === 'datum' ? clipLin(gaugeP, 0, -1, -(base - 22)) : clipLin(gaugeP, 0, 1, base + 22);
  if (gShown) polys.push(gShown);
  const box = bbox(polys), f = fit(box, maxW, maxH, 3.2);
  const ox = x + (maxW - f.w) / 2, px = (q) => [ox + mm(q[0] - box[0]) * f.k, y + 4 + mm(box[3] - q[1]) * f.k];
  const poly = (p, fill, stroke = C.ink) => page.fill(fill).stroke(stroke).lineWidth(0.4).polygon(p.map(px), { fill: true, stroke: true });
  if (gShown) poly(gShown, C.gauge);
  poly(D.drawing.outer, C.jig); poly(D.drawing.channel, C.jig2);
  for (let k = 0; k < P; k++) if (steps[k] > 0.001) poly(rect(k * w, 0, (k + 1) * w, steps[k]), C.stair, C.stairEdge);
  for (let k = 0; k < P; k++) poly(rect(k * w, Yb - (tot - steps[k] + FAR_BACK), (k + 1) * w, Yb), C.stair, C.stairEdge);
  const strips = [];
  for (let k = 0; k < P; k++) { const kind = k < c.scrap || k >= P - c.scrap ? 'scrap' : k - c.scrap < nReal ? 'real' : 'fill'; const p = rect(k * w, steps[k], (k + 1) * w, steps[k] + st.len); strips.push(p); poly(p, kind === 'real' ? C.strip : C.scrap, C.stripEdge); }
  poly(D.drawing.jaw, C.jaw);
  for (const q of st.passes) { // the groove, in the strips only
    const cc = s0 - m * w / 2 + q.a;
    for (const p of strips) { const g = clipLin(clipLin(p, -m, 1, cc + hh), m, -1, -(cc - hh)); if (g.length > 2) poly(g, '#f3b5b5', C.cut); }
  }
  page.dash(3, 2); page.stroke(C.cut).lineWidth(0.6).line(...px([xa, yl(pass.a, xa)]), ...px([xb, yl(pass.a, xb)])); page.dash(0);
  page.stroke('#2f6b3a').lineWidth(1.1).line(...px(D.drawing.screw[0]), ...px(D.drawing.screw[1]));
  page.stroke('#2f6b3a').lineWidth(1.1).line(...px([D.farScrew.x, D.Cy + FW]), ...px([D.farScrew.x, Yb]));
  const lab = (q, t, o = {}) => page.text(...px(q), t, { size: 7, color: C.muted, ...o });
  lab([-wall, -1], 'datum wall (y = 0)'); lab([rowW + 2, Math.max(tot / 2, 3)], tot > 0.01 ? `stair ${st.stair}` : 'no steps (square cut)', {});
  lab([rowW + 2, Yb - 3], `far stair ${st.stair}F`); if (haveGauge) lab([xb - 2, base + dir * 10], `${pass.gauge} (cropped) · ${len(pass.gS)} to ${len(pass.gE)} thick`, { align: 'right' });
  return f.h + 20;
}
