// The lap-joint carriers and the laminating jigs as files: every printed part as STL and 3MF, the schedules as CSV,
// and notes for the router. Millimetres. See geometry/jigs/lapPlan.js and laminatePlan.js.

import { printPose } from '../geometry/jigs/miterJig.js';
import { designStair, designFarStair, designTiltGauge } from '../geometry/jigs/lapJig.js';
import { CARRIER } from '../geometry/jigs/notchJig.js';
import { meshFromPieces, meshStats } from '../geometry/jigs/solidMesh.js';
import { stlBytes, threeMfBytes } from './meshFiles.js';

const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const f1 = (v) => Number(v.toFixed(1));
const f2 = (v) => Number(v.toFixed(2));

export const lapTitle = (s) => `${s.id}: groove ${f1(s.angle)}° to the strip · ${f2(s.b)} wide · ${f2(s.depth)} deep · bit ${f2(s.B)} mm${s.a.length > 1 ? ` × ${s.a.length} passes across` : ''} · strips ${f1(s.len)} long`;
export const lapWhere = (o) => `${o.where === 'end' ? 'end lap' : 'mid-strip lap'}, ${o.datum === 's' ? 'start' : 'finish'} end to the stair, ${o.face === 'top' ? 'top' : 'bottom'} face up`;

export const stairOf = (st) => designStair({ places: st.places, w: st.w, m: st.m, hs: st.hs, label: st.id });
export const farStairOf = (st) => designFarStair({ places: st.places, w: st.w, m: st.m, hs: st.hs });

export function lapPrintGroups(plan) {
  const L = plan.lap;
  if (!L) return [];
  const groups = [];
  for (const c of L.carriers) {
    const items = [
      { file: `${c.id}_carrier_${f1(c.Ylen)}x${f1(c.w)}_d${f1(c.Dc)}`, label: 'Carrier', part: c.design.parts.body, qty: 1 },
      { file: `${c.id}_jaw`, label: 'Jaw', part: c.design.parts.jaw, qty: 1 },
    ];
    groups.push({ group: c.id, title: `${c.id}: lap carrier for ${f1(c.Ylen)} mm channel, ${f1(c.w)} mm strips, up to ${c.nMax} (plus ${c.scrap} scrap at each end), ${f1(c.Dc)} mm deep`, items });
  }
  if (L.stairs.length) groups.push({ group: 'stairs', title: 'Stairs for the lap carriers (each with its far stair, the mirror image that the far screw pushes against the strips)', items: L.stairs.flatMap((st) => {
    const tag = `${st.w}w_${st.places}x_${st.m >= 0 ? 'p' : 'n'}${Math.abs(st.m)}`, what = `${st.places} steps of ${f1(st.w)} mm, ${f2(Math.abs(st.m))} slope${st.m < 0 ? ', mirror' : ''}; for ${[...st.carriers].map((c) => c.id).join(', ')}`;
    return [
      ...(Math.abs(st.m) < 1e-9 ? [] : [{ file: `${st.id}_stair_${tag}`, label: `Stair ${st.id} (${what})`, part: stairOf(st).part, qty: 1 }]), // a square cut needs no steps: the strips butt against the datum wall
      { file: `${st.id}F_farstair_${tag}`, label: `Far stair ${st.id}F (${what})`, part: farStairOf(st).part, qty: 1 },
    ];
  }) });
  if (L.gauges.length) groups.push({ group: 'tilt-gauges', title: 'Tilt gauges for the laps', items: L.gauges.map((g) => ({ file: `${g.id}_tiltgauge_${f1(g.gS)}-${f1(g.gE)}x${f1(g.H)}`, label: `Tilt gauge ${g.id} (${f1(g.gS)} → ${f1(g.gE)} thick, ${f1(g.H)} tall)`, part: designTiltGauge({ gS: g.gS, gE: g.gE, len: g.len, H: g.H, label: g.id, relief: g.relief != null ? { x: g.relief } : null }).part, qty: 1 })) });
  return groups;
}

export function laminatePrintGroups(plan) {
  const M = plan.laminate;
  if (!M) return [];
  return M.carriers.map((c) => ({ group: c.id, title: c.title, items: [
    { file: `${c.id}_carrier_${f1(c.Ylen)}x${f1(c.pitch)}_d${f1(c.Dc)}`, label: 'Carrier', part: c.design.parts.body, qty: 1 },
    { file: `${c.id}_jaw`, label: 'Jaw', part: c.design.parts.jaw, qty: 1 },
  ] }));
}

export function shopStl3mf(plan) {
  const files = [];
  for (const g of [...lapPrintGroups(plan), ...laminatePrintGroups(plan)]) {
    const objects = [];
    for (const it of g.items) {
      const mesh = meshFromPieces(printPose(it.part));
      if (!meshStats(mesh).watertight) throw new Error(`The ${it.label} of ${g.group} did not mesh cleanly.`);
      files.push({ name: `stl/${it.file}.stl`, data: stlBytes(mesh, it.file) });
      objects.push({ name: `${it.label}${it.qty > 1 ? ` (×${it.qty})` : ''}`, mesh });
    }
    files.push({ name: `3mf/${g.group}.3mf`, data: threeMfBytes(objects, g.title) });
  }
  return files;
}

export function lapScheduleCsv(plan) {
  const rows = [['Setup', 'Carrier', 'Stair (and its far stair, ending F)', 'Strip length (mm)', 'Far screw (M3 × mm)', 'Step in the piece\'s flow', 'Piece', 'Qty', 'Where', 'Groove angle to the strip (deg)', 'Groove width across (mm)', 'Groove depth (mm)', 'Bit (mm)', 'Passes across', 'Cut depths below the strip face (mm)', 'Bit depth below the carrier top = this + (mm)', 'Distance from the stair to the groove line (mm)', 'Gauge', 'Gauge thickness at the start / far end of the row (mm)', 'Fence on']];
  for (const s of plan.lap?.setups ?? []) for (const o of s.ops) {
    s.passes.forEach((p, i) => rows.push([s.id, s.carrier.id, s.stair, s.len, s.farScrew.length, o.step, o.pieceId, o.qty, lapWhere(o), s.angle, f2(s.b), s.depth, s.B, `${i + 1} of ${s.passes.length}`, s.dPasses.join(' / '), s.drop, p.a, p.gauge ?? '', p.gS != null ? `${p.gS} / ${p.gE}` : '', p.side === 'datum' ? 'the datum side' : p.side === 'other' ? 'the far side' : '']));
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function lapNotes(plan) {
  const l = plan.lap, L = [];
  L.push('LAP JOINTS: ROUTER CARRIERS', '===========================', '');
  if (!l || !l.setups.length) { L.push('This panel has no lap joints to rout.'); return L.join('\n') + '\n'; }
  const S = l.settings;
  L.push('The method. Strips lie flat in a carrier in a row, the face to be cut up and level with the carrier\'s top. A straight bit in a plunge router, its base on the carrier (and on support boards on both sides, level with its top) and its fence bar against a tilt gauge, travels along the row and cuts the groove through every strip at once. The groove is cut in shallow passes. Where the groove is wider than the bit, the router makes a second pass further over (its own gauge).');
  L.push('A groove that crosses the strip at an angle: the gauge\'s face is tilted to the groove, so the router travels along the groove\'s own line, and the STAIR in the carrier staggers the strips to match, so every strip is the same distance from the groove. Rest each strip\'s end on its step.');
  L.push('The FAR STAIR (the stair\'s ID with an F) is its mirror image: it stands against the strips\' far ends and an M3 screw through the carrier\'s far wall, along the channel, pushes it up against them. The strips are then held between the two stairs as well as squeezed by the jaw, and cannot creep along the channel while the bit cuts. Every strip in a run, scrap and filler strips included, must be cut to the SAME length (given for each setup), or the far stair will not touch them all. Tighten the far screw before the tilt gauge goes on: where the gauge stands against that wall it has a pocket for the screw head.');
  L.push('Order of work, for each piece: mid-strip laps (measured from the square end of the blank) → mid-strip V-notches → end V-notches → miters → end laps (measured from the finished end: its extreme point rests on the stair).', '');
  L.push('Settings the plan assumes:');
  L.push(`  - Router: bit centre to the face of your fence bar = ${S.routerOffset} mm. MEASURE THIS; every gauge depends on it. Laps need a longer reach than the notches because the channel is as long as a strip.`);
  L.push('  - Plunge depth: set the bit from the carrier\'s top: depth below the carrier top = the "drop" in the schedule (0.1 mm) + the pass depth.');
  L.push('  - Bits are straight (flat-bottomed) bits. Deepest pass: 0.5 mm for bits under 2 mm, 1 mm under 4 mm, 1.5 mm above. Small bits break if forced; go slowly.', '');
  L.push('You supply: a plunge router with the straight bits listed below, a fence bar, support boards, M3 screws and nuts for the jaws and for the far stairs (far screws needed: ' + [...new Set(l.setups.map((s) => s.farScrew.length))].sort((a, b) => a - b).map((n) => `M3×${n}`).join(', ') + '; socket-head screws, so the head sits in its counterbore), scrap strips of the same width and thickness and the same length as the strips in the run (' + `${CARRIER.scrap ?? 6} mm of scrap at each end of the row, the bit plunges and lifts in them).`, '');
  L.push('Bits needed (mm): ' + [...new Set(l.setups.map((s) => s.B))].sort((a, b) => a - b).join(', '), '');
  L.push('Parts to print:');
  for (const g of lapPrintGroups(plan)) { L.push(`  ${g.title}`); for (const it of g.items) L.push(`    - ${it.label} ×${it.qty}: ${it.part.note}`); }
  L.push('', 'Setups:');
  for (const s of l.setups) L.push(`  ${lapTitle(s)} — ${s.count} strips in ${s.runs} run${s.runs === 1 ? '' : 's'} of up to ${s.carrier.nMax}; stair ${s.stair} and far stair ${s.stair}F, far screw M3×${s.farScrew.length}; gauges ${s.passes.map((p) => p.gauge ?? 'NONE').join(', ')}.`);
  if (l.warnings.length) { L.push('', 'Warnings:'); for (const w of l.warnings) L.push(`  - ${w}`); }
  if (l.skipped.length) {
    const by = new Map(); for (const o of l.skipped) by.set(o.reason, (by.get(o.reason) ?? 0) + 1);
    L.push('', 'Not planned (cut these by hand, or on the table-saw sled):'); for (const [r, n] of by) L.push(`  - ${n} groove${n === 1 ? '' : 's'}: ${r}`);
  }
  return L.join('\n') + '\n';
}

const side = (s) => (s === 'L' ? 'the first side' : 'the second side');
export function laminateNotes(plan) {
  const m = plan.laminate, L = [];
  L.push('LAMINATED STOCK', '===============', '');
  if (!m || !m.stocks.length) { L.push('This panel has no laminated strips.'); return L.join('\n') + '\n'; }
  const S = m.settings;
  L.push(`Layers are side by side across the strip's width. A layer thinner than ${S.ripMin} mm is ripped at ${S.ripMin} mm and planed down after it is glued (no drum sander needed): the stack sits flat in a planing carrier, standing out of its top by the excess, and a plunge router with a large straight or surfacing bit (19–25 mm), base on the carrier and support boards, planes it flush. The bit is set ${S.skim} mm ABOVE the carrier's top, and the last ${S.skim} mm is taken with a sanding block on a flat surface.`);
  L.push('Work across the channel in overlapping passes (about 60% of the bit\'s diameter apart), the base always on the carrier or a support board. Nothing is gauged; the carrier\'s top is the reference.', '');
  for (const st of m.stocks) {
    L.push(`${st.id}: ${st.layers.map((l) => `${f2(l.width)}`).join(' + ')} mm (${st.procedure}), ${f2(st.t)} mm deep, ${st.count} strips from ${st.lengths.length} piece type${st.lengths.length === 1 ? '' : 's'}, longest blank ${f1(st.longest)} mm, ${f1(st.totalLength)} mm of finished stock in all.`);
    L.push(`  Layers: ${st.layers.map((l, i) => `${i + 1}: ${f2(l.width)} mm ${l.material} (rip at ${f2(st.rip[i])} mm${st.excess[i] > 0 ? `, ${f2(st.excess[i])} mm to plane off` : ''})`).join('; ')}.`);
    let n = 0;
    for (const g of st.stages) {
      n++;
      if (g.type === 'cut') L.push(`  ${n}. Cut the stack to the blank lengths (${st.lengths.map((q) => `${q.id}: ${f1(q.blank)} mm ×${q.qty}`).join('; ')}).`);
      else if (g.type === 'glue') L.push(`  ${n}. Glue layer ${g.layer + 1} onto ${side(g.side)} of the stack (${f2(g.stackBefore)} → ${f2(g.stackAfter)} mm)${g.onBlanks ? `; cut the layer to the same length first, and glue up in ${[...g.jig.keys()].map((c) => c.id).join(' / ')}: ends against the datum wall, tape or wax paper between the stacks, tighten the jaw` : '; ordinary clamps, long stock'}.`);
      else L.push(`  ${n}. Plane ${side(g.side)} down from ${f2(g.from)} to ${f2(g.to)} mm (${f2(g.remove)} mm off) in ${[...g.jig.keys()].map((c) => c.id).join(' / ')}: router base shim ${g.passes.map((p) => `${f2(p)} mm`).join(' then ')} above the carrier's top, one pass each.`);
    }
    L.push('');
  }
  L.push('Parts to print:');
  for (const g of laminatePrintGroups(plan)) { L.push(`  ${g.title}`); for (const it of g.items) L.push(`    - ${it.label} ×${it.qty}: ${it.part.note}`); }
  if (m.warnings.length) { L.push('', 'Warnings:'); for (const w of m.warnings) L.push(`  - ${w}`); }
  return L.join('\n') + '\n';
}
