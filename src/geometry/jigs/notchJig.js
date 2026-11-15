// The parts of the V-notch system, as stacked convex plan pieces ({ poly, z0, z1 }) for solidMesh.js. Millimetres.
//
//   CARRIER   a block with a channel that holds a row of strips on end (or on edge), their notch face flush with the
//             carrier's top. A screw pushes a jaw against the row. The router rides on the carrier's top (and on
//             support boards you put beside it), a V-bit plunges into the strips and travels along the row.
//     frame:  X along the row (strips' thickness), Y across the channel (the V's own width direction), Z up.
//   RISER     a block under the strips that brings a short strip up to the top.
//   GAUGE     a block between the router's fence bar and the carrier; its thickness puts the bit where the notch goes.
//   WEDGE     a V of the notch's own angle, wrapped in sandpaper, slid along the groove to widen what the bit cut.
//   KEY       a thin bar that wedges the sandpaper's end into a slot of the wedge.

import { GLYPH, clipLin, polyArea } from './miterJig.js';

const REC = 0.6;
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const r2 = (v) => Math.round(v * 100) / 100;
const list = () => { const l = []; l.add = (poly, z0, z1) => { if (poly && poly.length >= 3 && polyArea(poly) > 1e-4 && z1 - z0 > 1e-6) l.push({ poly, z0, z1 }); }; return l; };

function carve(pieces, bx) { // the box taken out of every piece it meets
  const next = list();
  for (const pc of pieces) {
    const xs = pc.poly.map((q) => q[0]), ys = pc.poly.map((q) => q[1]);
    const hit = pc.z1 > bx.z0 + 1e-9 && pc.z0 < bx.z1 - 1e-9 && Math.max(...xs) > bx.x0 && Math.min(...xs) < bx.x1 && Math.max(...ys) > bx.y0 && Math.min(...ys) < bx.y1;
    if (!hit) { next.add(pc.poly, pc.z0, pc.z1); continue; }
    const za = Math.max(pc.z0, bx.z0), zb = Math.min(pc.z1, bx.z1);
    next.add(pc.poly, pc.z0, za); next.add(pc.poly, zb, pc.z1);
    next.add(clipLin(pc.poly, 1, 0, bx.x0), za, zb); next.add(clipLin(pc.poly, -1, 0, -bx.x1), za, zb);
    const mid = clipLin(clipLin(pc.poly, -1, 0, -bx.x0), 1, 0, bx.x1);
    next.add(clipLin(mid, 0, 1, bx.y0), za, zb); next.add(clipLin(mid, 0, -1, -bx.y1), za, zb);
  }
  return next;
}

function glyphRuns(text) {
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
}
const labelLen = (text, px) => (4 * text.length - 1) * px;
const okText = (text) => text.length > 0 && [...text].every((ch) => GLYPH[ch]);

/** Recess `text` (0.6 mm) into pieces. room = length available along the text, high = height available; map(px, run) → the box of one run. Returns { pieces, px } (px null if it does not fit). */
function engrave(pieces, text, room, high, map) {
  const px = okText(text) ? [0.9, 0.8, 0.7, 0.6].find((v) => labelLen(text, v) <= room && 5 * v <= high) : null;
  if (!px) return { pieces, px: null };
  let out = pieces;
  for (const run of glyphRuns(text)) out = carve(out, map(px, run));
  return { pieces: out, px };
}

export const CARRIER = { wall: 6, floor: 3, jaw: 6, travel: 4, far: 8, clear: 0.3, screw: 'M3' };
const FAR_HEAD = 3.2, FAR_NUT0 = 1.2; // the far screw's counterbore depth (M3 cap head 3 mm), and where its nut slot starts, measured from the channel's far face

/**
 * A carrier for strips whose channel dimension is Ylen, row thickness t, channel depth Dc, holding up to nMax strips, with `scrap` scrap strips at each end of the row for the bit to enter and leave in (so it never touches the carrier).
 * With farScrew, the wall on the far side (Y) is as thick as the screw wall and carries a second M3 screw, along the channel,
 * which pushes a far stair against the strips' far ends (see lapJig.js). Its head sits in a counterbore, flush with the wall.
 * Returns { id, Cx, Cy, H, body, jaw (parts), Wx, Wy (outer size), screwLength, farWall, farScrew, drawing, warnings }
 */
export function designCarrier({ Ylen, t, Dc, nMax, scrap = 0, label, farScrew = false }) {
  const { wall, floor: fl, jaw: jawT, travel, far, clear } = CARRIER;
  const farY = farScrew ? far : wall; // thickness of the wall on the far side
  const places = nMax + 2 * scrap, Cy = Ylen + clear, Cx = places * t + jawT + travel, H = fl + Dc, ym = Cy / 2, zax = H - 5;
  const warnings = [];
  let body = list();
  body.add(rect(-wall, -wall, Cx + far, Cy + farY), 0, fl);
  body.add(rect(-wall, -wall, Cx, 0), fl, H); // wall on the datum side
  body.add(rect(-wall, Cy, Cx, Cy + farY), fl, H); // wall on the other side
  body.add(rect(-wall, 0, 0, Cy), fl, H); // fixed end wall: the row butts against it
  body.add(rect(Cx, -wall, Cx + far, Cy + farY), fl, H); // wall that carries the screw
  body = carve(body, { x0: Cx - 1, x1: Cx + far + 1, y0: ym - 1.6, y1: ym + 1.6, z0: zax - 1.6, z1: zax + 1.6 }); // clearance hole for the screw
  body = carve(body, { x0: Cx + 2.5, x1: Cx + 5.2, y0: ym - 2.9, y1: ym + 2.9, z0: zax - 3.4, z1: H + 1 }); // nut slot, open at the top
  const xs = places * t / 2; // the far screw works on the middle of the row
  if (farScrew) {
    body = carve(body, { x0: xs - 1.6, x1: xs + 1.6, y0: Cy - 1, y1: Cy + farY + 1, z0: zax - 1.6, z1: zax + 1.6 }); // clearance hole
    body = carve(body, { x0: xs - 3.2, x1: xs + 3.2, y0: Cy + farY - FAR_HEAD, y1: Cy + farY + 1, z0: zax - 3.2, z1: zax + 3.2 }); // counterbore for the head, so the wall's face stays flat
    body = carve(body, { x0: xs - 2.9, x1: xs + 2.9, y0: Cy + FAR_NUT0, y1: Cy + FAR_NUT0 + 2.7, z0: zax - 3.4, z1: H + 1 }); // nut slot, open at the top
  }
  const text = (label ?? '').toUpperCase();
  const zLow = fl + 0.8;
  const e = engrave(body, text, Cy + wall + farY - 2, zax - 1.6 - 0.6 - zLow, (px, r) => ({ x0: Cx + far - REC, x1: Cx + far + 1, y0: ym - labelLen(text, px) / 2 + r.i0 * px, y1: ym - labelLen(text, px) / 2 + r.i1 * px, z0: zLow + 5 * px - (r.row + 1) * px, z1: zLow + 5 * px - r.row * px }));
  body = e.pieces;

  let jaw = list();
  jaw.add(rect(0, 0, jawT, Ylen), 0, Dc - 1);
  const ej = engrave(jaw, text, Ylen - 0.6, jawT - 1, (px, r) => ({ x0: jawT / 2 - 2.5 * px + (r.row) * px, x1: jawT / 2 - 2.5 * px + (r.row + 1) * px, y0: Ylen / 2 - labelLen(text, px) / 2 + r.i0 * px, y1: Ylen / 2 - labelLen(text, px) / 2 + r.i1 * px, z0: Dc - 1 - REC, z1: Dc + 1 }));
  jaw = ej.pieces;
  if (text && !e.px && !ej.px) warnings.push(`The label "${text}" does not fit on the carrier.`);
  if (Math.max(Cx + wall + far, Cy + wall + farY) > 200) warnings.push(`The carrier is ${r2(Cx + wall + far)} × ${r2(Cy + wall + farY)} mm: it may not fit your printer's bed.`);
  if (Ylen < 1.5) warnings.push('A channel this narrow is hard to load.');

  const strips = [];
  for (let k = 0; k < places; k++) strips.push(rect(k * t, 0.15, (k + 1) * t, 0.15 + Ylen));
  return {
    Cx, Cy, H, Dc, nMax, scrap, places, t, Ylen, zax,
    screwLength: Math.ceil((far + travel + 2) / 2) * 2 + 2, // head clearance plus the throw
    farWall: farY, farScrew: farScrew ? { x: xs, z: zax, wall: farY, seat: farY - FAR_HEAD, head: FAR_HEAD } : null, // seat: from the channel's far face to the head's seat
    outer: { x: Cx + wall + far, y: Cy + wall + farY },
    drawing: { outer: rect(-wall, -wall, Cx + far, Cy + farY), channel: rect(0, 0, Cx, Cy), strips, jaw: rect(places * t, 0.15, places * t + jawT, 0.15 + Ylen), screw: [[Cx - travel, ym], [Cx + far, ym]] },
    warnings,
    parts: {
      body: { id: 'body', label: 'Carrier', pieces: body, flip: false, note: 'Print flat on its floor, as modelled.' },
      jaw: { id: 'jaw', label: 'Jaw', pieces: jaw, flip: false, note: 'Print standing, as modelled.' },
    },
  };
}

/** A block under the strips: footprint X × Y, height hr. */
export function designRiser({ X, Y, hr, label }) {
  const text = (label ?? '').toUpperCase();
  let pieces = list(); pieces.add(rect(0, 0, X, Y), 0, hr);
  let px = null;
  if (hr >= 1.3) { const e = engrave(pieces, text, X - 2, Y - 1, (p, r) => ({ x0: 1 + r.i0 * p, x1: 1 + r.i1 * p, y0: Y / 2 + 2.5 * p - (r.row + 1) * p, y1: Y / 2 + 2.5 * p - r.row * p, z0: hr - REC, z1: hr + 1 })); pieces = e.pieces; px = e.px; }
  if (!px && hr >= 3.5) { // a narrow riser carries its ID on a long side instead
    const e = engrave(pieces, text, X - 2, hr - 0.6, (p, r) => ({ x0: X / 2 - labelLen(text, p) / 2 + r.i0 * p, x1: X / 2 - labelLen(text, p) / 2 + r.i1 * p, y0: -1, y1: REC, z0: hr / 2 + 2.5 * p - (r.row + 1) * p, z1: hr / 2 + 2.5 * p - r.row * p }));
    pieces = e.pieces; px = e.px;
  }
  return { pieces: { id: 'riser', label: 'Riser', pieces, flip: false, note: `${r2(hr)} mm tall${px ? '' : '; too thin to carry its ID, so keep it with its carrier'}.` }, labelled: !!px };
}

export const GAUGE_LEN = 100, GAUGE_H = 12;
/** The fence gauge: a block G thick and as tall as the carrier (H), so the router's base rides on carrier and gauge together. */
export function designGauge({ G, H = GAUGE_H, label }) {
  const text = (label ?? '').toUpperCase();
  let pieces = list(); pieces.add(rect(0, 0, GAUGE_LEN, G), 0, H);
  const e = engrave(pieces, text, GAUGE_LEN - 2, H - 2, (px, r) => ({ x0: GAUGE_LEN / 2 - labelLen(text, px) / 2 + r.i0 * px, x1: GAUGE_LEN / 2 - labelLen(text, px) / 2 + r.i1 * px, y0: -1, y1: REC, z0: H / 2 + 2.5 * px - (r.row + 1) * px, z1: H / 2 + 2.5 * px - r.row * px }));
  return { part: { id: 'gauge', label: 'Fence gauge', pieces: e.pieces, flip: false, note: `${r2(G)} mm thick, ${r2(H)} mm tall: stands against the carrier's wall, with the router's fence bar against it. Low infill is fine.` }, labelled: !!e.px };
}

export const WEDGE = { wingT: 3, slotDepth: 2, slotW: 1.2, length: 50, ear: 6 };

/**
 * The abrasive wedge for a notch of included angle alpha and apex depth D, with sandpaper tp thick.
 * Cross-section in the plan (u = across the notch, v = up), extruded along the groove (the print's z, so it prints standing on its end).
 *
 * The V's flanks run up to the plane of the strips' face (v = 0) and end exactly at the inner corners of the two key
 * slots, so the paper follows the flank in a straight line and turns up into the slot with no slack. The wing's ears
 * reach down to that same plane and rest on the strips (or the carrier's walls), which is what stops the wedge with the
 * paper's apex exactly D below the face.
 */
export function designWedge({ alpha, D, tp = 0.25, label, length = WEDGE.length }) {
  const { wingT, slotDepth, slotW, ear } = WEDGE;
  const ha = Math.tan(alpha * Math.PI / 360), sh = Math.sin(alpha * Math.PI / 360), ch = Math.cos(alpha * Math.PI / 360);
  const warnings = [];
  const vApex = -D + tp / sh; // core apex, with the strips' face at 0 (the paper's apex is at -D)
  const s1 = D * ha - tp / ch; // core flank half-width at the face: where the slots start
  const protrusion = -vApex;
  if (protrusion < 0.3) warnings.push(`The wedge core protrudes only ${r2(protrusion)} mm below the plane (a shallow, wide notch with ${tp} mm paper): the tip is tiny. Use thinner paper, or file this notch.`);
  if (protrusion <= 0.02 || s1 < 0.3) warnings.push('The wedge core would barely reach below its wing: this notch cannot be finished with a wedge.');
  const sIn = Math.max(s1, 0.3), sOut = sIn + slotW, half = sOut + ear;
  const vm = slotDepth, vt = wingT; // slots run from the underside (v = 0) up to vm; a skin above bridges them
  const pieces = list();
  pieces.add([[0, vApex], [sIn, 0], [-sIn, 0]], 0, length); // the V: its top corners are the slots' inner corners
  pieces.add(rect(-sIn, 0, sIn, vm), 0, length); // wing: middle, over the notch
  pieces.add(rect(sOut, 0, half, vm), 0, length); // wing: ears, resting on the face
  pieces.add(rect(-half, 0, -sOut, vm), 0, length);
  pieces.add(rect(-half, vm, half, vt), 0, length); // wing: top skin, bridging the slots
  const text = (label ?? '').toUpperCase();
  const e = engrave(pieces, text, 2 * half - 2, length - 4, (px, r) => ({ x0: -labelLen(text, px) / 2 + r.i0 * px, x1: -labelLen(text, px) / 2 + r.i1 * px, y0: vt - REC, y1: vt + 1, z0: length / 2 + 2.5 * px - (r.row + 1) * px, z1: length / 2 + 2.5 * px - r.row * px }));
  // The key is the bar that wedges the paper's end into the slot: it fills the slot less the paper and a little play.
  const keyW = r2(slotW - tp - 0.1), keyH = slotDepth;
  const key = list(); key.add(rect(0, 0, length - 0.4, keyH), 0, keyW);
  const flank = Math.hypot(sIn, -vApex);
  const section = [[[0, vApex], [sIn, 0], [-sIn, 0]], rect(-sIn, 0, sIn, vm), rect(sOut, 0, half, vm), rect(-half, 0, -sOut, vm), rect(-half, vm, half, vt)];
  return {
    alpha, D, tp, protrusion, s1: sIn, slotW, length, half, warnings, labelled: !!e.px,
    paper: { width: length, length: Math.ceil(2 * (flank + slotDepth) + 6), count: 1 },
    section,
    parts: {
      wedge: { id: 'wedge', label: 'Wedge', pieces: e.pieces, flip: false, note: 'Print standing on its end (the length vertical), as modelled; no supports.' },
      key: { id: 'key', label: 'Paper key ×2', pieces: key, flip: false, note: 'Print lying down, as modelled; two per wedge.', qty: 2 },
    },
  };
}
