// The miter jigs as files: every part as a binary STL (and each jig's parts together as a 3MF) for 3D printing,
// the dimensions of the sled's dovetail rail for whoever makes the sled, notes for the printer, and the
// sanding schedule as CSV. All in millimetres.
//
// The meshes are SOLID. Hollow parts with an interior structure come from the slicer (shells + infill), which
// does it better than a modelled cavity would; the notes give the settings. See geometry/jigs/miterJig.js.

import { designMiterJig, printPose, DOVETAIL_DEFAULTS } from '../geometry/jigs/miterJig.js';
import { meshFromPieces, meshStats } from '../geometry/jigs/solidMesh.js';
import { stlBytes, threeMfBytes } from './meshFiles.js';
import { notchStl3mf, notchScheduleCsv, notchNotes } from './notchFiles.js';
import { shopStl3mf, lapScheduleCsv, lapNotes, laminateNotes } from './shopFiles.js';

const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const f1 = (v) => Number(v.toFixed(1));
const f2 = (v) => Number(v.toFixed(2));
export const HOLD = (op) => `${op.end === 's' ? 'start' : 'finish'} end to the jig, ${op.bottomUp ? 'bottom face up (turn it over)' : 'top face up'}`;
export const PASS = (op) => (op.pass === 1 ? "first end (strip rests on the blank's square end)" : 'to length (strip rests on the finished end)');
export const jigTitle = (j) => `${j.id}: ${f1(j.phi)}° · ${f2(j.width)} mm wide · ${f2(j.thickness)} mm deep · stop ${f1(j.Dp)} mm`;
const slugFor = (j) => `${j.id}_${f1(j.phi)}deg_${f2(j.width)}w_${f2(j.thickness)}d_Dp${f1(j.Dp)}`;

/** The text recessed into each part of a jig: its ID. */
export const labelOf = (j) => j.id;

/** The design of a jig: always a full stack (nMax strips), whatever the run. */
export const designOf = (jig, { dovetail, detail } = {}) => designMiterJig({ phi: jig.phi, width: jig.width, depth: jig.thickness, Dp: jig.Dp, n: jig.nMax, dovetail, detail, label: labelOf(jig) });

/** The parts to print for a jig: body, jaw and lid, one of each. */
export function partsOf(jig, opts) {
  const design = designOf(jig, opts);
  const base = slugFor(jig);
  return [
    { file: `${base}_body`, label: 'Body', part: design.parts.body, qty: 1, design },
    { file: `${base}_jaw`, label: 'Jaw', part: design.parts.jaw, qty: 1, design },
    { file: `${base}_lid`, label: 'Lid', part: design.parts.lid, qty: 1, design },
  ];
}

export const runsText = (j) => `${j.count} strip${j.count === 1 ? '' : 's'} in ${j.nRuns} run${j.nRuns === 1 ? '' : 's'} of up to ${j.nMax}${j.filler ? `; fill the last run's ${j.filler} empty place${j.filler === 1 ? '' : 's'} with strips already cut` : ''}`;

/** The sanding schedule: one row per operation. */
export function scheduleCsv(plan, { patternName = (id) => id } = {}) {
  const rows = [['Set', 'Jig', 'Step in the piece\'s flow', 'Angle (deg)', 'Strip width (mm)', 'Strip depth (mm)', 'Jig stop depth Dp (mm)', 'Shim behind strips (mm)', 'Pass', 'Piece', 'Qty', 'End', 'Face', 'Hold', 'This cut\'s stop depth (mm)', 'Strip rests on', 'Blank length (mm)', 'Finished length (mm)', 'Patterns']];
  const byId = new Map(plan.pieces.map((p) => [p.id, p]));
  for (const jig of plan.jigs) {
    for (const op of jig.ops) {
      const piece = byId.get(op.pieceId);
      rows.push([piece.set, jig.id, op.step, op.phi, jig.width, jig.thickness, jig.Dp, op.shim, PASS(op), op.pieceId, op.qty, op.end === 's' ? 'start' : 'finish', `${op.face + 1} of ${op.faces}`, HOLD(op), op.Dp, op.rests === 'face' ? 'its cut face (flush)' : 'one corner', piece.blank, piece.piece.length, piece.from ? [...piece.from.keys()].map(patternName).join('; ') : '']);
    }
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

/** Dimensions for the person making the sled: the tapered sliding dovetail rail that the jigs' grooves fit. */
export function sledSheet(plan, { dovetail } = {}) {
  const dt = { ...DOVETAIL_DEFAULTS, ...(dovetail ?? {}) };
  const rows = plan.jigs.map((j) => ({ j, d: designOf(j, { dovetail }) }));
  const L = [];
  L.push('SLED: DOVETAIL RAIL FOR THE MITER JIGS', '=======================================', '');
  L.push('The jigs ride on a male tapered sliding dovetail rail on your sled. You make the sled and rail; the jigs have a female groove cut to match.', '');
  L.push('Geometry of the groove (and so the rail):');
  L.push(`  - Runs square to the jig's flat working face (the ramp), starting 4 mm behind it. The groove is BLIND at that end, so the jig stops against it, and OPEN at the other end, so the jig slides on from the back.`);
  L.push(`  - Depth ${f1(dt.depth)} mm. Flanks undercut ${f1(dt.undercut)}° from vertical (a dovetail, so the jig cannot lift).`);
  L.push(`  - Tapered ${f1(dt.taper)}° per side: the groove is WIDER at the blind end, toward the abrasive. The abrasive pushes the jig back, which loosens the wedge; it cannot drive the jig into the abrasive.`);
  L.push(`  - Neck (the narrow part of the dovetail, at the BASE of the rail where it leaves the sled) ${f1(dt.neck)} mm at the blind end; the rail widens toward its top. Each groove already includes ${f2(dt.clearance)} mm clearance per side over the rail, so make the rail to the RAIL widths below.`);
  L.push('', 'Rail widths at the jig\'s blind end (front) and at the far (back) end of the groove, for each jig:');
  const seen = new Set();
  for (const { j, d } of rows) {
    const g = d.spec.dovetail.rail;
    const key = `${f1(g.minLength)}|${f2(g.neckAtFront)}`;
    if (seen.has(key)) continue; seen.add(key);
    L.push(`  ${j.id}${rows.filter(({ d: e }) => `${f1(e.spec.dovetail.rail.minLength)}|${f2(e.spec.dovetail.rail.neckAtFront)}` === key && e !== d).length ? ' (and others with the same groove)' : ''}: rail at least ${g.minLength} mm long; neck ${f2(g.neckAtFront)} mm front → ${f2(g.neckAtBack)} mm back; wide side ${f2(g.wideAtFront)} → ${f2(g.wideAtBack)} mm; height ${f1(g.depth)} mm (make it a touch less, say ${f1(g.depth - 0.2)} mm, so it never bottoms out).`);
  }
  L.push('', 'Groove as printed (with clearance), per jig:');
  for (const { j, d } of rows) {
    const g = d.spec.dovetail.groove;
    L.push(`  ${j.id}: length ${f1(g.length)} mm (blind end ${f1(g.blindEnd)} mm behind the ramp); neck ${f2(g.neckAtBlindEnd)} → ${f2(g.neckAtOpenEnd)} mm; wide ${f2(g.wideAtBlindEnd)} → ${f2(g.wideAtOpenEnd)} mm; ${f1(g.depth)} mm deep.`);
  }
  L.push('', 'The sled\'s front must stop the jig at its blind end, and the sled must hold the jig so that the abrasive plane is a small standoff (about 0.5 mm) in front of the ramp. The ends are left proud by that much and pared to the ramp by hand.');
  return L.join('\n') + '\n';
}

export function printingNotes(plan) {
  const L = [];
  L.push('PRINTING THE MITER JIGS', '=======================', '');
  L.push('Every part is a solid mesh in millimetres, already orientated to print without supports.', '');
  L.push('Orientation (as supplied in the STL/3MF):');
  L.push('  - Body: floor down. The dovetail groove is on the bed and its flanks undercut self-supportingly; the groove ceiling bridges about 15 mm.');
  L.push('  - Jaw: feet down.');
  L.push('  - Lid: plate down, tenons up (the lid is modelled upside down for this).', '');
  L.push('Every part carries its jig\'s ID recessed 0.6 mm (e.g. "J12"): on the back of the body\'s stop, on the jaw\'s outer face and on top of the lid. A jig is just angle, strip width, strip depth and stop depth; which pieces it makes, and in what order, is in the plan, not on the jig.', '');
  L.push('Hollow with interior structure: the slicer does this, not the mesh. Suggested starting settings (PLA/PETG, 0.2 mm layers):');
  L.push('  - 3–4 perimeters (walls) — the strength comes mostly from these and the top/bottom skins');
  L.push('  - 4–5 top and bottom layers');
  L.push('  - 15–25% infill, gyroid or cubic');
  L.push('  - Thin parts (the lid, the jaw\'s feet and the tapered tenons and pockets) will print nearly solid; that is intended.');
  L.push('  - No supports. Brim or elephant-foot compensation only if your first layer flares.', '');
  L.push('Fit: the lid\'s tenons and the pockets carry 0.15 mm clearance per side, and the dovetail groove 0.15 mm per side. Print one jig first, fit the lid and slide it on a trial rail, then adjust your printer\'s compensation if the fit is tight or loose.', '');
  L.push('Shims are not printed. Use paper, card or veneer in the thicknesses the schedule gives under "shim".', '');
  const big = plan.jigs.flatMap((j) => designOf(j).warnings.map((w) => `${j.id}: ${w}`));
  if (big.length) { L.push('Warnings:'); for (const w of big) L.push(`  - ${w}`); L.push(''); }
  L.push('Flow of the stock (the jigs each piece passes through, in order):');
  for (const st of plan.sets) L.push(`  ${st.pieces.map((p) => `${p.id} ×${p.qty}`).join(', ')}: ${st.route.join(' > ')}`);
  L.push('', 'Jigs:');
  for (const j of plan.jigs) L.push(`  ${jigTitle(j)} — ${runsText(j)}`);
  return L.join('\n') + '\n';
}

/** Every file of the jig export: [{ name, data }]. */
export function jigFiles(plan, { patternName, dovetail } = {}) {
  const files = [
    { name: 'README-printing.txt', data: printingNotes(plan) },
    { name: 'sled-dovetail-dimensions.txt', data: sledSheet(plan, { dovetail }) },
    { name: 'sanding-schedule.csv', data: scheduleCsv(plan, { patternName }) },
  ];
  if (plan.notch?.setups.length) files.push({ name: 'README-notches.txt', data: notchNotes(plan) }, { name: 'notch-schedule.csv', data: notchScheduleCsv(plan, { patternName }) });
  if (plan.lap?.setups.length) files.push({ name: 'README-laps.txt', data: lapNotes(plan) }, { name: 'lap-schedule.csv', data: lapScheduleCsv(plan) });
  if (plan.laminate?.stocks.length) files.push({ name: 'README-laminating.txt', data: laminateNotes(plan) });
  for (const jig of plan.jigs) {
    const parts = partsOf(jig, { dovetail });
    const objects = [];
    for (const p of parts) {
      const mesh = meshFromPieces(printPose(p.part));
      const st = meshStats(mesh);
      if (!st.watertight) throw new Error(`The ${p.label} of ${jig.id} did not mesh cleanly.`);
      files.push({ name: `stl/${p.file}.stl`, data: stlBytes(mesh, p.file) });
      objects.push({ name: `${p.label}${p.qty > 1 ? ` (×${p.qty})` : ''}`, mesh });
    }
    files.push({ name: `3mf/${slugFor(jig)}.3mf`, data: threeMfBytes(objects, jigTitle(jig)) });
  }
  files.push(...notchStl3mf(plan), ...shopStl3mf(plan));
  return files;
}
