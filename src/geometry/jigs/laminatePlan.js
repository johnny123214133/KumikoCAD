// Plans the laminated stock: how to build each strip whose layers (a core between two outer strips, say) are
// separate boards glued side by side, when the layers can't all be ripped thin enough.
//
// THE RULES. A layer thinner than `ripMin` (default 2 mm) is ripped at ripMin and planed down after it is glued. The
// stack starts from the thickest layer that can be ripped to its size (the "seed") and grows one layer at a time. Before
// a layer is glued onto a face that still has excess on it, that face is planed to size, and whatever is left on the two
// outer faces is planed at the end. So:
//   thin core            seed = an outer; core glued on; core's face planed; second outer glued on.
//   thin outer layers    seed = core; both outers glued on at full size; both outer faces planed.
//   all layers thin      seed = the core; one outer glued on; core's free face and the outer's face planed; the other outer
//                        glued on; both faces planed.
// Glue-ups before the first planing are done on long stock with ordinary clamps; the stack is then cut to the blanks' lengths.
// Everything after that is done on blanks, in carriers (the notch carrier's family):
//   GLUE CARRIER   (K#) the strips lie on edge in a row, their ends against the datum wall, the jaw squeezing the stacks together.
//   PLANING CARRIER (PL#) the stacks lie flat in a row, the face to plane up, standing out of the carrier's top by the excess. A
//                  router with a large straight or surfacing bit, its base on the carrier and support boards, planes them flush.
// Millimetres.

import { designCarrier } from './notchJig.js';

export const LAMINATE_DEFAULTS = {
  ripMin: 2, // thinnest layer you can rip reliably
  skim: 0.1, // left proud by the router for a sanding block
  passMax: 0.5, // deepest planing pass
  rowMax: 10,
  lengthClasses: [30, 50, 70, 100, 150],
  glueGap: 0.15, // between the stacks of a glue-up (packing tape or waxed paper)
};

const round = (v, p = 2) => { const f = 10 ** p; return Math.round(v * f) / f + 0; };
const f = (v) => Number(round(v, 2));

/** One stock: layers [{ width, material, finish }] → stages. Pure. */
export function stagesFor(layers, S = LAMINATE_DEFAULTS) {
  const n = layers.length;
  const rip = layers.map((l) => Math.max(l.width, S.ripMin));
  const excess = layers.map((l, i) => round(rip[i] - l.width, 3));
  const thin = layers.map((l) => l.width < S.ripMin - 1e-9);
  let seed = -1;
  layers.forEach((l, i) => { if (!thin[i] && (seed < 0 || l.width > layers[seed].width + 1e-9)) seed = i; });
  if (seed < 0) seed = Math.floor(n / 2);
  const procedure = thin.every(Boolean) ? 'all layers thin' : thin.some(Boolean) ? (thin.some((t, i) => t && i !== 0 && i !== n - 1) && !thin[0] && !thin[n - 1] ? 'thin core' : 'thin outer layers') : 'all layers rippable';
  const stages = [];
  let lo = seed, hi = seed; // the stack covers layers lo..hi
  const stackW = () => layers.slice(lo, hi + 1).reduce((a, l, k) => a + l.width, 0);
  const pending = { L: 0, R: 0 };
  let h = rip[seed]; // the stack's rough width now
  let seedExcess = excess[seed];
  let glued = 0, cut = false;
  const order = [];
  for (let k = 1; k < n; k++) { if (seed - k >= 0) order.push(seed - k); if (seed + k < n) order.push(seed + k); }
  order.sort((a, b) => Math.abs(a - seed) - Math.abs(b - seed) || a - b);
  const planeFace = (side) => {
    const e = pending[side];
    if (e < 1e-6) return;
    const after = round(h - e, 3);
    stages.push({ type: 'plane', side, remove: round(e, 3), from: round(h, 3), to: after, layers: [lo, hi] });
    h = after; pending[side] = 0;
  };
  const markCut = () => { if (!cut) { stages.push({ type: 'cut' }); cut = true; } };
  let first = true;
  for (const j of order) {
    const side = j < lo ? 'L' : 'R';
    if (first) { if (seedExcess > 0) pending[side === 'L' ? 'R' : 'L'] += seedExcess; first = false; }
    // the layer goes on a face; any excess on that face has to be planed first
    if (pending[side] > 1e-6) { markCut(); planeFace(side); }
    const w = stackW();
    stages.push({ type: 'glue', layer: j, side, rough: round(rip[j], 3), stackBefore: round(h, 3), stackAfter: round(h + rip[j], 3), onBlanks: cut, firstGlue: glued === 0 });
    h = round(h + rip[j], 3);
    pending[side] += excess[j];
    if (side === 'L') lo = j; else hi = j;
    glued++;
    void w;
  }
  for (const side of ['L', 'R']) if (pending[side] > 1e-6) { markCut(); planeFace(side); }
  markCut();
  return { procedure, rip, excess, seed, stages: stages.filter((s, i, a) => !(s.type === 'cut' && a.findIndex((q) => q.type === 'cut') !== i)), finalWidth: round(layers.reduce((a, l) => a + l.width, 0), 3) };
}

export function planLaminate(plan, opts = {}) {
  const S = { ...LAMINATE_DEFAULTS, ...opts };
  const groups = new Map();
  for (const pc of plan.pieces) {
    const L = pc.piece.layers;
    if (!L || L.length < 2) continue;
    const key = [pc.piece.thickness, ...L.map((l) => `${l.width}${l.material}${l.finish}`)].join('|');
    if (!groups.has(key)) groups.set(key, { key, t: pc.piece.thickness, layers: L, pieces: [] });
    groups.get(key).pieces.push(pc);
  }
  const stocks = [...groups.values()].sort((a, b) => b.layers.length - a.layers.length || b.t - a.t);
  const warnings = [];
  const carriers = new Map();
  const want = (kind, Dc, pitch, t, Lcls, stock, count, dims) => {
    const k = `${kind}|${f(Dc)}|${f(pitch)}|${Lcls}`;
    if (!carriers.has(k)) carriers.set(k, { kind, Dc: f(Dc), pitch: f(pitch), t, Lcls, uses: [], count: 0, dims });
    const c = carriers.get(k); c.count += count; c.uses.push(stock);
    return c;
  };
  stocks.forEach((st, i) => {
    st.id = `S${i + 1}`;
    Object.assign(st, stagesFor(st.layers, S));
    st.count = st.pieces.reduce((n, p) => n + p.qty, 0);
    st.lengths = st.pieces.map((p) => ({ id: p.id, qty: p.qty, blank: p.blank })).filter((q) => q.blank > 0);
    st.longest = Math.max(0, ...st.lengths.map((q) => q.blank));
    st.totalLength = round(st.lengths.reduce((a, q) => a + q.qty * q.blank, 0), 1);
    st.jigWork = [];
    if (st.longest > S.lengthClasses[S.lengthClasses.length - 1]) warnings.push(`${st.id}: blanks up to ${f(st.longest)} mm are longer than the ${S.lengthClasses[S.lengthClasses.length - 1]} mm carriers; plane and glue those on a longer board.`);
    for (const stg of st.stages) {
      if (stg.type === 'plane') {
        stg.passes = (() => { const nn = Math.max(1, Math.ceil((stg.remove - S.skim) / S.passMax - 1e-9)); return Array.from({ length: nn }, (_, k) => round(stg.remove - (stg.remove - S.skim) * (k + 1) / nn, 2)); })();
        stg.jig = new Map();
        for (const q of st.lengths) {
          const Lcls = S.lengthClasses.find((c) => c >= q.blank + 1) ?? Math.ceil((q.blank + 1) / 10) * 10;
          const c = want('plane', stg.to, st.t, st.t, Lcls, st, q.qty, null);
          stg.jig.set(c, (stg.jig.get(c) ?? 0) + q.qty);
        }
      } else if (stg.type === 'glue' && stg.onBlanks) {
        stg.jig = new Map();
        for (const q of st.lengths) {
          const Lcls = S.lengthClasses.find((c) => c >= q.blank + 1) ?? Math.ceil((q.blank + 1) / 10) * 10;
          const c = want('glue', st.t, stg.stackAfter + S.glueGap, st.t, Lcls, st, q.qty, null);
          stg.jig.set(c, (stg.jig.get(c) ?? 0) + q.qty);
        }
      }
    }
  });
  const plist = [...carriers.values()].sort((a, b) => (a.kind === b.kind ? a.Dc - b.Dc || a.pitch - b.pitch || a.Lcls - b.Lcls : a.kind === 'glue' ? -1 : 1));
  let ng = 0, np = 0;
  for (const c of plist) {
    c.id = c.kind === 'glue' ? `K${++ng}` : `PL${++np}`;
    c.nMax = S.rowMax;
    c.Ylen = round(c.Lcls + 1, 2);
    c.design = designCarrier({ Ylen: c.Ylen, t: c.pitch, Dc: c.Dc, nMax: c.nMax, scrap: 0, label: c.id });
    c.warnings = c.design.warnings;
    for (const w of c.warnings) warnings.push(`${c.id}: ${w}`);
    c.title = c.kind === 'glue' ? `${c.id}: glue-up carrier, stacks ${f(c.pitch)} mm wide, ${f(c.Ylen)} mm channel, up to ${c.nMax}` : `${c.id}: planing carrier, ${f(c.Dc)} mm deep, ${f(c.Ylen)} mm channel, up to ${c.nMax}`;
    c.runs = Math.ceil(c.count / c.nMax);
  }
  plan.laminate = { settings: S, stocks, carriers: plist, warnings };
  return plan;
}
