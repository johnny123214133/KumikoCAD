// The sanding plan as a printable PDF: a summary, then for each miter jig its plan view, the parts to print and
// the stack sizes to run, and a checklist of operations with the shim each one needs, then the cuts a sander
// can't make. See geometry/jigs/sanderPlan.js for what the numbers mean.

import { PdfDoc, mm, wrapText } from './pdfWriter.js';
import { PAPER } from './paper.js';
import { HOLD, PASS, partsOf, designOf, runsText } from './jigFiles.js';
import { formatLength } from '../geometry/units.js';
import { pieceEnd, endText } from '../geometry/parts/pieces.js';

const INK = '#1a1a1a', MUTED = '#666666', RULE = '#cccccc', BAR = '#e9e4da';

/** plan: planSanding's result. Returns Uint8Array. */
export function jigPdf(plan, { paper = 'letter', unit = 'mm', title = 'Kumiko panel', patternName = (id) => id } = {}) {
  const size = PAPER[paper] ?? PAPER.letter;
  const W = mm(size.w), H = mm(size.h), M = mm(15);
  const pdf = new PdfDoc({ title: `${title} — miter jig plan` });
  const len = (v) => formatLength(v, unit);
  let page = null, y = 0;
  const bottom = H - M - 16;
  const newPage = () => {
    page = pdf.addPage(W, H);
    page.text(M, M, title, { size: 14, bold: true });
    page.text(W - M, M + 2, 'Miter jig plan', { size: 8.5, align: 'right', color: MUTED });
    page.stroke(RULE).lineWidth(0.6).line(M, M + 24, W - M, M + 24);
    y = M + 36;
  };
  const need = (h) => { if (!page || y + h > bottom) newPage(); };
  const line = (text, o = {}) => { for (const t of wrapText(text, W - 2 * M - (o.indent ?? 0), o.size ?? 9.5, !!o.bold)) { need((o.size ?? 9.5) + 4); page.text(M + (o.indent ?? 0), y, t, { size: o.size ?? 9.5, bold: !!o.bold, color: o.color ?? INK }); y += (o.size ?? 9.5) + 4; } };
  const heading = (text) => { need(40); y += 6; page.fill(BAR).rect(M, y, W - 2 * M, 18, { fill: true, stroke: false }); page.text(M + 6, y + 4, text, { size: 11, bold: true }); y += 26; };
    const names = (p) => (p.from ? [...p.from.keys()].map(patternName).join(', ') : '');
  const sanded = plan.pieces.filter((p) => p.status === 'sanded');
  const other = plan.pieces.filter((p) => p.status !== 'sanded' || p.features.length);

  newPage();
  heading('Summary');
  line(`${sanded.reduce((a, p) => a + p.qty, 0)} pieces are shaped in miter jigs: ${plan.jigs.length} jig${plan.jigs.length === 1 ? '' : 's'} (${plan.jigs.map((b) => `${b.id} ${Number(b.phi.toFixed(1))}° × ${len(b.width)}`).join(', ') || 'none'}).`);
  line(`Cut each blank square, ${len(plan.margin)} longer than the finished piece at each end (the blank length is on each piece below). A piece with two cut ends goes through two jigs in turn: the first end, then the second end to length, with the finished first end resting on the stop, so the stop depth is the whole length control. Stack up to the number of strips each run allows, with the cut ends toward the ramp, and hold the jig against the sled's stop.`, { color: MUTED, size: 8.5 });
  line('Shims go between the strips\' backs and the jig\'s stop and shorten the finished piece by their thickness divided by the sine of the angle; a jig with a gap behind the jaw takes shims up to 1 mm.', { color: MUTED, size: 8.5 });
  line('Stock to cut:', { bold: true });
  for (const s of plan.stock) line(`${s.count} blanks of ${len(s.width)} × ${len(s.thickness)}${s.layers ? ' (laminated)' : ''}, ${len(s.length)} of strip in all`, { indent: 10, size: 9 });

  heading('Flow of the stock');
  line('Each piece goes through the jigs listed, in order. A jig is only an angle, strip width, strip depth and stop depth, so it serves every piece that needs that cut; its ID is recessed into each of its parts.', { size: 8.5, color: MUTED });
  for (const st of plan.sets) line(`${st.pieces.map((p) => `${p.id} ×${p.qty}`).join(', ')}:   ${st.route.join('  >  ')}`, { size: 9.5, indent: 6 });

  for (const jig of plan.jigs) {
    need(260);
    heading(`${jig.id} · ${Number(jig.phi.toFixed(1))}° · ${len(jig.width)} wide · ${len(jig.thickness)} deep`);
    const d0 = designOf(jig), dr = d0.drawing;
    // plan view, scaled to fit the page
    const polys = [...dr.floor, dr.wall, dr.stop, dr.jaw, dr.lid, ...dr.strips];
    const pts = polys.flat();
    const x0 = Math.min(...pts.map((q) => q[0])), x1 = Math.max(...pts.map((q) => q[0])), yMin = Math.min(...pts.map((q) => q[1])), yMax = Math.max(...pts.map((q) => q[1]));
    const sc = Math.min(1, (W - 2 * M) / mm(x1 - x0), 190 / mm(yMax - yMin));
    const bh = mm(yMax - yMin) * sc;
    need(bh + 30);
    const ox = M + (W - 2 * M - mm(x1 - x0) * sc) / 2, oy = y + 4;
    const px = (q) => [ox + mm(q[0] - x0) * sc, oy + mm(yMax - q[1]) * sc];
    const draw = (poly, fill, stroke = '#333333') => page.fill(fill).stroke(stroke).lineWidth(0.5).polygon(poly.map(px), { fill: true, stroke: true });
    for (const f of dr.floor) draw(f, '#efece4');
    draw(dr.wall, '#d6cfbf'); draw(dr.stop, '#c9c1ad'); draw(dr.jaw, '#d6cfbf');
    for (const sp of dr.strips) draw(sp, '#e8b86a', '#8a5a10');
    for (const m of dr.mortises) draw(m, '#9cc9a1', '#2f6b3a');
    page.stroke('#cc0000').lineWidth(0.8).line(...px([x0, 0]), ...px([x1, 0]));
    y += bh + 8;
    line(`Plan view${sc < 1 ? ` at ${Math.round(sc * 100)}%` : ' at 1:1'}. Red: the ramp (the jig's working face, square to the sander). Orange: strips. Green: the lid's mortises. Dovetail groove underneath.`, { size: 8, color: MUTED });
    line(`Stop ${len(jig.Dp)} deep square to the ramp (${len(jig.D)} along the strips). Up to ${jig.nMax} strips at a time${d0.gap ? `; the jaw leaves ${len(d0.gap)} for shims` : ''}${d0.spec.mortiseInStop ? "; the lid's pockets run into the stop, which is thickened to " + len(d0.spec.stopThickness) : ''}.`, { size: 9 });
    for (const w of [...jig.warnings, ...d0.warnings]) line(`Warning: ${w}.`, { size: 8.5, color: '#b00020' });
    line(`Used by ${[...new Set(jig.ops.map((o) => o.pieceId))].join(', ')}.`, { size: 9 });
    if (jig.ops.some((o) => o.rests === 'corner' && o.pass === 2)) line('Some strips rest on one corner of their already-cut end (the stop is parallel to this cut, not to the old one): seat each strip firmly against the stop and keep the jaw snug.', { size: 8.5, color: MUTED });
    line('Print:', { bold: true, size: 9 });
    for (const p of partsOf(jig)) line(`${p.label} ×${p.qty}${p.part.note ? ` — ${p.part.note}` : ''}`, { indent: 10, size: 8.5 });
    line(`Runs: ${runsText(jig)}.`, { size: 9 });
    y += 4;
    let last = null;
    for (const op of jig.ops) {
      const k = `${op.pass}|${op.shim}`;
      if (last !== k) { need(34); y += 3; page.text(M, y, op.shim > 0.005 ? `Shim ${len(op.shim)} behind the strips` : 'No shim', { size: 10, bold: true }); page.text(W - M, y + 1, PASS(op), { size: 8, color: MUTED, align: 'right' }); y += 15; last = k; }
      need(14);
      page.checkbox(M + 6, y, 8);
      const pc = plan.pieces.find((p) => p.id === op.pieceId);
      page.text(M + 22, y, `${op.pieceId}  ×${op.qty}`, { size: 9.5, bold: true });
      page.text(W - M, y + 1, `step ${op.stage} of ${pc.ops.length}`, { size: 8, color: MUTED, align: 'right' });
      page.text(M + 110, y, `${HOLD(op)}${op.faces > 1 ? ` — face ${op.face + 1} of ${op.faces} at this end` : ''}`, { size: 9 });
      y += 13;
    }
  }

  heading('Pieces');
  for (const p of plan.pieces) {
    const s = endText(pieceEnd(p.piece, 's')), e = endText(pieceEnd(p.piece, 'e'));
    need(30);
    page.text(M, y, `${p.id}  ×${p.qty}  ${len(p.piece.length)} long × ${len(p.piece.width)} × ${len(p.piece.thickness)}`, { size: 9.5, bold: true }); y += 13;
    line(`${s} / ${e}${p.blank ? ` · blank ${len(p.blank)}` : ''}${p.first ? ` · first end: ${p.first === 's' ? 'start' : 'finish'}` : ''} · ${names(p)}`, { size: 8.5, color: MUTED, indent: 10 });
    if (p.status === 'hand') line(`Not sanded: ${p.reason}.`, { size: 8.5, indent: 10 });
  }

  const feats = other.flatMap((p) => p.features.map((f) => ({ p, f })));
  if (feats.length) {
    heading('Cuts for a saw, file or bending form');
    line('A sander makes flat faces only. These are listed with the numbers a saw guide needs (positions along the piece, from its start; depths from the face named).', { size: 8.5, color: MUTED });
    for (const { p, f } of feats) {
      need(24);
      const base = `${p.id} ×${p.qty}: `;
      if (f.kind === 'lap') line(`${base}groove in the ${f.face} face, ${len(f.depth)} deep, from ${len(Math.max(0, f.x0))} to ${len(f.x1)} along${f.walls.length ? `; walls at ${f.walls.map((w) => `${Number(w.phi.toFixed(1))}° (crossing the centreline at ${len(w.x)})`).join(' and ')}` : ''}${f.partial ? '; does not run the full width' : ''}.`, { size: 9, indent: 10 });
      else if (f.kind === 'notch') line(`${base}V-notch in the ${f.side === 'R' ? 'right' : 'left'} side at ${len(f.x)}, ${Number(f.angle.toFixed(1))}° included, opening ${len(f.open)} at the edge, apex ${len(f.reach)} in.`, { size: 9, indent: 10 });
      else if (f.kind === 'vNotchEnd') line(`${base}V-notch end (${f.end === 's' ? 'start' : 'finish'}): ${Number(f.angle.toFixed(1))}° faces, ${len(f.depth)} deep across the ${len(f.open)} width. Make it first; its two corners are what the stop later touches.`, { size: 9, indent: 10 });
      else if (f.kind === 'curved') line(`${base}bent strip: cut straight to its length, bend, then trim the ends to the angles in the parts list.`, { size: 9, indent: 10 });
    }
  }
  const total = pdf.pages.length;
  pdf.pages.forEach((pg, i) => pg.text(W / 2, H - M + 4, `Page ${i + 1} of ${total}`, { size: 8, align: 'center', color: MUTED }));
  return pdf.build();
}
