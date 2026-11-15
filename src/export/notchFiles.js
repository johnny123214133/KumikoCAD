// The V-notch system as files: every printed part (carriers, jaws, risers, fence gauges, wedges and keys) as STL and 3MF,
// the notch schedule as CSV, and notes for whoever sets up the router. Millimetres. See geometry/jigs/notchPlan.js.

import { printPose } from '../geometry/jigs/miterJig.js';
import { designRiser, designGauge, CARRIER } from '../geometry/jigs/notchJig.js';
import { meshFromPieces, meshStats } from '../geometry/jigs/solidMesh.js';
import { stlBytes, threeMfBytes } from './meshFiles.js';

const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const f1 = (v) => Number(v.toFixed(1));
const f2 = (v) => Number(v.toFixed(2));

export const setupTitle = (s) => `${s.id}: ${s.kind === 'end' ? 'end' : 'side'} notch ${f1(s.alpha)}° · ${f2(s.D)} deep · strips ${f1(s.h)} tall · bit ${s.bit}°${s.wedge ? ` + wedge ${s.wedge}` : ''}`;
export const where = (o) => (o.kind === 'end' ? `${o.end === 's' ? 'start' : 'finish'} end` : `${o.side === 'R' ? 'right' : 'left'} side, ${f2(o.yPos)} from the start of the blank`);

/** Everything to print: [{ group, items: [{ file, label, part, qty }] }] */
export function notchPrintGroups(plan) {
  const n = plan.notch;
  if (!n) return [];
  const groups = [];
  for (const c of n.carriers) {
    const items = [
      { file: `${c.id}_carrier_${f1(c.Ylen)}x${f1(c.t)}_d${c.Dc}`, label: 'Carrier', part: c.design.parts.body, qty: 1 },
      { file: `${c.id}_jaw`, label: 'Jaw', part: c.design.parts.jaw, qty: 1 },
    ];
    for (const r of c.risers) {
      const d = designRiser({ X: c.design.places * c.t, Y: c.Ylen + 0.1, hr: r.hr, label: r.id });
      items.push({ file: `${r.id}_riser_${f2(r.hr)}`, label: `Riser ${r.id} (${f2(r.hr)} mm)`, part: d.pieces, qty: 1 });
    }
    groups.push({ group: c.id, title: `${c.id}: carrier for ${f1(c.Ylen)} mm channel, ${f1(c.t)} mm strips, up to ${c.nMax} (plus ${c.scrap} scrap at each end), ${c.Dc} mm deep`, items });
  }
  if (n.gauges.length) groups.push({ group: 'gauges', title: 'Fence gauges', items: n.gauges.map((g) => ({ file: `${g.id}_gauge_${f1(g.G)}x${f1(g.H)}`, label: `Gauge ${g.id} (${f1(g.G)} thick, ${f1(g.H)} tall)`, part: designGauge({ G: g.G, H: g.H, label: g.id }).part, qty: 1 })) });
  for (const w of n.wedges) groups.push({ group: w.id, title: `${w.id}: wedge ${f1(w.alpha)}°, ${f2(w.D)} deep`, items: [
    { file: `${w.id}_wedge_${f1(w.alpha)}deg_${f2(w.D)}d`, label: 'Wedge', part: w.design.parts.wedge, qty: 1 },
    { file: `${w.id}_key`, label: 'Paper key', part: w.design.parts.key, qty: 2 },
  ] });
  return groups;
}

export function notchStl3mf(plan) {
  const files = [];
  for (const g of notchPrintGroups(plan)) {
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

export function notchScheduleCsv(plan, { patternName = (id) => id } = {}) {
  const rows = [['Setup', 'Carrier', 'Kind', 'Piece', 'Qty', 'Where', 'Strip height standing (mm)', 'Bit centre from the datum wall (mm)', 'Notch angle (deg)', 'Notch depth (mm)', 'V-bit (deg)', 'Passes (cumulative depth, mm)', 'Fence gauge', 'Gauge thickness (mm)', 'Fence on', 'Riser', 'Wedge', 'Strips in setup', 'Runs', 'Spare places in last run', 'Blank length (mm)', 'Step in the piece\'s flow', 'Patterns']];
  const byId = new Map(plan.pieces.map((p) => [p.id, p]));
  for (const s of plan.notch?.setups ?? []) for (const o of s.ops) {
    const pc = byId.get(o.pieceId);
    rows.push([s.id, s.carrier.id, s.kind, o.pieceId, o.qty, where(o), s.h, s.yPos, s.alpha, s.D, s.bit, s.passes.join(' / '), s.gauge ?? '', s.G ?? '', s.fence === 'datum' ? 'the datum side' : s.fence === 'other' ? 'the side away from the datum' : '', s.riser?.id ?? '', s.wedge ?? '', s.count, s.runs, s.filler, pc.blank, o.step, pc.from ? [...pc.from.keys()].map(patternName).join('; ') : '']);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function notchNotes(plan) {
  const n = plan.notch, L = [];
  L.push('V-NOTCHES: ROUTER CARRIERS AND ABRASIVE WEDGES', '============================================', '');
  if (!n || !n.setups.length) { L.push('This panel has no V-notches to make.'); return L.join('\n') + '\n'; }
  const S = n.settings;
  L.push('The method. Strips stand in a carrier in a row, the face to be notched flush with the carrier\'s top. A V-bit in a plunge router, the router\'s base on the carrier and the gauge block (level with its top), and its fence bar against the gauge, travels along the row and cuts one groove through every strip, in passes. The bit is the largest of 60 / 90 / 120° that is not wider than the notch. Where the notch is wider than the bit, an abrasive wedge of the notch\'s own angle, wrapped in plain sandpaper, is slid along the groove until the flanks are flush. The V-bit\'s tip size is ignored: the depth given is where the notch\'s apex must be.', '');
  L.push('Order of work: crosscut the blank square, cut its notches here, then (for strips that also have mitered ends) go on to the miter jigs. An end notch is made in the blank\'s square end, before the miters; a side notch is measured from the blank\'s square start.', '');
  L.push('Settings the plan assumes (change them in the export if yours differ):');
  L.push(`  - Router: bit centre to the face of your fence bar = ${S.routerOffset} mm. MEASURE THIS on your router and fence; every gauge depends on it.`);
  L.push(`  - Deepest single pass ${S.passDepth} mm.`);
  L.push(`  - Sandpaper ${S.paperThickness} mm thick (plain sheet, cut to the sizes below, glued side out).`, '');
  L.push('You supply:');
  L.push(`  - A plunge router with 60°, 90° and 120° V-bits (only the ones the plan uses: ${[...new Set(n.setups.map((s) => s.bit))].sort((a, b) => a - b).join(', ')}°).`);
  L.push('  - A fence bar on the router base that runs against the gauge block. The gauge stands on the table against the carrier\'s wall and is as tall as the carrier, so the router\'s base rides on carrier and gauge together; the bar must hang down far enough to meet the gauge.');
  L.push('  - A support board on the other side of the carrier, level with its top, so the router base does not tip.');
  L.push(`  - ${CARRIER.screw} screws and nuts, one of each per carrier (${[...new Set(n.carriers.map((c) => c.design.screwLength))].sort((a, b) => a - b).map((v) => `${CARRIER.screw}×${v}`).join(', ')} mm); the nut drops into the slot in the carrier's screw wall.`);
  L.push('  - Plain sandpaper (see each wedge below) and a way to hold the carrier still (clamp it, or fix it to the support boards).', '');
  L.push('Loading a carrier: set the riser (if any) on the floor, stand the strips on it with the face to be notched up, in a row against the fixed end, jaw behind the last one, and tighten the screw by hand. Put scrap strips of the same size at BOTH ENDS of the row (the plan says how many): the bit enters and leaves the cut in them, so it never touches the carrier or the jaw. Push the strips against the DATUM wall (the one the plan names: near the carrier\'s label end), so that the notch lands where the plan says. A run with fewer strips than the carrier holds is filled out with scrap strips of the same size (they get cut too).', '');
  L.push('Each setup, in order: place the fence gauge between the fence bar and the carrier (on the datum side or the other, as the plan says); plunge to the first pass depth, travel the router along the whole row, raise the router, set the next depth, repeat to the last. Then, if a wedge is named, slide it along the groove, pressing its wing down on the carrier, until the sandpaper stops cutting.', '');
  L.push('Parts to print:');
  for (const g of notchPrintGroups(plan)) { L.push(`  ${g.title}`); for (const it of g.items) L.push(`    - ${it.label} ×${it.qty}: ${it.part.note}`); }
  L.push('', 'Wedge sandpaper (one strip per wedge, wrapped over the V and tucked into the slot of each wing, the key pushed in behind it):');
  for (const w of n.wedges) L.push(`  ${w.id}: ${w.design.paper.width} mm × ${w.design.paper.length} mm, grit to taste.${w.warnings.length ? ' Warning: ' + w.warnings.join(' ') : ''}`);
  if (!n.wedges.length) L.push('  none needed');
  L.push('', 'Setups:');
  for (const s of n.setups) L.push(`  ${setupTitle(s)} — ${s.count} strips in ${s.runs} run${s.runs === 1 ? '' : 's'} of up to ${s.carrier.nMax}; bit ${f2(s.yPos)} mm from the datum wall; gauge ${s.gauge ? `${s.gauge} (${f1(s.G)} mm) on ${s.fence === 'datum' ? 'the datum side' : 'the side away from the datum'}` : 'NONE (router offset too small)'}; ${s.riser ? `riser ${s.riser.id}` : 'no riser'}; passes ${s.passes.join(' / ')} mm`);
  if (n.warnings.length) { L.push('', 'Warnings:'); for (const w of n.warnings) L.push(`  - ${w}`); }
  const skipped = n.skipped.filter((o) => o.reason);
  if (skipped.length) { L.push('', 'Not planned (do these by hand):'); for (const o of skipped) L.push(`  - ${o.pieceId}: ${o.reason}`); }
  return L.join('\n') + '\n';
}
