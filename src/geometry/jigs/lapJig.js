// The parts that turn the notch carrier (notchJig.js) into a LAP carrier: strips lie flat in the channel, side by side
// (X = the row, one strip's width per place), lengthwise along Y, their top face flush with the carrier's top. A straight
// bit in a plunge router travels along a fence and cuts the groove across the whole row at once.
//
//   STAIR   a block against the channel's datum wall, one step per place. Each strip's end rests on its step, so the
//           strips are staggered by the groove's slope: every strip sits the same distance from the groove, whatever the
//           angle at which the groove crosses it.
//   FAR STAIR  its mirror image at the other end of the strips, a block with a flat back and one step per place that an M3
//           screw through the far wall pushes against the strips' far ends, so they stay firmly on the stair. Its steps are the
//           complement of the stair's (thickness_k = total - s_k + back), so it fits strips of any one length: the pair makes a
//           band of constant width, and only the screw's reach changes with the strips' length.
//   TILT GAUGE  a wedge between the router's fence bar and the carrier's wall. Its fence face is tilted like the groove, so
//           the router travels along the groove's own line.
// Millimetres. The plan is in lapPlan.js.

import { CARRIER } from './notchJig.js';
import { GLYPH, clipLin, polyArea } from './miterJig.js';

const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const r2 = (v) => Math.round(v * 100) / 100;
const REC = 0.6;
const list = () => { const l = []; l.add = (poly, z0, z1) => { if (poly && poly.length >= 3 && polyArea(poly) > 1e-4 && z1 - z0 > 1e-6) l.push({ poly, z0, z1 }); }; return l; };
void clipLin;

const runs = (text) => {
  const out = [];
  for (let row = 0; row < 5; row++) {
    let run = null;
    for (let ci = 0; ci < text.length; ci++) {
      const g = GLYPH[text[ci]];
      for (let col = 0; col < 4; col++) {
        const on = col < 3 && g[row * 3 + col] === '1', i = ci * 4 + col;
        if (on) { if (!run) run = { i0: i, i1: i + 1, row }; else run.i1 = i + 1; } else if (run) { out.push(run); run = null; }
      }
    }
    if (run) out.push(run);
  }
  return out;
};
const okText = (t) => t.length > 0 && [...t].every((c) => GLYPH[c]);

export const FAR_BACK = 4; // the far stair's thickness behind its thinnest step

/** Steps for places 0..places-1 of pitch w: step k stands s_k out from the datum wall, s_k = (k, or places-1-k when the slope is negative) · w · |m|. Height hs. */
export function designStair({ places, w, m, hs, label }) {
  const text = (label ?? '').toUpperCase();
  const steps = [];
  for (let k = 0; k < places; k++) steps.push((m >= 0 ? k : places - 1 - k) * w * Math.abs(m));
  let pieces = list();
  steps.forEach((s, k) => pieces.add(rect(k * w, 0, (k + 1) * w, s), 0, hs));
  const warnings = [];
  if (hs < 1.2) warnings.push(`The stair is only ${r2(hs)} mm tall, so each strip rests on a very thin edge: hold the strips against it while you tighten the jaw.`);
  // a label on the top of the last step (the tallest) if it is large enough
  const sMax = Math.max(...steps), kk = steps.indexOf(sMax);
  void kk; void text; void okText; void REC;
  return {
    steps, hs, total: sMax, warnings,
    part: { id: 'stair', label: 'Stair', pieces, flip: false, note: `${places} steps ${r2(w)} wide, rising ${r2(Math.abs(m) * w)} mm per step${m < 0 ? ' toward the start of the row (mirror image)' : ' toward the jaw'}, ${r2(hs)} mm tall. Sits against the datum wall, steps toward the strips, under the jaw's pressure.` },
  };
}

/**
 * The far stair: flat back (Y = 0, against the far screw's tip), steps toward the strips. Place k is (total - s_k + FAR_BACK) thick, where s_k is
 * the near stair's step for that place, so strips of one length, resting on the near stair, all touch it. Height hs, as the stair.
 */
export function designFarStair({ places, w, m, hs }) {
  const steps = [];
  for (let k = 0; k < places; k++) steps.push((m >= 0 ? k : places - 1 - k) * w * Math.abs(m));
  const total = Math.max(...steps);
  const thick = steps.map((s) => total - s + FAR_BACK);
  const pieces = list();
  thick.forEach((th, k) => pieces.add(rect(k * w, 0, (k + 1) * w, th), 0, hs));
  return { thick, hs, total, part: { id: 'farstair', label: 'Far stair', pieces, flip: false, note: `${places} steps ${r2(w)} wide, ${r2(FAR_BACK)} to ${r2(total + FAR_BACK)} mm thick, ${r2(hs)} mm tall. Flat back to the far screw, steps toward the strips' far ends (the stair's mirror image: its thickest step is opposite the stair's thinnest).` } };
}

/**
 * The tilt gauge: a trapezoid, length len along the router's travel, thickness gS at the start (X = 0) and gE at the end, H tall.
 * Its short side stands against the carrier's wall; the fence bar runs along the tilted face.
 */
export function designTiltGauge({ gS, gE, len, H, label, relief = null }) {
  const text = (label ?? '').toUpperCase();
  let pieces = list();
  const trap = [[0, 0], [len, 0], [len, gE], [0, gS]];
  if (relief) { // a pocket in the wall face for the far screw's head (the gauge stands against the wall that carries that screw)
    const { x, w: pw = 8, d = 3 } = relief, xa = x - pw / 2, xb = x + pw / 2;
    pieces.add(clipLin(trap, 1, 0, xa), 0, H); pieces.add(clipLin(trap, -1, 0, -xb), 0, H);
    pieces.add(clipLin(clipLin(clipLin(trap, -1, 0, -xa), 1, 0, xb), 0, -1, -d), 0, H);
  } else pieces.add(trap, 0, H);
  const gm = Math.min(gS, gE);
  let labelled = false;
  if (okText(text)) { // recess the ID into the wall side (the straight face), 0.6 mm
    const px = [0.9, 0.8, 0.7, 0.6].find((v) => (4 * text.length - 1) * v <= len - 4 && 5 * v <= H - 2);
    if (px) {
      const out = list();
      const L0 = (4 * text.length - 1) * px, x0 = len / 2 - L0 / 2, z0 = H / 2 - 2.5 * px;
      const cuts = runs(text).map((r) => ({ x0: x0 + r.i0 * px, x1: x0 + r.i1 * px, z0: z0 + (4 - r.row) * px, z1: z0 + (5 - r.row) * px }));
      for (const pc of pieces) {
        // split the single prism in z/x slabs around the cuts: keep it simple, one pass per cut box via clipping
        let cur = [pc];
        for (const c of cuts) {
          const next = [];
          for (const q of cur) {
            if (!(q.z1 > c.z0 && q.z0 < c.z1)) { next.push(q); continue; }
            const za = Math.max(q.z0, c.z0), zb = Math.min(q.z1, c.z1);
            if (za > q.z0) next.push({ poly: q.poly, z0: q.z0, z1: za });
            if (zb < q.z1) next.push({ poly: q.poly, z0: zb, z1: q.z1 });
            const lo = clipLin(q.poly, 1, 0, c.x0), hi = clipLin(q.poly, -1, 0, -c.x1);
            const mid = clipLin(clipLin(q.poly, -1, 0, -c.x0), 1, 0, c.x1);
            if (lo.length >= 3) next.push({ poly: lo, z0: za, z1: zb });
            if (hi.length >= 3) next.push({ poly: hi, z0: za, z1: zb });
            const m2 = clipLin(mid, 0, -1, -REC); // the part of the middle deeper than the recess stays
            if (m2.length >= 3) next.push({ poly: m2, z0: za, z1: zb });
          }
          cur = next;
        }
        for (const q of cur) out.add(q.poly, q.z0, q.z1);
      }
      pieces = out; labelled = true;
    }
  }
  return { part: { id: 'tiltgauge', label: 'Tilt gauge', pieces, flip: false, note: `${r2(len)} mm long, ${r2(H)} mm tall, ${r2(gS)} thick at the start of the row and ${r2(gE)} at the far end. Straight face against the carrier's wall (start of the row on the same side as the carrier's fixed end), fence bar on the tilted face. Low infill is fine.${relief ? ' It has a pocket in its straight face for the far screw\'s head: line it up with that screw.' : ''}` }, labelled, thinnest: gm };
}

export { CARRIER };
