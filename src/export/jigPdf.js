// The sanding plan as a printable PDF: a summary, then for each miter jig its plan view, the parts to print and
// the stack sizes to run, and a checklist of operations with the shim each one needs, then the cuts a sander
// can't make. See geometry/jigs/sanderPlan.js for what the numbers mean.

import { PdfDoc, mm, wrapText } from './pdfWriter.js';
import { PAPER } from './paper.js';
import { HOLD, PASS, partsOf, designOf, runsText } from './jigFiles.js';
import { formatLength } from '../geometry/units.js';
import { pieceEnd, endText } from '../geometry/parts/pieces.js';
import { notchPrintGroups, setupTitle, where } from './notchFiles.js';
import { GAUGE_LEN } from '../geometry/jigs/notchJig.js';
import { drawNotchSection, drawLapPlan } from './jigDiagrams.js';
import { lapTitle, lapWhere, lapPrintGroups, laminatePrintGroups } from './shopFiles.js';

const DIAGRAMS_ALL = 24; // a drawing for every notch or lap setup up to this many; beyond it, one example per carrier
const INK = '#1a1a1a', MUTED = '#666666', RULE = '#cccccc', BAR = '#e9e4da';

/** plan: planSanding's result. Returns Uint8Array. */
export function jigPdf(plan, { paper = 'letter', unit = 'mm', title = 'Kumiko panel', patternName = (id) => id } = {}) {
  const size = PAPER[paper] ?? PAPER.letter;
  const W = mm(size.w), H = mm(size.h), M = mm(15);
  const pdf = new PdfDoc({ title: `${title} — miter, notch and lap jig plan` });
  const len = (v) => formatLength(v, unit);
  let page = null, y = 0;
  const bottom = H - M - 16;
  const newPage = () => {
    page = pdf.addPage(W, H);
    page.text(M, M, title, { size: 14, bold: true });
    page.text(W - M, M + 2, 'Miter, notch and lap jig plan', { size: 8.5, align: 'right', color: MUTED });
    page.stroke(RULE).lineWidth(0.6).line(M, M + 24, W - M, M + 24);
    y = M + 36;
  };
  const need = (h) => { if (!page || y + h > bottom) newPage(); };
  const line = (text, o = {}) => { for (const t of wrapText(text, W - 2 * M - (o.indent ?? 0), o.size ?? 9.5, !!o.bold)) { need((o.size ?? 9.5) + 4); page.text(M + (o.indent ?? 0), y, t, { size: o.size ?? 9.5, bold: !!o.bold, color: o.color ?? INK }); y += (o.size ?? 9.5) + 4; } };
  const heading = (text) => { need(40); y += 6; page.fill(BAR).rect(M, y, W - 2 * M, 18, { fill: true, stroke: false }); page.text(M + 6, y + 4, text, { size: 11, bold: true }); y += 26; };
    const names = (p) => (p.from ? [...p.from.keys()].map(patternName).join(', ') : '');
  const sanded = plan.pieces.filter((p) => p.status === 'sanded');
  const notched = plan.pieces.filter((p) => p.status === 'notched');
  const other = plan.pieces.filter((p) => (p.status !== 'sanded' && p.status !== 'notched') || p.features.some((f) => !f.byNotch && !f.byLap));
  const N = plan.notch;

  newPage();
  heading('Summary');
  line(`${sanded.reduce((a, p) => a + p.qty, 0)} pieces are shaped in miter jigs: ${plan.jigs.length} jig${plan.jigs.length === 1 ? '' : 's'} (${plan.jigs.map((b) => `${b.id} ${Number(b.phi.toFixed(1))}° × ${len(b.width)}`).join(', ') || 'none'}).`);
  line(`Cut each blank square, ${len(plan.margin)} longer than the finished piece at each end (the blank length is on each piece below). A piece with two cut ends goes through two jigs in turn: the first end, then the second end to length, with the finished first end resting on the stop, so the stop depth is the whole length control. Stack up to the number of strips each run allows, with the cut ends toward the ramp, and hold the jig against the sled's stop.`, { color: MUTED, size: 8.5 });
  line('Shims go between the strips\' backs and the jig\'s stop and shorten the finished piece by their thickness divided by the sine of the angle; a jig with a gap behind the jaw takes shims up to 1 mm.', { color: MUTED, size: 8.5 });
  if (N?.setups.length) line(`${N.setups.reduce((a, x) => a + x.count, 0)} notch cuts are made in ${N.carriers.length} router carrier${N.carriers.length === 1 ? '' : 's'}${N.wedges.length ? ` with ${N.wedges.length} abrasive wedge${N.wedges.length === 1 ? '' : 's'}` : ''}${notched.length ? `; ${notched.reduce((a, p) => a + p.qty, 0)} pieces are notched at both ends and need no sanding` : ''}. A strip's notches are made before its miters.`);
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
      page.text(W - M, y + 1, `step ${op.step} of ${pc.steps.length}`, { size: 8, color: MUTED, align: 'right' });
      page.text(M + 110, y, `${HOLD(op)}${op.faces > 1 ? ` — face ${op.face + 1} of ${op.faces} at this end` : ''}`, { size: 9 });
      y += 13;
    }
  }


  if (N?.setups.length) {
    heading('V-notches: router carriers');
    const S = N.settings;
    line('Strips stand in a carrier in a row with the face to be notched flush with its top. A plunge router with a V-bit, its base on the carrier and its fence bar against a gauge block, travels along the row and cuts a groove through every strip, in passes. Where the notch is wider than the bit, a wedge of the notch\'s own angle wrapped in plain sandpaper is slid along the groove until the flanks are flush.', { size: 8.5, color: MUTED });
    line(`Assumed: bit center ${len(S.routerOffset)} from the face of your fence bar (measure yours), passes of at most ${len(S.passDepth)}, sandpaper ${len(S.paperThickness)} thick. Push the strips against the datum wall (the near side wall, at the carrier's fixed end).`, { size: 8.5, color: MUTED });
    for (const c of N.carriers) {
      need(200);
      heading(`${c.id} · ${len(c.Ylen)} channel · ${len(c.t)} strips · up to ${c.nMax} + ${c.scrap} scrap each end · ${c.Dc} mm deep`);
      const dr = c.design.drawing, pts = [dr.outer, dr.channel, dr.jaw, ...dr.strips].flat();
      const x0 = Math.min(...pts.map((q) => q[0])), x1 = Math.max(...pts.map((q) => q[0])), yMin = Math.min(...pts.map((q) => q[1])), yMax = Math.max(...pts.map((q) => q[1]));
      const sc = Math.min(1, (W - 2 * M) / mm(x1 - x0), 120 / mm(yMax - yMin));
      const bh = mm(yMax - yMin) * sc;
      need(bh + 30);
      const ox = M + (W - 2 * M - mm(x1 - x0) * sc) / 2, oy = y + 4;
      const px = (q) => [ox + mm(q[0] - x0) * sc, oy + mm(yMax - q[1]) * sc];
      const draw = (poly, fill, stroke = '#333333') => page.fill(fill).stroke(stroke).lineWidth(0.5).polygon(poly.map(px), { fill: true, stroke: true });
      draw(dr.outer, '#d6cfbf'); draw(dr.channel, '#efece4');
      for (const sp of dr.strips) draw(sp, '#e8b86a', '#8a5a10');
      draw(dr.jaw, '#c9c1ad');
      page.stroke('#2f6b3a').lineWidth(1.2).line(...px(dr.screw[0]), ...px(dr.screw[1]));
      page.text(...px([x0, yMin - 0.1]).map((v, i) => (i ? v + 3 : v)), 'datum wall (y = 0)', { size: 7, color: MUTED });
      y += bh + 14;
      line(`Plan view${sc < 1 ? ` at ${Math.round(sc * 100)}%` : ' at 1:1'}. Orange: strips (butt against the fixed end at the left). Gray: the jaw; green: the M3 screw through the right-hand wall (its nut drops into the slot from above).`, { size: 8, color: MUTED });
      line(`Screw: M3×${c.design.screwLength} mm and a nut. Print:`, { size: 9 });
      for (const g of notchPrintGroups(plan).filter((g) => g.group === c.id)) for (const it of g.items) line(`${it.label} ×${it.qty} — ${it.part.note}`, { indent: 10, size: 8.5 });
      for (const w of c.warnings) line(`Warning: ${w}`, { size: 8.5, color: '#b00020' });
      y += 4;
      for (const st of c.setups) {
        need(60);
        y += 3;
        page.text(M, y, setupTitle(st), { size: 10, bold: true }); y += 14;
        if (N.setups.length <= DIAGRAMS_ALL || st === c.setups[0]) {
          need(170); y += drawNotchSection(page, st, c, S.routerOffset, M, y, W - 2 * M, 150, len) + 2;
          line(`Section across the carrier, looking along the router's travel: the strips (orange) stand with their face flush with the carrier's top, the V-bit cuts the groove ${len(st.D)} deep ${len(st.yPos)} from the datum wall, and the router's base rests on the carrier with its fence bar against ${st.gauge ? `gauge ${st.gauge}` : 'the wall'}.${N.setups.length > DIAGRAMS_ALL ? ' The other setups of this carrier look the same with their own numbers.' : ''}`, { size: 8, color: MUTED });
        }
        line(`${st.count} strips in ${st.runs} run${st.runs === 1 ? '' : 's'} of up to ${c.nMax}${st.filler ? ` (fill the last run's ${st.filler} empty place${st.filler === 1 ? '' : 's'} with scrap strips)` : ''}. Strips stand ${len(st.h)} tall${st.riser ? ` on riser ${st.riser.id} (${len(st.riser.hr)})` : ' on the floor'}, notch face up and flush with the top; bit center ${len(st.yPos)} from the datum wall.`, { size: 9, indent: 10 });
        line(st.gauge ? `Fence: gauge ${st.gauge} (${len(st.G)} thick) between the fence bar and the ${st.fence === 'datum' ? 'datum-side' : 'far'} wall. ${st.bit}° V-bit, plunge in passes to ${st.passes.map((d) => len(d)).join(', ')}.` : 'Fence: no gauge possible with this router offset.', { size: 9, indent: 10 });
        if (st.wedge) line(`Then wedge ${st.wedge}: slide it along the groove, wing pressed on the carrier, until the sandpaper stops cutting.`, { size: 9, indent: 10 });
        for (const w of st.warnings.filter((w) => !w.startsWith('The wedge core'))) line(`Warning: ${w}`, { size: 8.5, color: '#b00020', indent: 10 });
        for (const o of st.ops) { need(14); page.checkbox(M + 16, y, 8); page.text(M + 32, y, `${o.pieceId}  ×${o.qty}`, { size: 9.5, bold: true }); page.text(M + 120, y, `${where(o)}`, { size: 9 }); page.text(W - M, y + 1, `step ${o.step} of ${o.piece.steps.length}`, { size: 8, color: MUTED, align: 'right' }); y += 13; }
      }
    }
    if (N.gauges.length) { heading('Fence gauges'); line(N.gauges.map((g) => `${g.id}: ${len(g.G)} thick, ${len(g.H)} tall`).join('    '), { size: 9.5 }); line(`Each is a ${len(GAUGE_LEN)} long block as tall as its carrier, so the router's base rides on carrier and gauge together; its ID is recessed into its large face. Low infill is fine.`, { size: 8.5, color: MUTED }); }
    if (N.wedges.length) {
      heading('Abrasive wedges');
      line('Cut the sandpaper to the size shown, cut side out. Lay it over the V, run each end straight up into its slot (the flanks of the V end exactly at the corners of the slots, so the paper is taut and supported), and press the key in behind it. Slide the wedge along the groove with its wing resting flat on the strips and carrier.', { size: 8.5, color: MUTED });
      for (const w of N.wedges) {
        const d = w.design;
        need(110);
        page.text(M, y, `${w.id} · ${Number(w.alpha.toFixed(1))}° · ${len(w.D)} deep`, { size: 10, bold: true }); y += 14;
        const sc = 5, ox = M + 150, oy = y + 52;
        for (const poly of d.section) page.fill('#d6cfbf').stroke('#333333').lineWidth(0.5).polygon(poly.map((q) => [ox + mm(q[0]) * sc, oy - mm(q[1]) * sc]), { fill: true, stroke: true });
        page.stroke('#cc0000').lineWidth(0.6).line(ox - mm(d.half) * sc, oy, ox + mm(d.half) * sc, oy);
        page.text(ox + mm(d.half) * sc + 8, oy - 4, 'strips\' top face', { size: 7, color: MUTED });
        y += 74;
        line(`Sandpaper ${len(d.paper.width)} × ${len(d.paper.length)}. Core protrudes ${len(d.protrusion)} below the plane the wing rests on (section at 5:1). Print the wedge standing on its end, and ${d.parts.key.qty} keys lying down.`, { size: 9 });
        for (const wn of d.warnings) line(`Warning: ${wn}`, { size: 8.5, color: '#b00020' });
      }
    }
  }

  const LP = plan.lap, LM = plan.laminate;
  if (LM?.stocks.length) {
    heading('Laminated stock');
    line(`Layers lie side by side across the strip. A layer thinner than ${len(LM.settings.ripMin)} is ripped at ${len(LM.settings.ripMin)} and planed down after it is glued: the stack lies flat in a planing carrier, standing out of its top by the excess, and a plunge router with a large straight or surfacing bit (19–25 mm), base on the carrier and support boards, planes it flush, set ${len(LM.settings.skim)} above the carrier's top for a sanding block to finish. Work across the channel in overlapping passes; nothing is gauged.`, { size: 8.5, color: MUTED });
    for (const st of LM.stocks) {
      need(80);
      page.text(M, y, `${st.id} · ${st.layers.map((l) => len(l.width)).join(' + ')} · ${len(st.t)} deep · ${st.procedure} · ${st.count} strips`, { size: 10, bold: true }); y += 14;
      line(`Rip: ${st.layers.map((l, i) => `${i + 1}: ${len(st.rip[i])}${st.excess[i] > 0 ? ` (plane off ${len(st.excess[i])})` : ''}`).join('   ')}`, { size: 9, indent: 10 });
      let n = 0;
      for (const g of st.stages) {
        n++;
        if (g.type === 'cut') line(`${n}. Cut the stack to the blank lengths (${st.lengths.map((q) => `${q.id} ${len(q.blank)} ×${q.qty}`).join(', ')}).`, { size: 9, indent: 10 });
        else if (g.type === 'glue') line(`${n}. Glue layer ${g.layer + 1} onto the ${g.side === 'L' ? 'first' : 'second'} side (${len(g.stackBefore)} → ${len(g.stackAfter)})${g.onBlanks ? `, layer cut to the same length, in ${[...g.jig.keys()].map((c) => c.id).join(' / ')}` : ' on long stock with clamps'}.`, { size: 9, indent: 10 });
        else line(`${n}. Plane the ${g.side === 'L' ? 'first' : 'second'} side from ${len(g.from)} to ${len(g.to)} in ${[...g.jig.keys()].map((c) => c.id).join(' / ')}: ${g.passes.length} pass${g.passes.length === 1 ? '' : 'es'}, router base shimmed ${g.passes.map((p) => len(p)).join(' then ')} above the carrier.`, { size: 9, indent: 10 });
      }
      y += 4;
    }
    for (const g of laminatePrintGroups(plan)) { need(30); line(g.title, { size: 9, bold: true }); for (const it of g.items) line(`${it.label} ×${it.qty} — ${it.part.note}`, { indent: 10, size: 8.5 }); }
  }
  if (LP?.setups.length) {
    heading('Lap joints: router carriers');
    line('Strips lie flat in a carrier in a row, the face to be cut flush with its top. A straight bit in a plunge router, its base on the carrier and on support boards at both sides and its fence bar against a tilt gauge, travels along the row and cuts the groove through every strip, in shallow passes. A groove that crosses the strip at an angle is cut by the tilt gauge (the router follows the groove) and the stair (it staggers the strips to match): rest each strip\'s end on its step. The far stair (F) stands against the strips\' far ends and is pushed by its own M3 screw through the far wall, so the strips stay put; every strip in a run, scrap and filler too, is cut to the same length.', { size: 8.5, color: MUTED });
    line(`Assumed: bit center ${len(LP.settings.routerOffset)} from the face of your fence bar (measure yours). Order for each piece: mid-strip laps, mid-strip V-notches, end V-notches, miters, end laps.`, { size: 8.5, color: MUTED });
    for (const c of LP.carriers) {
      need(120);
      heading(`${c.id} · ${len(c.Ylen)} channel · ${len(c.w)} strips · up to ${c.nMax} + ${c.scrap} scrap each end · ${len(c.Dc)} deep`);
      line(`Jaw screw: M3×${c.design.screwLength} mm and a nut; far screw: see each setup. Print:`, { size: 9 });
      for (const g of lapPrintGroups(plan).filter((g) => g.group === c.id)) for (const it of g.items) line(`${it.label} ×${it.qty} — ${it.part.note}`, { indent: 10, size: 8.5 });
      for (const w of c.warnings) line(`Warning: ${w}`, { size: 8.5, color: '#b00020' });
      for (const st of c.setups) {
        need(70); y += 3;
        page.text(M, y, lapTitle(st), { size: 10, bold: true }); y += 14;
        if (LP.setups.length <= DIAGRAMS_ALL || st === c.setups[0]) {
          need(190); y += drawLapPlan(page, st, c, LP, M, y, W - 2 * M, 170, len) + 2;
          line(`Plan view of this setup, datum wall at the bottom. Green: the stair at the datum end and the far stair at the other end (pushed by the green M3 screw through the far wall). Orange: your strips; pale: scrap and filler; pink: the groove; dashed red: the bit's line; blue: the tilt gauge (only its first 22 mm is drawn; it is as thick as its label says), with the fence bar the router base rides along on its far face.${LP.setups.length > DIAGRAMS_ALL ? ' The other setups of this carrier look the same with their own angles.' : ''}`, { size: 8, color: MUTED });
        }
        line(`${st.count} strips in ${st.runs} run${st.runs === 1 ? '' : 's'} of up to ${c.nMax}${st.filler ? ` (fill the last run's ${st.filler} empty place${st.filler === 1 ? '' : 's'} with scrap strips)` : ''}. Stair ${st.stair}, far stair ${st.stair}F with an M3×${st.farScrew.length} screw. Cut every strip, scrap and filler to ${len(st.len)}. Strips lie ${len(st.drop)} below the carrier's top; plunge to ${len(st.drop)} + ${st.dPasses.map((d) => len(d)).join(', ')} in passes.`, { size: 9, indent: 10 });
        st.passes.forEach((p, i) => line(`${st.passes.length > 1 ? `Pass ${i + 1} of ${st.passes.length}: ` : ''}${p.gauge ? `tilt gauge ${p.gauge} (${len(p.gS)} thick at the start of the row, ${len(p.gE)} at the far end) against the ${p.side === 'datum' ? 'datum-side' : 'far'} wall.` : 'no gauge position works with your router offset.'} Groove line ${len(p.a)} from the stair.`, { size: 9, indent: 10 }));
        for (const w of st.warnings) line(`Warning: ${w}`, { size: 8.5, color: '#b00020', indent: 10 });
        for (const o of st.ops) { need(14); page.checkbox(M + 16, y, 8); page.text(M + 32, y, `${o.pieceId}  ×${o.qty}`, { size: 9.5, bold: true }); page.text(M + 120, y, lapWhere(o), { size: 9 }); page.text(W - M, y + 1, `step ${o.step} of ${o.piece.steps.length}`, { size: 8.5, align: 'right', color: MUTED }); y += 14; }
      }
    }
    if (LP.gauges.length) { heading('Tilt gauges'); line(LP.gauges.map((g) => `${g.id}: ${len(g.gS)} to ${len(g.gE)} thick over ${len(g.len)}, ${len(g.H)} tall`).join('    '), { size: 9.5 }); }
    if (LP.skipped.length) { const by = new Map(); for (const o of LP.skipped) by.set(o.reason, (by.get(o.reason) ?? 0) + o.qty); line('Not routed (by hand or the table-saw sled): ' + [...by].map(([r, n]) => `${n} × ${r}`).join('; ') + '.', { size: 8.5, color: '#b00020' }); }
  }

  heading('Pieces');
  for (const p of plan.pieces) {
    const s = endText(pieceEnd(p.piece, 's')), e = endText(pieceEnd(p.piece, 'e'));
    need(30);
    page.text(M, y, `${p.id}  ×${p.qty}  ${len(p.piece.length)} long × ${len(p.piece.width)} × ${len(p.piece.thickness)}`, { size: 9.5, bold: true }); y += 13;
    line(`${s} / ${e}${p.blank ? ` · blank ${len(p.blank)}` : ''}${p.first ? ` · first end: ${p.first === 's' ? 'start' : 'finish'}` : ''} · ${names(p)}`, { size: 8.5, color: MUTED, indent: 10 });
    if (p.status === 'hand') line(`Not sanded: ${p.reason}.`, { size: 8.5, indent: 10 });
    if (p.status === 'notched') line('Crosscut to length and V-notched at both ends: no sanding.', { size: 8.5, indent: 10 });
    for (const w of p.notchWarnings ?? []) line(`Notch by hand: ${w}.`, { size: 8.5, indent: 10, color: '#b00020' });
  }

  const feats = other.flatMap((p) => p.features.filter((f) => !f.byNotch && !f.byLap).map((f) => ({ p, f })));
  if (feats.length) {
    heading('Cuts for a saw, file or bending form');
    line('A sander makes flat faces only. These are listed with the numbers a saw guide needs (positions along the piece, from its start; depths from the face named).', { size: 8.5, color: MUTED });
    for (const { p, f } of feats) {
      need(24);
      const base = `${p.id} ×${p.qty}: `;
      if (f.kind === 'lap') line(`${base}groove in the ${f.face} face, ${len(f.depth)} deep, from ${len(Math.max(0, f.x0))} to ${len(f.x1)} along${f.walls.length ? `; walls at ${f.walls.map((w) => `${Number(w.phi.toFixed(1))}° (crossing the centerline at ${len(w.x)})`).join(' and ')}` : ''}${f.partial ? '; does not run the full width' : ''}.`, { size: 9, indent: 10 });
      else if (f.kind === 'notch') line(`${base}V-notch in the ${f.side === 'R' ? 'right' : 'left'} side at ${len(f.x)}, ${Number(f.angle.toFixed(1))}° included, opening ${len(f.open)} at the edge, apex ${len(f.reach)} in.`, { size: 9, indent: 10 });
      else if (f.kind === 'vNotchEnd') line(`${base}V-notch end (${f.end === 's' ? 'start' : 'finish'}): ${Number(f.angle.toFixed(1))}° faces, ${len(f.depth)} deep across the ${len(f.open)} width. Make it first; its two corners are what the stop later touches.`, { size: 9, indent: 10 });
      else if (f.kind === 'curved') line(`${base}bent strip: cut straight to its length, bend, then trim the ends to the angles in the parts list.`, { size: 9, indent: 10 });
    }
  }
  const total = pdf.pages.length;
  pdf.pages.forEach((pg, i) => pg.text(W / 2, H - M + 4, `Page ${i + 1} of ${total}`, { size: 8, align: 'center', color: MUTED }));
  return pdf.build();
}
