// Plans the lap joints (tri-lap, half-lap: grooves cut across a strip's width) for the pattern pieces. Runs after planNotches.
//
// THE METHOD. Strips lie flat in a carrier (the notch carrier's family: jaw screw, scrap strips at both ends of the row) in a
// row, their cut face up and flush with the carrier's top. A straight bit in a plunge router, its fence bar against a gauge,
// travels along the row and cuts the groove through all of them at once, in passes of at most a few tenths of a millimetre
// deep. A groove that crosses the strip at an angle is cut by tilting the router's line of travel to the groove and
// staggering the strips along it (the stair), so every strip is the same distance from the groove.
//
// WHAT IT TAKES. A groove whose walls are parallel (one or two walls, not counting the strip's own end faces), running right
// across the strip. The bit is the widest of 0.5 mm steps not wider than the groove's width across its walls; what is left of
// the groove's width is a second pass further over. Grooves with two walls at different angles (mikado crosses, 30°/60°
// corners), and grooves that don't run right across the strip, are left for hand work and listed.
//
// ORDER. mid-strip laps → mid-strip V-notches → end V-notches → miters → end laps. A mid lap is measured from the blank's square
// end, an end lap from the extreme point of the finished end (that point rests on the stair).

import { endFacesOf } from './endFaces.js';
import { buildSets } from './sanderPlan.js';
import { designCarrier, CARRIER } from './notchJig.js';
import { FAR_BACK } from './lapJig.js';

export const LAP_DEFAULTS = {
  routerOffset: 80, // bit centre to the fence bar's face: bigger than the notches' because the channel is as long as a strip. MEASURE yours
  rowMax: 12,
  ylenMax: 174, // (the far stair's back adds FAR_BACK to the channel)
  minGauge: 1.5,
  scrapMm: 6,
  overshoot: 0.3, // past an open end
  gaugeRunIn: 25, // the gauge extends this far beyond the row at each end
  minBit: 1,
};
export const LENGTH_CLASSES = [30, 50, 70, 100, 150];
const SCREW_LENGTHS = [6, 8, 10, 12, 14, 16, 18, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80];

const round = (v, p = 2) => { const f = 10 ** p; return Math.round(v * f) / f + 0; };
const near = (v, s) => Math.round(v / s) * s;
const depthPerPass = (B) => (B < 2 ? 0.5 : B < 4 ? 1 : 1.5);


// A lap feature can hold several grooves, and one groove can be stored as several polygons that meet along a seam (the
// seam is not a wall). Regions that share an edge are one groove; its walls are the edges that belong to one region only.
const same2 = (p, q) => Math.abs(p[0] - q[0]) < 0.03 && Math.abs(p[1] - q[1]) < 0.03;
function groovesOf(f) {
  const R = f.regions ?? [];
  if (!R.length) return [];
  const edges = R.map((r) => r.map((p, i) => [p, r[(i + 1) % r.length]]));
  const shares = (a, b) => edges[a].some(([p, q]) => edges[b].some(([u, v]) => (same2(p, u) && same2(q, v)) || (same2(p, v) && same2(q, u))));
  const parent = R.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let a = 0; a < R.length; a++) for (let b = a + 1; b < R.length; b++) if (shares(a, b)) parent[find(a)] = find(b);
  const clusters = new Map();
  R.forEach((_, i) => { const r = find(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r).push(i); });
  return [...clusters.values()].map((idx) => {
    const regions = idx.map((i) => R[i]);
    const boundary = [];
    idx.forEach((a) => edges[a].forEach(([p, q]) => { const dup = idx.some((b) => b !== a && edges[b].some(([u, v]) => (same2(p, v) && same2(q, u)) || (same2(p, u) && same2(q, v)))); if (!dup) boundary.push([p, q]); }));
    const walls = [];
    for (const [p, q] of boundary) {
      const dy = q[1] - p[1];
      if (Math.abs(dy) < 1e-3) continue;
      const c = (q[0] - p[0]) / dy;
      if (Math.abs(c) > 5.6) continue; // within 10 degrees of the strip's own direction: an edge along the strip, not a groove wall
      const x = p[0] - p[1] * c;
      if (!walls.some((w) => Math.abs(w.x - x) < 0.05 && Math.abs(w.c - c) < 0.01)) walls.push({ x, c, phi: (Math.atan2(1, Math.abs(c)) * 180) / Math.PI });
    }
    return { ...f, regions, walls, parent: f };
  });
}

const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };

/**
 * The grooves of a lap feature in the piece's frame: { grooves: [{ c, k, nu: [lo, hi], openLo, openHi }] } or { reason }.
 * A groove is a straight band between parallel walls (or a wall and the strip's own end), cut off by the strip's outline. A lap
 * can be one groove or two crossing (walls leaning both ways); the bands, trimmed to the outline, must fill the lap's regions exactly.
 */
function grooveOf(f, shape, outline) {
  const ends = [...shape.ends.s, ...shape.ends.e];
  const walls = f.walls.filter((w) => !ends.some((e) => Math.abs((e.x ?? 0) - w.x) < 0.1 && Math.abs((e.c ?? 0) - (w.c ?? 0)) < 0.04));
  if (!walls.length) return { reason: 'no groove wall found' };
  const groups = [];
  for (const w of walls) { const g = groups.find((q) => Math.abs(q.c - w.c) < 0.04); if (g) { g.walls.push(w); g.c = g.walls.reduce((a, v) => a + v.c, 0) / g.walls.length; } else groups.push({ c: w.c, walls: [w] }); }
  const label = f.walls.map((w) => Math.round(w.phi)).join('/');
  if (groups.length > 2) return { reason: `walls at ${groups.length} different angles (${label}°)` };
  const grooves = [];
  for (const gr of groups) {
    const k = Math.sqrt(1 + gr.c * gr.c), nu = (x, y) => (x - gr.c * y) / k;
    const wnu = gr.walls.map((w) => nu(w.x, 0)).sort((a, b) => a - b);
    // merge walls closer than a hair (the same wall seen twice)
    const ws = wnu.filter((v, i) => i === 0 || v - wnu[i - 1] > 0.1);
    if (ws.length > 2) return { reason: `${ws.length} parallel walls (${label}°)` };
    const vs = f.regions.flat().map((p) => nu(p[0], p[1]));
    let lo, hi, openLo = false, openHi = false;
    if (ws.length === 2) { lo = ws[0]; hi = ws[1]; }
    else { // one wall: the groove runs from it to the strip's end, on the side the lap lies
      const mean = vs.reduce((a, v) => a + v, 0) / vs.length;
      if (mean > ws[0]) { lo = ws[0]; hi = Math.max(...vs); openHi = true; } else { hi = ws[0]; lo = Math.min(...vs); openLo = true; }
    }
    grooves.push({ c: gr.c, k, nu: [lo, hi], openLo, openHi, nuOf: nu });
  }
  // do the bands, trimmed to the outline, fill the regions exactly?
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let bad = 0, area = 0;
  for (let x = x0 + 0.05; x < x1; x += 0.1) for (let y = y0 + 0.05; y < y1; y += 0.1) {
    if (!inPoly([x, y], outline)) continue;
    area++;
    const inReg = f.regions.some((r) => inPoly([x, y], r));
    const inBand = grooves.some((g) => { const v = g.nuOf(x, y); return v >= g.nu[0] - 1e-9 && v <= g.nu[1] + 1e-9; });
    if (inReg !== inBand) bad++;
  }
  if (bad * 0.01 > Math.max(0.15, 0.02 * area * 0.01)) return { reason: `a pocket, not a groove across the strip (${label}°)` };
  return { grooves };
}

/**
 * plan: planSanding's result after planNotches. Adds plan.lap = { settings, carriers, setups, gauges, staircases, warnings, skipped }
 * and 'lap' steps to each piece's route.
 */
export function planLaps(plan, opts = {}) {
  const S = { ...LAP_DEFAULTS, ...opts };
  const raw = [], skipped = [];
  for (const pc of plan.pieces) {
    if (pc.status !== 'sanded' && pc.status !== 'notched') continue;
    const shape = endFacesOf(pc.piece);
    if (!shape.ok) continue;
    const laps = pc.features.filter((f) => f.kind === 'lap').flatMap((f) => groovesOf(f));
    if (!laps.length) continue;
    const xs = shape.xmin - (shape.vNotch.s ? 0 : plan.margin), xe = shape.xmax + (shape.vNotch.e ? 0 : plan.margin);
    for (const f of laps) {
      const res = grooveOf(f, shape, pc.piece.outline);
      if (res.reason) { skipped.push({ pieceId: pc.id, qty: pc.qty, feature: f, piece: pc, face: f.face, depth: f.depth, w: pc.piece.width, t: pc.piece.thickness, reason: res.reason }); pc.lapWarnings = [...(pc.lapWarnings ?? []), `${res.reason}: by hand`]; continue; }
      for (const g of res.grooves) {
      const top = f.face === 'top';
      const cx = f.regions.flat().reduce((a, p) => a + p[0], 0) / f.regions.flat().length;
      const open = g.openLo || g.openHi, atS = open && cx < (shape.xmin + shape.xmax) / 2, atE = open && !atS;
      const where = open ? 'end' : 'mid';
      const op = { pieceId: pc.id, qty: pc.qty, feature: f, piece: pc, where, face: f.face, depth: f.depth, w: pc.piece.width, t: pc.piece.thickness, blank: pc.blank, reason: null };
      const b = g.nu[1] - g.nu[0];
      if (b < S.minBit - 0.05 && !(g.openLo || g.openHi)) { op.reason = `a ${round(b, 2)} mm groove is narrower than the smallest bit (${S.minBit} mm)`; skipped.push(op); pc.lapWarnings = [...(pc.lapWarnings ?? []), `${op.reason}: by hand`]; continue; }
      // datum end: the nearer end (for a mid lap, the blank's square end; for an end lap, the finished end's extreme point)
      let datum;
      if (where === 'end') datum = atS ? 's' : 'e';
      else { const xcg = ((g.nu[0] + g.nu[1]) / 2) * g.k; datum = xcg - xs <= xe - xcg ? 's' : 'e'; }
      const sx = datum === 's' ? 1 : -1, sy = top ? sx : -sx;
      const xdat = where === 'end' ? (datum === 's' ? shape.xmin : shape.xmax) : (datum === 's' ? xs : xe);
      const mRaw = sx * sy * g.c; // dY/dX of the groove in the carrier, snapped to the nearest quarter degree (the geometry carries rounding noise)
      const angSnap = Math.round(((Math.atan2(1, Math.abs(mRaw)) * 180) / Math.PI) * 4) / 4;
      const m = angSnap >= 90 ? 0 : round(Math.sign(mRaw) / Math.tan((angSnap * Math.PI) / 180), 4);
      // bit and passes (offsets across the groove, in the groove's own perpendicular)
      const ovLo = g.openLo ? S.overshoot : 0, ovHi = g.openHi ? S.overshoot : 0;
      const loA = g.nu[0] - ovLo, hiA = g.nu[1] + ovHi, cover = g.nu[1] - g.nu[0];
      const B = Math.max(S.minBit, Math.floor((hiA - loA) * 2 + 0.1) / 2);
      const nOff = Math.max(1, Math.ceil((cover - 0.05) / B - 1e-6)); // (a few hundredths of a mm of rounding noise is not a second pass)
      let centres;
      if (nOff === 1 && hiA - loA < B - 1e-9) centres = [g.openHi ? g.nu[0] + B / 2 : g.nu[1] - B / 2]; // a sliver clipped by the strip's end: the bit overhangs the open side, in air
      else if (nOff === 1) { const mid = (g.nu[0] + g.nu[1]) / 2; centres = [Math.min(Math.max(mid, loA + B / 2), hiA - B / 2)]; }
      else centres = Array.from({ length: nOff }, (_, i) => loA + B / 2 + (hiA - loA - B) * i / (nOff - 1));
      // distance from the datum to each pass's line, along the strip's axis, where the line crosses the strip's centreline
      const aOf = (nu) => sx * (nu * g.k - xdat);
      const a = centres.map((nu) => round(aOf(nu), 3));
      Object.assign(op, { sx, sy, xdat, k: g.k, m, B, b: round(b, 3), a, nOff, datum, depthPass: depthPerPass(B), dPasses: null, g });
      const n = Math.max(1, Math.ceil(op.depth / op.depthPass - 1e-9));
      op.dPasses = Array.from({ length: n }, (_, p) => round(op.depth * (p + 1) / n, 2));
      op.len = datum === 's' ? xe - xdat : xdat - xs; // the strip's length at that moment, from the datum
      if (where === 'end') op.len = shape.xmax - shape.xmin + (where === 'end' ? plan.margin * 0 : 0);
      if (a.some((v) => v < -S.overshoot - 1e-6)) { op.reason = 'groove lies beyond the datum end'; skipped.push(op); pc.lapWarnings = [...(pc.lapWarnings ?? []), 'groove lies beyond the datum end: by hand']; continue; }
      raw.push(op);
      }
    }
  }
  const ok = raw;

  // ---- carriers: strip width (pitch), channel depth, length class ----
  const cmap = new Map();
  for (const o of ok) {
    o.Dc = round(o.t + 0.1, 2);
    const Lneed = (o.where === 'end' ? o.piece.piece.length : o.piece.blank) + 1;
    o.Lcls = LENGTH_CLASSES.find((c) => c >= Lneed) ?? Math.ceil(Lneed / 10) * 10;
    const k = `${o.w}|${o.Dc}|${o.Lcls}`;
    if (!cmap.has(k)) cmap.set(k, { w: o.w, t: o.t, Dc: o.Dc, Lcls: o.Lcls, ops: [] });
    cmap.get(k).ops.push(o);
  }
  const carriers = [...cmap.values()].sort((p, q) => p.w - q.w || p.Dc - q.Dc || p.Lcls - q.Lcls);
  const gaugeMap = new Map(), setups = [];
  carriers.forEach((c, i) => {
    c.id = `L${i + 1}`;
    c.scrap = Math.ceil(S.scrapMm / c.w);
    const mMax = Math.max(...c.ops.map((o) => Math.abs(o.m)));
    // the most strips the channel can take: row and stair must fit the channel's length limit
    let nMax = S.rowMax;
    while (nMax > 1 && c.Lcls + (nMax - 1 + 2 * c.scrap) * c.w * mMax + 2 + FAR_BACK > S.ylenMax) nMax--;
    c.nMax = nMax;
    c.places = nMax + 2 * c.scrap;
    c.stairTotal = round((c.places - 1) * c.w * mMax, 2);
    c.Ylen = round(c.Lcls + c.stairTotal + 2 + FAR_BACK, 2);
    c.design = designCarrier({ Ylen: c.Ylen, t: c.w, Dc: c.Dc, nMax: c.nMax, scrap: c.scrap, label: c.id, farScrew: true });
    c.warnings = [...c.design.warnings];
    if (c.Ylen > S.ylenMax) c.warnings.push(`The channel (${c.Ylen} mm) is longer than ${S.ylenMax} mm: check it fits your printer.`);
    const smap = new Map();
    for (const o of c.ops) {
      const key = [o.m, o.a.map((v) => round(near(v, 0.05), 2)).join(','), o.B, round(near(o.depth, 0.05), 2), round(near(o.len, 0.1), 1)].join('|'); // strips of one length per setup: the far stair bears on all their far ends
      if (!smap.has(key)) smap.set(key, { carrier: c, len: round(near(o.len, 0.1), 1), m: o.m, a: o.a.map((v) => round(near(v, 0.05), 2)), B: o.B, b: o.b, depth: round(near(o.depth, 0.05), 2), dPasses: o.dPasses, ops: [] });
      smap.get(key).ops.push(o);
    }
    c.setups = [...smap.values()].sort((p, q) => p.m - q.m || p.a[0] - q.a[0]);
    c.setups.forEach((s, j) => {
      s.id = `${c.id}/${j + 1}`; s.warnings = [];
      s.angle = round((Math.atan2(1, Math.abs(s.m)) * 180) / Math.PI, 1); // the groove's angle to the strip
      s.drop = round(c.Dc - c.ops[0].t, 2);
      s.count = s.ops.reduce((n, o) => n + o.qty, 0);
      s.runs = Math.ceil(s.count / c.nMax);
      s.filler = s.runs * c.nMax - s.count;
      // the far stair rests against the strips' far ends; the screw pushes it, and has to reach: the channel's far face is Cy, the block's back stands total + len + FAR_BACK out from the datum wall
      const D = c.design, tot = (c.places - 1) * c.w * Math.abs(s.m), reach = round(D.Cy - (tot + s.len + FAR_BACK), 2), seat = D.farScrew.seat;
      s.farScrew = { reach, length: SCREW_LENGTHS.find((L) => L >= seat + reach + 0.5) ?? Math.ceil((seat + reach + 0.5) / 10) * 10, x: D.farScrew.x };
      s.hs0 = round(c.Dc - Math.max(...s.ops.map((o) => o.depth)) - 0.4, 2); // the stair stops 0.4 mm under the deepest groove
      // gauges: one per pass across the groove
      s.passes = s.a.map((aa) => {
        const R = S.routerOffset, sq = Math.sqrt(1 + s.m * s.m);
        const s0 = s.m < 0 ? c.stairTotal : 0; // the first place's step, plus ...
        const Xa = -S.gaugeRunIn, Xb = c.design.Cx + S.gaugeRunIn;
        const Yb = (X) => s0 + aa + s.m * (X - c.w / 2);
        const Cy = c.design.Cy, W = CARRIER.wall, Wf = c.design.farWall;
        const gNear = (X) => R * sq - W - Yb(X);
        const gFar = (X) => R * sq - (Cy + Wf - Yb(X));
        const opts_ = [['datum', gNear], ['other', gFar]].map(([side, fn]) => { const g0 = fn(Xa), g1 = fn(Xb); return { side, gS: round(g0, 1), gE: round(g1, 1), max: Math.max(g0, g1), min: Math.min(g0, g1) }; }).filter((q) => q.min >= S.minGauge).sort((p, q) => p.max - q.max);
        if (!opts_.length) {
          const Ys = [Yb(Xa), Yb(Xb)], Ymax = Math.max(...Ys), Ymin = Math.min(...Ys);
          const need = Math.min((S.minGauge + W + Ymax) / sq, (S.minGauge + Cy + Wf - Ymin) / sq);
          s.warnings.push(`The fence cannot put the bit where the groove goes with a router offset of ${S.routerOffset} mm: it needs an offset of at least ${round(need, 0) + 1} mm (or a shorter channel).`);
          return { a: aa, G: null };
        }
        const q = opts_[0];
        const rx = q.side === 'other' ? round(c.design.farScrew.x - Xa, 1) : null; // the far screw's head is on this gauge's wall: the gauge needs a pocket for it
        const gk = `${q.gS}|${q.gE}|${c.design.H}|${round(Xb - Xa, 1)}|${rx ?? ''}`;
        gaugeMap.set(gk, { gS: q.gS, gE: q.gE, H: c.design.H, len: round(Xb - Xa, 1), relief: rx });
        return { a: aa, side: q.side, gS: q.gS, gE: q.gE, gaugeKey: gk };
      });
      setups.push(s);
    });
  });
  // the stairs: one per (strip width, places, slope, channel depth), as tall as its shallowest user allows
  const stairMap = new Map();
  for (const s of setups) { const k = `${s.carrier.w}|${s.carrier.places}|${s.m}|${s.carrier.Dc}`; const st = stairMap.get(k) ?? { w: s.carrier.w, places: s.carrier.places, m: s.m, hs: s.hs0, carriers: new Set(), setups: [] }; st.hs = Math.min(st.hs, s.hs0); st.carriers.add(s.carrier); st.setups.push(s); stairMap.set(k, st); }
  const stairs = [...stairMap.values()].sort((p, q) => p.w - q.w || p.places - q.places || p.m - q.m);
  stairs.forEach((st, i) => { st.id = `ST${i + 1}`; for (const s of st.setups) s.stair = st.id; });
  const gauges = [...gaugeMap.entries()].map(([k, g]) => ({ key: k, ...g })).sort((p, q) => p.H - q.H || p.gS - q.gS || p.gE - q.gE).map((g, i) => ({ ...g, id: `TG${i + 1}` }));
  for (const s of setups) for (const p of s.passes) if (p.gaugeKey) p.gauge = gauges.find((g) => g.key === p.gaugeKey).id;

  // ---- steps: mid laps first, end laps last ----
  for (const s of setups) for (const o of s.ops) { o.setup = s; o.carrier = s.carrier.id; o.feature.byLap = true; if (o.feature.parent) o.feature.parent.byLap = true; }
  const byPiece = new Map();
  for (const o of ok) { if (!byPiece.has(o.piece)) byPiece.set(o.piece, []); byPiece.get(o.piece).push(o); }
  for (const [pc, list] of byPiece) {
    const mids = list.filter((o) => o.where === 'mid').sort((p, q) => p.feature.x0 - q.feature.x0);
    const ends = list.filter((o) => o.where === 'end').sort((p, q) => p.feature.x0 - q.feature.x0);
    const rest = pc.steps ?? [];
    pc.steps = [...mids.map((o) => ({ kind: 'lap', id: o.carrier, op: o })), ...rest, ...ends.map((o) => ({ kind: 'lap', id: o.carrier, op: o }))];
  }
  for (const pc of plan.pieces) if (pc.steps) { pc.steps.forEach((st, i) => { st.op.step = i + 1; st.of = pc.steps.length; }); }
  plan.sets = buildSets(plan.pieces, plan.jigs);
  const warnings = [];
  for (const s of setups) for (const w of s.warnings) warnings.push(`${s.id}: ${w}`);
  for (const c of carriers) for (const w of c.warnings) warnings.push(`${c.id}: ${w}`);
  plan.lap = { settings: S, carriers, setups, stairs, gauges, warnings, skipped };
  return plan;
}
