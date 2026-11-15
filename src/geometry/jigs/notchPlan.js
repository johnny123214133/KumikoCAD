// Plans the V-notches: which carrier holds which strips, at what bit, depth and fence gauge, and which abrasive
// wedge finishes the notch. Runs after planSanding and adds its steps to each piece's route (notches before the
// miters: a side notch is measured from the blank's square start and an end notch is cut into its square end;
// side notches come first, then end notches, then the miter jigs).
//
// THE METHOD. Strips stand in a carrier in a row, the face to be notched flush with the carrier's top. A V-bit in
// a plunge router, its base on the carrier and its fence bar against a gauge block, travels along the row and cuts
// a groove through all of them at once, in passes of at most `passDepth`. The bit is the largest of 60/90/120°
// not wider than the notch; where the notch is wider than the bit, a wedge of the notch's own angle, wrapped in
// plain sandpaper, is slid along the groove until the flanks are flush. The V-bit's tip size is ignored: the depth
// is where the notch's apex must be, and the wedge finishes it to that.

import { MIN_NOTCH_WEB_MM as NOTCH_WEB_MIN } from '../units.js';
import { endFacesOf } from './endFaces.js';
import { buildSets } from './sanderPlan.js';
import { designCarrier, designWedge, CARRIER, GAUGE_LEN } from './notchJig.js';

export const BITS = [60, 90, 120];
export const NOTCH_DEFAULTS = {
  routerOffset: 50, // mm from the bit's centre to the face of the router's fence bar (measure yours)
  passDepth: 2, // deepest cut of one pass
  paperThickness: 0.25, // sandpaper
  rowMax: 10, // strips in a row
  rowXMax: 100, // longest row of strips (plus jaw)
  ylenMax: 150, // longest channel
  minGauge: 1.5,
  scrapMm: 6, // scrap at each end of the row, at least this thick
};
export const DEPTH_CLASSES = [12, 20, 30, 45, 70, 120];

const round = (v, p = 2) => { const f = 10 ** p; return Math.round(v * f) / f + 0; };
const near = (v, step) => Math.round(v / step) * step;
const same = (a, b) => Math.abs(a - b) < 1e-9;

export const bitFor = (alpha) => { const ok = BITS.filter((b) => b <= alpha + 0.05); return ok.length ? Math.max(...ok) : null; };

/**
 * plan: planSanding's result. Adds plan.notch = { settings, carriers, gauges, wedges, setups } and a 'notch' step to each piece's steps.
 * carrier: { id, Ylen, t, Dc, nMax, design, risers: [{ id, hr }], setups }
 * setup:   { id, carrier, kind, h, yPos, alpha, D, bit, wedge, passes: [depth], G, fence: 'datum' | 'other', gauge, riser, ops, count, runs, filler, warnings }
 */
export function planNotches(plan, opts = {}) {
  const S = { ...NOTCH_DEFAULTS, ...opts };
  const raw = [];
  for (const pc of plan.pieces) {
    if (pc.status !== 'sanded' && pc.status !== 'notched') continue;
    const feats = pc.features.filter((f) => f.kind === 'vNotchEnd' || f.kind === 'notch');
    if (!feats.length) continue;
    const shape = endFacesOf(pc.piece);
    const bs = shape.xmin - (shape.vNotch.s ? 0 : plan.margin);
    for (const f of feats) {
      const end = f.kind === 'vNotchEnd';
      const alpha = round(end ? 2 * Math.min(f.angle, 180 - f.angle) : f.angle, 1);
      const D = round(end ? f.depth : f.reach, 3);
      const op = { pieceId: pc.id, qty: pc.qty, feature: f, kind: end ? 'end' : 'side', end: f.end, side: f.side, alpha, D, Ylen: end ? pc.piece.width : pc.blank, t: pc.piece.thickness, h: end ? pc.blank : pc.piece.width, yPos: end ? pc.piece.width / 2 : f.x - bs, order: end ? 2 + (f.end === 's' ? 0 : 1) : (f.x - bs) / 1e4, reason: null, web: end ? null : round(pc.piece.width - D, 2) };
      if (bitFor(alpha) === null) op.reason = `a ${alpha}° notch is sharper than your sharpest V-bit (${BITS[0]}°)`;
      else if (op.Ylen > S.ylenMax) op.reason = `strip ${round(op.Ylen, 1)} mm long is beyond the carrier's ${S.ylenMax} mm channel`;
      else if (op.h > DEPTH_CLASSES[DEPTH_CLASSES.length - 1]) op.reason = `strip ${round(op.h, 1)} mm tall is too tall to stand in a carrier`;
      else if (!(op.yPos > 0 && op.yPos < op.Ylen)) op.reason = 'notch position outside the strip';
      if (op.web !== null && op.web < NOTCH_WEB_MIN - 1e-6) (pc.notchWarnings ??= []).push(`a side notch leaves only ${op.web} mm of stock at its apex (less than ${NOTCH_WEB_MIN} mm)`);
      op.piece = pc;
      raw.push(op);
    }
  }
  const ok = raw.filter((o) => !o.reason);
  for (const o of raw) if (o.reason) { o.piece.notchWarnings = [...(o.piece.notchWarnings ?? []), o.reason]; }

  // ---- carriers: channel width, row thickness, depth class ----
  const cmap = new Map();
  for (const o of ok) {
    o.Dc = DEPTH_CLASSES.find((c) => c >= o.h - 1e-9);
    const k = `${round(o.Ylen, 2)}|${o.t}|${o.Dc}`;
    if (!cmap.has(k)) cmap.set(k, { key: k, Ylen: round(o.Ylen, 2), t: o.t, Dc: o.Dc, ops: [] });
    cmap.get(k).ops.push(o);
  }
  const carriers = [...cmap.values()].sort((a, b) => a.t - b.t || a.Ylen - b.Ylen || a.Dc - b.Dc);
  const wedgeMap = new Map(), gaugeVals = new Map();
  const setups = [];
  carriers.forEach((c, i) => {
    c.id = `N${i + 1}`;
    c.scrap = Math.ceil(S.scrapMm / c.t); // scrap strips at each end of the row: the bit enters and leaves in them
    c.nMax = Math.max(1, Math.min(S.rowMax, Math.floor((S.rowXMax - CARRIER.jaw - CARRIER.travel) / c.t) - 2 * c.scrap));
    c.design = designCarrier({ Ylen: c.Ylen, t: c.t, Dc: c.Dc, nMax: c.nMax, scrap: c.scrap, label: c.id });
    c.warnings = c.design.warnings;
    const smap = new Map();
    for (const o of c.ops) {
      const k = [near(o.h, 0.05), near(o.yPos, 0.1), o.alpha, near(o.D, 0.05)].map((v) => round(v, 3)).join('|');
      if (!smap.has(k)) smap.set(k, { carrier: c, kind: o.kind, h: round(near(o.h, 0.05), 2), yPos: round(near(o.yPos, 0.1), 2), alpha: o.alpha, D: round(near(o.D, 0.05), 2), ops: [] });
      smap.get(k).ops.push(o);
    }
    c.setups = [...smap.values()].sort((a, b) => b.h - a.h || a.yPos - b.yPos || a.alpha - b.alpha || a.D - b.D);
    // risers: one per distinct height short of the channel's depth
    const rmap = new Map();
    for (const s of c.setups) { const hr = round(c.Dc - s.h, 2); if (hr >= 0.3) rmap.set(hr, null); }
    c.risers = [...rmap.keys()].sort((a, b) => b - a).map((hr, j) => ({ id: `${c.id}-S${j + 1}`, hr }));
    c.setups.forEach((s, j) => {
      s.id = `${c.id}/${j + 1}`;
      s.warnings = [];
      s.bit = bitFor(s.alpha);
      const n = Math.max(1, Math.ceil(s.D / S.passDepth - 1e-9));
      s.passes = Array.from({ length: n }, (_, p) => round(s.D * (p + 1) / n, 2));
      s.riser = c.risers.find((r) => same(r.hr, round(c.Dc - s.h, 2))) ?? null;
      // the gauge: the bit sits yPos from the datum wall (strips pushed against it); the fence bar rides on the near or the far side
      const Cy = c.design.Cy, W = CARRIER.wall;
      const near_ = S.routerOffset - W - s.yPos, far_ = S.routerOffset - (Cy + W - s.yPos);
      const options = [['datum', near_], ['other', far_]].filter(([, g]) => g >= S.minGauge).sort((p, q) => p[1] - q[1]);
      if (options.length) { s.fence = options[0][0]; s.G = round(options[0][1], 1); gaugeVals.set(`${s.G}|${c.design.H}`, null); } else { s.fence = null; s.G = null; s.warnings.push(`The fence cannot put the bit ${round(s.yPos, 1)} mm in with a router offset of ${S.routerOffset} mm: it needs an offset of at least ${round(S.minGauge + W + Math.min(s.yPos, Cy - s.yPos), 1)} mm.`); }
      if (s.alpha - s.bit > 0.05) {
        const wk = `${s.alpha}|${s.D}`;
        if (!wedgeMap.has(wk)) wedgeMap.set(wk, { alpha: s.alpha, D: s.D, setups: [] });
        wedgeMap.get(wk).setups.push(s);
      }
      s.count = s.ops.reduce((a, o) => a + o.qty, 0);
      s.runs = Math.ceil(s.count / c.nMax);
      s.filler = s.runs * c.nMax - s.count;
      setups.push(s);
    });
  });
  const gauges = [...gaugeVals.keys()].map((k) => k.split('|').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([G, H], i) => ({ id: `G${i + 1}`, G, H }));
  const wedges = [...wedgeMap.values()].sort((a, b) => a.alpha - b.alpha || a.D - b.D);
  wedges.forEach((w, i) => { w.id = `W${i + 1}`; w.design = designWedge({ alpha: w.alpha, D: w.D, tp: S.paperThickness, label: w.id }); w.warnings = w.design.warnings; for (const s of w.setups) { s.wedge = w.id; s.warnings.push(...w.warnings); } });
  for (const s of setups) s.gauge = s.G === null ? null : gauges.find((g) => same(g.G, s.G) && same(g.H, s.carrier.design.H)).id;

  // ---- steps: side notches along the blank, then end notches (s, e), then the miters ----
  for (const s of setups) for (const o of s.ops) { o.setup = s; o.carrier = s.carrier.id; o.bit = s.bit; o.wedge = s.wedge ?? null; o.feature.byNotch = true; }
  const byPiece = new Map();
  for (const o of ok) { if (!byPiece.has(o.piece)) byPiece.set(o.piece, []); byPiece.get(o.piece).push(o); }
  for (const [pc, list] of byPiece) {
    list.sort((a, b) => a.order - b.order);
    const miters = (pc.steps ?? []).filter((st) => st.kind === 'miter');
    pc.steps = [...list.map((o) => ({ kind: 'notch', id: o.carrier, op: o })), ...miters];
    pc.steps.forEach((st, i) => { st.op.step = i + 1; });
  }
  for (const pc of plan.pieces) if (pc.steps) pc.steps.forEach((st) => { st.of = pc.steps.length; });
  const sets = buildSets(plan.pieces, plan.jigs);
  const warnings = [];
  for (const s of setups) for (const w of s.warnings) warnings.push(`${s.id}: ${w}`);
  for (const c of carriers) for (const w of c.warnings) warnings.push(`${c.id}: ${w}`);
  plan.sets = sets;
  plan.notch = { settings: S, carriers, gauges, wedges, setups, warnings, skipped: raw.filter((o) => o.reason) };
  return plan;
}

export { GAUGE_LEN };
