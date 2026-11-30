// The sanding plan: how to make the pieces of a parts list with miter jigs, and what the sander can't make.
//
// THE JIG THE PLAN IS FOR (see miterJig.js): a 3D-printed body that holds a stack of strips on edge in a slot
// leaning at the angle φ to the jig's flat working face (the "ramp"), with a stop at the back of the slot. The
// strips' ends stick out of the ramp; the jig rides a sled past the belt or disc (or saw), which takes them
// down to a little (the standoff) proud of the ramp, and the last bit is pared by hand. Every strip in the
// stack gets the same cut, because the strips are staggered along the slot.
//
// ONE FACE AT A TIME. Each end of a piece is one or two flat faces (endFaces.js). Every face is one
// sanding operation, and every operation has:
//   φ         the angle: the acute angle between the face and the strip. A face at 120° and one at 60° are the
//             same jig, the strip turned over (so miters, tapers and their mirror images need very few jigs).
//   D, Dp     how far the strip's back extends behind the face where it rests on the stop: along the strip (D)
//             and square to the ramp (Dp = D·sin φ). The stop is a plane parallel to the ramp, so the strip
//             rests on whichever of its corners is farthest behind the face, not the farthest point along x.
//
// A piece with several cut ends passes through several jigs, each one in turn: the strip's outline at that
// moment (the blank, or the blank with its first end already cut) is what rests on the stop, so each cut
// accounts for the length lost to the cuts before it.
//
// TWO PASSES. A blank is cut square, `margin` longer than the finished piece at each end. Pass 1 makes the
// first end with the stop against the blank's square back end; pass 2 makes the other end with the stop
// against the FINISHED first end, which is what sets the piece's length.
//
// ONE JIG, SEVERAL DISTANCES. A jig's stop is at one Dp. Where the jig leaves room for shims (Dp ≥ 18 mm) an
// operation whose Dp is up to MAX_SHIM less than the jig's uses it with a shim of the difference behind the
// strips; the finished piece is that much shorter than the jig's own length. Below 18 mm there is no room, so
// every distinct Dp is a jig of its own.
//
// WHICH END FIRST: the end that uses the more common angles, so that one jig does as many first ends as possible;
// an end with a V-notch always goes first (it is made by hand, the other end then sanded to length from it).

import { endFacesOf, holdFace, keepSide, clipHalfPlane } from './endFaces.js';
import { featureOpsOf } from './featureOps.js';
import { nMaxFor, SHIM_GAP_FROM, MAX_SHIM } from './miterJig.js';

export const DEFAULT_MARGIN_MM = 3;
export const MIN_ANGLE = 10;
export const MIN_DP = 3;

const key1 = (phi) => phi.toFixed(1);
const round = (v, places = 2) => { const f = 10 ** places; return Math.round(Math.round(v * 1e6) / 1e6 * f) / f + 0; };
const RAD = Math.PI / 180;

/**
 * items   [{ piece, qty, from? }]: pieces.js's pieces counted (the parts list's patterns.byPiece)
 * Returns {
 *   pieces:  [{ id, piece, qty, from, status: 'sanded' | 'hand', reason?, blank, first, ops: [op], features: [feature] }]
 *   sets:    [{ id: 'A', route: ['J1','J3'], pieces, qty }]   (pieces with the same route through the jigs)
 *   jigs:    [{ id, sets, key, phi, width, thickness, Dp, D, nMax, ops: [op], count (strips), nRuns, filler (empty places in the last run), warnings }]
 *            a jig depends only on angle, strip width, strip depth and stop depth: not on the pieces it makes or their order
 *   stock:   [{ width, thickness, material, finish, layers, count, length }]  (blanks to cut)
 *   margin
 * }
 * op: { pieceId, qty, pass, end, face (index in its end), faces (in its end), phi, bottomUp, D, Dp, jig, shim, stage, rests: 'face' | 'corner' }
 */
export function planSanding(items, { margin = DEFAULT_MARGIN_MM } = {}) {
  const analyzed = items.map((item, i) => ({ id: `P${i + 1}`, item, piece: item.piece, qty: item.qty, shape: endFacesOf(item.piece) }));

  // how often each angle is wanted, to pick the end to do first
  const wanted = new Map();
  for (const a of analyzed) {
    if (!a.shape.ok) continue;
    for (const end of ['s', 'e']) for (const f of a.shape.ends[end]) wanted.set(key1(f.phi), (wanted.get(key1(f.phi)) ?? 0) + a.qty);
  }
  const score = (a, end) => a.shape.ends[end].reduce((n, f) => n + (wanted.get(key1(f.phi)) ?? 0), 0);

  const pieces = [];
  const allOps = [];
  const stock = new Map();
  for (const a of analyzed) {
    const { piece, qty, shape } = a;
    const out = { id: a.id, piece, qty, from: a.item.from ?? null, status: 'sanded', blank: null, first: null, ops: [], features: [] };
    pieces.push(out);
    if (!shape.ok) { out.status = 'hand'; out.reason = shape.reason; out.features = featureOpsOf(piece, shape); continue; }
    out.features = featureOpsOf(piece, shape);
    const handEnds = ['s', 'e'].filter((e) => shape.vNotch[e]);
    if (handEnds.length === 2) { // crosscut to length and notched at both ends: no sanding (see notchPlan.js)
      out.status = 'notched'; out.blank = round(shape.xmax - shape.xmin);
      const sk = [piece.width, piece.thickness, piece.material, piece.finish, piece.layers ? piece.layers.map((l) => `${l.width}${l.material}`).join('+') : ''].join('|');
      const sn = stock.get(sk) ?? { width: piece.width, thickness: piece.thickness, material: piece.material, finish: piece.finish, layers: piece.layers ?? null, count: 0, length: 0 };
      sn.count += qty; sn.length += qty * out.blank; stock.set(sk, sn);
      continue;
    }
    const tooSharp = ['s', 'e'].some((e) => !shape.vNotch[e] && shape.ends[e].some((f) => f.phi < MIN_ANGLE - 1e-6));
    if (tooSharp) { out.status = 'hand'; out.reason = `an end cut sharper than ${MIN_ANGLE}° (beyond the miter jig)`; continue; }
    const first = handEnds.length ? handEnds[0] : (score(a, 's') >= score(a, 'e') ? 's' : 'e');
    const second = first === 's' ? 'e' : 's';
    out.first = first;
    out.blank = round(shape.xmax - shape.xmin + (shape.vNotch.s ? 0 : margin) + (shape.vNotch.e ? 0 : margin)); // a notched end is cut into the blank's square end: no margin there

    const stockKey = [piece.width, piece.thickness, piece.material, piece.finish, piece.layers ? piece.layers.map((l) => `${l.width}${l.material}`).join('+') : ''].join('|');
    const st = stock.get(stockKey) ?? { width: piece.width, thickness: piece.thickness, material: piece.material, finish: piece.finish, layers: piece.layers ?? null, count: 0, length: 0 };
    st.count += qty; st.length += qty * out.blank; stock.set(stockKey, st);

    // The blank, then each face in turn. The stop goes against the corner of the strip that is farthest behind
    // the face as the strip is at that moment: the blank's square back end in pass 1, the finished first end in
    // pass 2 (which, for a very short piece, can be a corner that the second end's face then takes away: that is
    // why this walks the process rather than reading it off the finished outline). A V-notch end is cut by hand.
    const hw = shape.halfWidth;
    let poly = [[shape.xmin - (shape.vNotch.s ? 0 : margin), -hw], [shape.xmax + (shape.vNotch.e ? 0 : margin), -hw], [shape.xmax + (shape.vNotch.e ? 0 : margin), hw], [shape.xmin - (shape.vNotch.s ? 0 : margin), hw]];
    for (const [end, pass] of [[first, 1], [second, 2]]) {
      if (shape.vNotch[end]) continue; // made by hand
      const faces = shape.ends[end];
      faces.forEach((face, index) => {
        const held = holdFace(face, end);
        const back = Math.min(...poly.map((p) => held.sx * p[0] - held.cot * held.sy * p[1]));
        const phi = round(face.phi, 1);
        const D = held.x0 - back;
        const here = poly.map((p) => held.sx * p[0] - held.cot * held.sy * p[1]);
        const touching = here.filter((v) => v - back < 0.05).length;
        const Dp = D * Math.sin(face.phi * RAD);
        const op = { pieceId: a.id, qty, pass, end, face: index, faces: faces.length, phi, bottomUp: held.bottomUp, D: round(D), Dp: round(Dp, 3), jig: null, shim: 0, width: piece.width, thickness: piece.thickness, rests: touching >= 2 ? 'face' : 'corner', stage: out.ops.length + 1 };
        out.ops.push(op); allOps.push(op);
        poly = clipHalfPlane(poly, keepSide(face, end));
      });
    }
  }

  // ---- jigs: ops of one angle, strip width and depth, grouped by stop distance ----
  const groups = new Map();
  for (const op of allOps) {
    const k = `${key1(op.phi)}@${op.width}@${op.thickness}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(op);
  }
  const jigs = [];
  for (const [gk, ops] of groups) {
    const sorted = ops.slice().sort((p, q) => q.Dp - p.Dp);
    let cur = null;
    for (const op of sorted) {
      const fits = cur && cur.Dp >= SHIM_GAP_FROM && cur.Dp - op.Dp <= MAX_SHIM + 1e-9;
      const same = cur && Math.abs(cur.Dp - op.Dp) < 0.05;
      if (!(fits || same)) { cur = { key: gk, phi: op.phi, width: op.width, thickness: op.thickness, Dp: op.Dp, ops: [] }; jigs.push(cur); }
      cur.ops.push(op);
    }
  }
  jigs.sort((p, q) => p.phi - q.phi || p.width - q.width || p.thickness - q.thickness || q.Dp - p.Dp);
  jigs.forEach((j, i) => {
    j.id = `J${i + 1}`;
    j.Dp = round(j.Dp, 3); j.D = round(j.Dp / Math.sin(j.phi * RAD));
    j.nMax = nMaxFor(j.phi, j.width);
    j.count = j.ops.reduce((n, o) => n + o.qty, 0);
    // A jig is always built for a full stack. A short last run is filled out with strips already cut (any strips of the
    // same width and depth), so no jig is made smaller for it.
    j.nRuns = Math.ceil(j.count / j.nMax);
    j.filler = j.nRuns * j.nMax - j.count;
    j.warnings = [];
    for (const op of j.ops) { op.jig = j.id; op.shim = round(j.Dp - op.Dp, 2); }
    j.ops.sort((p, q) => p.pass - q.pass || p.shim - q.shim || (p.pieceId < q.pieceId ? -1 : 1));
    if (j.Dp < MIN_DP) j.warnings.push(`stock this short (${round(j.Dp, 1)} mm deep at this angle) is hard to hold`);
    if (j.thickness < 3 || j.thickness > 14) j.warnings.push(`strip depth ${j.thickness} mm is outside the 3–14 mm the lid is designed for`);
    if (j.width < 1.5 || j.width > 8) j.warnings.push(`strip width ${j.width} mm is outside the 1.5–8 mm the jig is designed for`);
  });
  for (const piece of pieces) {
    if (piece.status !== 'sanded') continue;
    piece.steps = piece.ops.slice().sort((a, b) => a.stage - b.stage).map((o, i) => { o.step = i + 1; return { kind: 'miter', id: o.jig, op: o }; });
  }
  const setList = buildSets(pieces, jigs);
  const stockList = [...stock.values()].sort((p, q) => q.width - p.width || q.thickness - p.thickness);
  return { pieces, jigs, sets: setList, stock: stockList, margin };
}

/**
 * Routes: the jigs each piece passes through, in order (piece.steps = [{ kind, id, op }]); pieces with the same route form a set.
 * Sets the piece's route and set, and each jig's sets. Returns the sets.
 */
export function buildSets(pieces, jigs = []) {
  const sets = new Map();
  for (const piece of pieces) {
    if (!piece.steps?.length) continue;
    piece.route = piece.steps.map((st) => st.id);
    const rk = piece.route.join('>');
    if (!sets.has(rk)) sets.set(rk, { route: piece.route, pieces: [] });
    sets.get(rk).pieces.push(piece);
  }
  const letter = (i) => { let t = '', n = i; do { t = String.fromCharCode(65 + (n % 26)) + t; n = Math.floor(n / 26) - 1; } while (n >= 0); return t; };
  const list = [...sets.values()].sort((a, b) => a.route.length - b.route.length || (a.route.join() < b.route.join() ? -1 : 1));
  list.forEach((st, i) => { st.id = letter(i); st.qty = st.pieces.reduce((n, p) => n + p.qty, 0); for (const p of st.pieces) p.set = st.id; });
  for (const j of jigs) j.sets = list.filter((st) => st.route.includes(j.id)).map((st) => st.id);
  return list;
}

/**
 * The strip a plan's operations make, worked through the way the jig makes it: start from the blank, and for
 * each operation rest the strip on the jig's stop (the stop is a plane parallel to the ramp, so the strip
 * touches it with the corner farthest behind the face AS IT IS THEN), with the shim behind it, and take away
 * everything past the ramp. Returns the polygon [[x, y]] in the piece's own frame, to be compared with
 * piece.outline. Pure; it shares no arithmetic with planSanding's D, only the jig's own distance and the shim.
 * jigs: planSanding's jigs (to look each op's jig up).
 */
export function simulatePiece(entry, margin = DEFAULT_MARGIN_MM, jigs = null) {
  const { piece } = entry;
  const xs = piece.outline.map((p) => p[0]);
  const hw = piece.width / 2;
  let poly = [[Math.min(...xs) - margin, -hw], [Math.max(...xs) + margin, -hw], [Math.max(...xs) + margin, hw], [Math.min(...xs) - margin, hw]];
  for (const op of [...entry.ops].sort((a, b) => a.pass - b.pass)) {
    const sx = op.end === 'e' ? 1 : -1;
    const sy = op.bottomUp ? -sx : sx; // (bottom face up: the held y is the piece's y turned over)
    const cot = op.phi === 90 ? 0 : 1 / Math.tan(op.phi * RAD);
    const jig = jigs ? jigs.find((j) => j.id === op.jig) : null;
    const Dp = jig ? jig.Dp - op.shim : op.Dp; // the stop's distance less the shim, square to the ramp
    const D = Dp / Math.sin(op.phi * RAD);
    const stop = Math.min(...poly.map((p) => sx * p[0] - cot * sy * p[1]));
    const x0 = stop + D; // where the ramp crosses the centerline, in the held frame
    poly = clipHalfPlane(poly, (p) => x0 + cot * (sy * p[1]) - sx * p[0]);
  }
  return poly;
}
