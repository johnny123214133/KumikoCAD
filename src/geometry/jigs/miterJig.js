// The miter jig: a 3D-printable jig that holds a stack of strips on edge and presents their ends to a sanding
// belt or disc at an exact angle. Pure geometry: parts as stacks of convex plan polygons between two heights,
// to be meshed by solidMesh.js. All lengths in mm.
//
// FRAME (the jig's own): X runs along the abrasive, Y toward it, Z up. The "ramp" is the plane Y = 0: the jig's
// working face, square to the table, with the strips' ends sticking out of it. The sled holds the jig back
// so that the abrasive plane is a standoff δ beyond the ramp; the last δ is pared by hand.
//
// The strips stand on edge in a slot cut at the angle φ to the ramp, CAD width across the slot, CAD depth up.
// With v measured across the strips (v = 0 at the fixed wall), a strip k fills v in [k·w, (k+1)·w], and its end
// face is the ramp line u = −v·cot φ. A point (u, v) along/across the slot is at (X, Y) = (u cos φ − v sin φ, u sin φ + v cos φ);
// conversely a point (v, Y) is at X = (cos φ·Y − v) / sin φ.
//
// PARTS
//   body  the dovetail groove underneath (blind at the front, open at the back, widening toward the abrasive so
//         the abrasive's push loosens it), a thin web, the floor with two grooves for the jaw's feet, the fixed
//         wall (acute side) and the stop, which both end on; tapered mortises for the lid in the wall's top
//   jaw   a trapezoid running the length of the strips, with feet in the floor grooves (so it can only slide
//         along the ramp, never toward the abrasive) and its own mortise
//   lid   a plate with a tapered tenon at each end (triangles under 30°, parallelograms above), a shank for deep
//         strips or a pad for shallow ones
// The outer faces of wall, jaw and lid are square to the abrasive near the ramp, then turn to follow the strips.
//
// The slot's depth square to the ramp is Dp = D·sin φ, with D the stop distance along the strips. Below Dp = 18 the lid's
// mortises move toward the ramp, then run into the stop, which thickens; from 18 up the jaw stops 1.2 mm short of the
// stop so shims fit between the stop and the strips.

const DEG = Math.PI / 180;

export const DOVETAIL_DEFAULTS = { neck: 14, undercut: 14, taper: 2.5, depth: 5, clearance: 0.15 };
export const nMaxFor = (phi, width) => (phi < 30 || width > 4 ? 5 : 10);
export const SHIM_GAP_FROM = 18; // slot depth (square to the ramp) from which the jaw leaves a gap for shims
export const SHIM_GAP = 1.2;
export const MAX_SHIM = 1.0; // thickest shim the plan asks for (the gap less some play)

// A 3×5 pixel font for the jig's ID, recessed into each part (rows top to bottom, 1 = recessed)
export const GLYPH = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111',
  J: '001001001101111', '#': '101111101111101', ' ': '000000000000000', '-': '000000111000000',
  N: '101111111101101', W: '101101111111101', G: '111100101101111', S: '111100111001111', K: '101101110101101',
  L: '100100100100111', P: '111101111100100', T: '111010010010010',
};
export const LABEL_CHARS = Object.keys(GLYPH).join('');

const K = {
  blind: 4, // dovetail's blind end to the ramp
  wallH: 7, footDepth: 1.2, grooveW: 3, mortiseDepth: 4, web: 2.5,
  vW: 14, vJ: 12, // thickness across the strips at which the wall and the jaw stop following the square outer face
  bbT: 4, yB: 3, yT: 2.2, tenonClear: 0.15, lidT: 4,
  vcW: -4, vbW: 2.5, vtW: 1.75, vbJ: 2.25, vtJ: 1.5,
};

// ---- convex polygon helpers: [[x, y]] ----
export function clipLin(poly, a, b, g) { // keep a·x + b·y ≤ g
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i], p1 = poly[(i + 1) % poly.length];
    const f0 = a * p0[0] + b * p0[1] - g, f1 = a * p1[0] + b * p1[1] - g;
    if (f0 <= 0) out.push(p0);
    if ((f0 < 0 && f1 > 0) || (f0 > 0 && f1 < 0)) { const t = f0 / (f0 - f1); out.push([p0[0] + t * (p1[0] - p0[0]), p0[1] + t * (p1[1] - p0[1])]); }
  }
  return out;
}
export const polyArea = (poly) => { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const BIG = rect(-1e4, -1e4, 1e4, 1e4);

/**
 * params: { phi (°, the acute angle of the cut), width (CAD strip width), Dp (stop distance square to the ramp), depth (CAD strip depth),
 *           n (strips in this run; the lid depends on it), dovetail (overrides of DOVETAIL_DEFAULTS), detail (1 = normal, 2 = finer steps),
 *           label (the jig's ID, e.g. 'J12', recessed into the body, jaw and lid) }
 * Returns { name, phi, width, depth, Dp, D, n, nMax, gap, tri, spec, parts: { body, jaw, lid }, drawing, warnings }
 * part: { id, label, pieces: [{ poly, z0, z1 }], flip (print it upside down), note }
 */
export function designMiterJig(params) {
  const { phi, width: w, depth: d } = params;
  const dt = { ...DOVETAIL_DEFAULTS, ...(params.dovetail ?? {}) };
  const detail = params.detail ?? 1;
  const r = phi * DEG, s = Math.sin(r), c = Math.cos(r), cot = Math.abs(c) < 1e-9 ? 0 : c / s;
  const Dp = params.Dp, D = Dp / s;
  const nMax = nMaxFor(phi, w), n = Math.max(1, Math.min(params.n ?? nMax, nMax));
  const nw = n * w, nwMax = nMax * w;
  const { blind: Tf, wallH: hw, footDepth: gd, grooveW: gw, mortiseDepth: mt } = K;
  const hr = dt.depth, h0 = dt.neck / 2, taper = Math.tan(dt.taper * DEG), under = Math.tan(dt.undercut * DEG), Yf = -Tf, Zf = hr + K.web;
  const warnings = [];

  const V = (poly, k, le) => (le ? clipLin(poly, -s, c, k) : clipLin(poly, s, -c, -k)); // v ≤ k, or v ≥ k
  const Yc = (poly, k, le) => (le ? clipLin(poly, 0, 1, k) : clipLin(poly, 0, -1, -k));
  const xAt = (v, Y) => (c * Y - v) / s;

  // lid position and the stop's thickness (all square to the ramp)
  const { yB, yT, bbT, tenonClear: cl } = K;
  const yc = Dp >= 18 ? 0 : Dp >= 15 ? 9 - Dp / 2 : Dp / 2 - 6; // where the mortises are centred, from the middle of the slot
  const marginS = yc - yB + Dp / 2; // wall left between the mortise and the stop's face (negative: the mortise is in the stop)
  const Ty = Math.max(6, 12 - marginS);
  const gap = Dp >= SHIM_GAP_FROM ? SHIM_GAP : 0;
  const tri = phi < 30;
  const Ym = yc - Dp / 2;
  const mortiseInStop = marginS < 0;

  // outer faces
  const Xow = tri ? Math.max(xAt(K.vcW, Ym) + bbT + 3, 5 / s) : 8 / s;
  const xojFor = (m) => (tri ? Math.min(xAt(m + 3, Ym) - bbT - 3, xAt(m, -Dp) - 5 / s) : xAt(m, -Dp) - 6 / s);
  const XojMax = xojFor(nwMax);
  const sides = (P) => V(V(P, -K.vW, false), nwMax + K.vJ, true);
  const F = sides([[XojMax, 0], [Xow, 0], [Xow, -Dp - Ty], [XojMax, -Dp - Ty]]);
  const fx = F.map((q) => q[0]), fy = F.map((q) => q[1]);
  const xc = (Math.min(...fx) + Math.max(...fx)) / 2, yFb = Math.min(...fy), y0 = Math.min(yFb - 1, -40);
  const bh = h0 + dt.clearance + hr * under + 3;
  const floor = [F];
  if (y0 < yFb) floor.push(rect(xc - bh, y0, xc + bh, yFb));
  const vhi = nwMax + 10;

  // lid joints: pockets (and the tenons that fit them) as polygons at a fraction f of the depth, 0 at the tip, 1 at the wall's top
  const pk = (vc, vb, vt) => (f, c0 = 0) => {
    const ky = (yT + (yB - yT) * f) / yB;
    let Q;
    if (tri) { const xm = xAt(vc, Ym), bb = ky * bbT - c0, hy = ky * yB - c0; Q = [[xm - bb, Ym + hy], [xm + bb, Ym + hy], [xm, Ym - hy]]; }
    else { const hv = vt + (vb - vt) * f - c0, ht = yT + (yB - yT) * f - c0; Q = [[vc - hv, Ym - ht], [vc + hv, Ym - ht], [vc + hv, Ym + ht], [vc - hv, Ym + ht]].map((q) => [xAt(q[0], q[1]), q[1]]); }
    let ar = 0; for (let i = 0; i < Q.length; i++) { const A = Q[i], B = Q[(i + 1) % Q.length]; ar += A[0] * B[1] - B[0] * A[1]; }
    return ar < 0 ? Q.slice().reverse() : Q;
  };
  const NM = Math.round(5 * detail);
  const pkW = pk(K.vcW, K.vbW, K.vtW), pkJ = (m) => pk(m + 3, K.vbJ, K.vtJ);

  const piecesOf = () => { const list = []; list.add = (poly, z0, z1) => { if (poly && poly.length >= 3 && polyArea(poly) > 1e-4 && z1 - z0 > 1e-6) list.push({ poly, z0, z1 }); }; return list; };

  // ---- the jig's ID, recessed 0.6 mm into each part (body: back of the stop; jaw: its outer face; lid: its top) ----
  const labelText = (params.label ?? '').toUpperCase();
  const labelOk = labelText.length > 0 && [...labelText].every((ch) => GLYPH[ch]);
  const REC = 0.6;
  function carve(list, bx) { // the box taken out of every piece it meets
    const next = piecesOf();
    for (const pc of list) {
      const xs2 = pc.poly.map((q) => q[0]), ys2 = pc.poly.map((q) => q[1]);
      const hit = pc.z1 > bx.z0 + 1e-9 && pc.z0 < bx.z1 - 1e-9 && Math.max(...xs2) > bx.x0 && Math.min(...xs2) < bx.x1 && Math.max(...ys2) > bx.y0 && Math.min(...ys2) < bx.y1;
      if (!hit) { next.add(pc.poly, pc.z0, pc.z1); continue; }
      const za = Math.max(pc.z0, bx.z0), zb = Math.min(pc.z1, bx.z1);
      next.add(pc.poly, pc.z0, za); next.add(pc.poly, zb, pc.z1);
      next.add(clipLin(pc.poly, 1, 0, bx.x0), za, zb); next.add(clipLin(pc.poly, -1, 0, -bx.x1), za, zb);
      const mid = clipLin(clipLin(pc.poly, -1, 0, -bx.x0), 1, 0, bx.x1);
      next.add(clipLin(mid, 0, 1, bx.y0), za, zb); next.add(clipLin(mid, 0, -1, -bx.y1), za, zb);
    }
    return next;
  }
  // the text as runs of recessed pixels: { i0, i1 (columns, 4 per character), row (0 = top) }
  const glyphRuns = () => {
    const runs = [];
    for (let row = 0; row < 5; row++) {
      let run = null;
      for (let i = 0; i <= labelText.length * 4; i++) {
        const on = i < labelText.length * 4 && i % 4 !== 3 && GLYPH[labelText[Math.floor(i / 4)]][row * 3 + (i % 4)] === '1';
        if (on && run === null) run = i;
        if (!on && run !== null) { runs.push({ i0: run, i1: i, row }); run = null; }
      }
    }
    return runs;
  };
  const labelPixel = (room) => [0.9, 0.8, 0.7, 0.6].find((v) => (4 * labelText.length - 1) * v <= room);
  const labelLen = (px) => (4 * labelText.length - 1) * px;
  const labelFits = {};
  function engrave(list, where, room, boxOf) { // boxOf(px, run) -> box
    if (!labelOk) return list;
    const px = labelPixel(room);
    if (!px) { warnings.push(`The label "${labelText}" does not fit on the ${where}.`); return list; }
    labelFits[where] = px;
    let out = list;
    for (const run of glyphRuns()) out = carve(out, boxOf(px, run));
    return out;
  }
  function engraveBody(list) { // back face of the stop, reading left to right from behind
    const bx = F.filter((q) => q[1] < yFb + 1e-6).map((q) => q[0]);
    const lo = Math.min(...bx), hi = Math.max(...bx), cx = (lo + hi) / 2;
    return engrave(list, 'back of the stop', hi - lo - 4, (px, r) => {
      const x00 = cx - labelLen(px) / 2, zTop = Zf + hw / 2 + 2.5 * px;
      return { x0: x00 + r.i0 * px, x1: x00 + r.i1 * px, y0: yFb - 1, y1: yFb + REC, z0: zTop - (r.row + 1) * px, z1: zTop - r.row * px };
    });
  }

  // a block's top with a tapered pocket cut into it, as layers of the pocket's complement
  function mortised(list, P, pocket, z0) {
    const zTop = Zf + hw, zStart = zTop - mt, dm = mt / NM;
    list.add(P, z0, zStart);
    for (let j = 0; j < NM; j++) {
      const Q = pocket((j + 0.5) / NM), za = zStart + j * dm, zb = za + dm;
      let rem = P;
      for (let i = 0; i < Q.length; i++) {
        const A = Q[i], B = Q[(i + 1) % Q.length], a = B[1] - A[1], b = -(B[0] - A[0]), g = a * A[0] + b * A[1];
        list.add(clipLin(rem, -a, -b, -g), za, zb);
        rem = clipLin(rem, a, b, g);
      }
    }
  }

  // ---------------- body ----------------
  const body = piecesOf();
  const NS = Math.max(4, Math.round(hr / 0.8 * detail)), dz = hr / NS;
  for (const Hp of floor) {
    const front = Yc(Hp, -Tf, false), base = Yc(Hp, -Tf, true);
    for (let k = 0; k < NS; k++) {
      const hz = h0 + dt.clearance + (k + 0.5) * dz * under; // the groove's half-width at this height, a little over the rail's
      body.add(clipLin(base, 1, taper, xc - hz + taper * Yf), k * dz, (k + 1) * dz);
      body.add(clipLin(base, -1, taper, -(xc + hz - taper * Yf)), k * dz, (k + 1) * dz);
      body.add(front, k * dz, (k + 1) * dz);
    }
    body.add(Hp, hr, Zf - gd);
  }
  const gY = Dp > 16 ? [-5, -Dp + 5] : [-Dp / 2];
  for (const Hp of floor) {
    let rest = Hp;
    for (const g of gY) {
      body.add(Yc(rest, g + gw / 2, false), Zf - gd, Zf);
      const band = Yc(Yc(rest, g + gw / 2, true), g - gw / 2, false);
      body.add(V(band, 0, true), Zf - gd, Zf); body.add(V(band, vhi - 1, false), Zf - gd, Zf);
      rest = Yc(rest, g - gw / 2, true);
    }
    body.add(rest, Zf - gd, Zf);
  }
  const wallPoly = V([[0, 0], [Xow, 0], [Xow, -Dp], [xAt(0, -Dp), -Dp]], -K.vW, false);
  mortised(body, wallPoly, pkW, Zf);
  const stopRect = sides([[XojMax, -Dp], [Xow, -Dp], [Xow, -Dp - Ty], [XojMax, -Dp - Ty]]);
  if (mortiseInStop) { // the lid's pockets spill into the stop: at the wall, and where the jaw's tenon is for this stack
    mortised(body, V(stopRect, 0, true), pkW, Zf);
    body.add(V(V(stopRect, 0, false), nw, true), Zf, Zf + hw);
    mortised(body, V(stopRect, nw, false), pkJ(nw), Zf);
  } else body.add(stopRect, Zf, Zf + hw);

  const bodyOut = engraveBody(body);

  // ---------------- jaw (drawn with its inner face at v = 0; it is moved to the stack's side) ----------------
  const jaw = piecesOf();
  const Xoj0 = xojFor(0);
  const jawPoly = (m) => V([[xAt(m, 0), 0], [xojFor(m), 0], [xojFor(m), -Dp + gap], [xAt(m, -Dp + gap), -Dp + gap]], m + K.vJ, true);
  const jaw0 = jawPoly(0);
  mortised(jaw, jaw0, pkJ(0), Zf);
  for (const g of gY) jaw.add(Yc(Yc(jaw0, g + gw / 2 - 0.15, true), g - gw / 2 + 0.15, false), Zf - gd + 0.2, Zf);

  // ---------------- lid ----------------
  const lid = piecesOf();
  const Zwt = Zf + hw, Zlb = Zf + Math.max(d, hw);
  const lc = [...pkW(1, cl), ...pkJ(nw)(1, cl)].map((q) => q[0]);
  const lidRect = rect(Math.max(Math.min(...lc) - 1.5, xojFor(nw)), Ym - 5, Math.min(Math.max(...lc) + 1.5, Xow), Ym + 5);
  lid.add(lidRect, Zlb, Zlb + K.lidT);
  const dm = mt / NM;
  for (const pf of [pkW, pkJ(nw)]) {
    for (let j = 0; j < NM; j++) lid.add(pf((j + 0.5) / NM, cl), Zwt - mt + j * dm, Zwt - mt + (j + 1) * dm);
    if (d > hw) lid.add(pf(1, cl), Zwt, Zlb);
  }
  if (d < hw) lid.add(V(V(Yc(Yc(BIG, Ym + 4, true), Ym - 4, false), 0, false), nw, true), Zf + d, Zlb);

  // labels on the jaw's outer face (reading along the face, from outside) and on the lid's top (reading left to right from above)
  const jf = jaw0.filter((q) => Math.abs(q[0] - Math.min(...jaw0.map((r) => r[0]))) < 1e-6).map((q) => q[1]);
  const xfJaw = Math.min(...jaw0.map((q) => q[0]));
  let jawOut = jaw;
  const jawFace = Math.max(...jf) - Math.min(...jf) - 2;
  if (labelOk && labelPixel(jawFace)) {
    jawOut = engrave(jaw, "jaw's outer face", jawFace, (px, r) => {
      const yStart = (Math.max(...jf) + Math.min(...jf)) / 2 + labelLen(px) / 2, zTop = Zf + hw / 2 + 2.5 * px;
      return { x0: xfJaw - 1, x1: xfJaw + REC, y0: yStart - r.i1 * px, y1: yStart - r.i0 * px, z0: zTop - (r.row + 1) * px, z1: zTop - r.row * px };
    });
  } else if (labelOk) { // the outer face is too short at an acute angle: put the ID on the jaw's top, clear of its pocket
    const pocket = pkJ(0)(1), pxs = pocket.map((q) => q[0]), pys = pocket.map((q) => q[1]);
    const clear = { x0: Math.min(...pxs) - 1, x1: Math.max(...pxs) + 1, y0: Math.min(...pys) - 1, y1: Math.max(...pys) + 1 };
    const inside = (x, y) => { for (let i = 0; i < jaw0.length; i++) { const A = jaw0[i], B = jaw0[(i + 1) % jaw0.length]; if ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0]) < 0.6 * Math.hypot(B[0] - A[0], B[1] - A[1])) return false; } return true; };
    const jx = jaw0.map((q) => q[0]), jy = jaw0.map((q) => q[1]);
    let spot = null;
    for (const px of [0.9, 0.8, 0.7, 0.6]) {
      const L = labelLen(px), H = 5 * px;
      for (let yc2 = Math.max(...jy) - H / 2; yc2 >= Math.min(...jy) + H / 2 && !spot; yc2 -= 0.5) {
        for (let xc2 = Math.min(...jx) + L / 2; xc2 <= Math.max(...jx) - L / 2 && !spot; xc2 += 0.5) {
          const x0 = xc2 - L / 2, x1 = xc2 + L / 2, y0 = yc2 - H / 2, y1 = yc2 + H / 2;
          if (![[x0, y0], [x1, y0], [x1, y1], [x0, y1]].every((q) => inside(q[0], q[1]))) continue;
          if (x1 > clear.x0 && x0 < clear.x1 && y1 > clear.y0 && y0 < clear.y1) continue;
          spot = { px, xc2, yc2 };
        }
      }
      if (spot) break;
    }
    if (spot) {
      labelFits["jaw's top"] = spot.px;
      jawOut = jaw;
      const zt = Zf + hw;
      for (const r of glyphRuns()) jawOut = carve(jawOut, { x0: spot.xc2 - labelLen(spot.px) / 2 + r.i0 * spot.px, x1: spot.xc2 - labelLen(spot.px) / 2 + r.i1 * spot.px, y0: spot.yc2 + 2.5 * spot.px - (r.row + 1) * spot.px, y1: spot.yc2 + 2.5 * spot.px - r.row * spot.px, z0: zt - REC, z1: zt + 1 });
    } else warnings.push(`The label "${labelText}" does not fit on the jaw.`);
  }
  const lidOut = engrave(lid, "lid's top", lidRect[1][0] - lidRect[0][0] - 2, (px, r) => {
    const xs0 = (lidRect[0][0] + lidRect[1][0]) / 2 - labelLen(px) / 2, yTop = Ym + 2.5 * px, zt = Zlb + K.lidT;
    return { x0: xs0 + r.i0 * px, x1: xs0 + r.i1 * px, y0: yTop - (r.row + 1) * px, y1: yTop - r.row * px, z0: zt - REC, z1: zt + 1 };
  });

  // ---------------- what to tell the person who makes the sled, and a drawing ----------------
  const Lg = -Tf - y0;
  const neckF = 2 * h0, neckB = 2 * (h0 - taper * Lg), wideF = neckF + 2 * hr * under, wideB = neckB + 2 * hr * under;
  const spec = {
    dovetail: { ...dt, groove: { length: Lg, blindEnd: Tf, depth: hr, neckAtBlindEnd: neckF + 2 * dt.clearance, neckAtOpenEnd: neckB + 2 * dt.clearance, wideAtBlindEnd: wideF + 2 * dt.clearance, wideAtOpenEnd: wideB + 2 * dt.clearance },
      rail: { depth: hr, neckAtFront: neckF, neckAtBack: neckB, wideAtFront: wideF, wideAtBack: wideB, minLength: Math.ceil(Lg + 20) } },
    stopThickness: Ty, shimGap: gap, lidAt: yc, mortiseInStop, wallHeight: hw, floorTop: Zf, slotWidth: nw, stagger: w * cot, nMax,
  };
  if (neckB < 3) warnings.push('The dovetail narrows below 3 mm at its open end: reduce the taper or widen the neck.');
  if (Dp < 3) warnings.push(`The slot is only ${Dp.toFixed(1)} mm deep square to the ramp: the stock is too short to hold safely at this angle.`);
  if (d > 14) warnings.push('Strip depth over 14 mm: the lid shank is long; check the lid is stiff enough.');
  const bboxOf = (list) => { const pts = list.flatMap((p) => p.poly); return { x: Math.max(...pts.map((q) => q[0])) - Math.min(...pts.map((q) => q[0])), y: Math.max(...pts.map((q) => q[1])) - Math.min(...pts.map((q) => q[1])), z: Math.max(...list.map((p) => p.z1)) - Math.min(...list.map((p) => p.z0)) }; };
  const size = bboxOf(body);
  if (Math.max(size.x, size.y) > 200) warnings.push(`The body is ${size.x.toFixed(0)} × ${size.y.toFixed(0)} mm: it may not fit your printer's bed.`);

  // strips for the drawing, finished (cut at the ramp)
  const toXY = (u, v) => [u * c - v * s, u * s + v * c];
  const strips = [];
  for (let k = 0; k < n; k++) {
    const v0 = k * w, ub = -v0 * cot - D, uf = ub + D + 40 / Math.max(s, 0.1);
    const poly = Yc([[ub, v0], [uf, v0], [uf, v0 + w], [ub, v0 + w]].map((q) => toXY(q[0], q[1])), 0, true);
    strips.push(poly);
  }
  const mortisePoly = [pkW(1), pkJ(nw)(1)];
  const drawing = { floor, wall: wallPoly, stop: stopRect, jaw: jawPoly(nw), lid: lidRect, strips, mortises: mortisePoly, ramp: [[-1e3, 0], [1e3, 0]], xc, y0 };

  const name = `${Number(phi.toFixed(1))}deg-${Number(w.toFixed(2))}mm-D${Number(D.toFixed(1))}`;
  return {
    name, phi, width: w, depth: d, Dp, D, n, nMax, gap, tri, spec, warnings, drawing, label: labelOk ? { text: labelText, pixels: labelFits } : null,
    parts: {
      body: { id: 'body', label: 'Body', pieces: bodyOut, flip: false, note: `Print with the dovetail groove down, as modelled.${mortiseInStop ? ` Its stop carries the lid's pocket for the jaw at ${n} strips.` : ''}` },
      jaw: { id: 'jaw', label: 'Jaw', pieces: jawOut, flip: false, note: 'Print with its feet down, as modelled.' },
      lid: { id: `lid-n${n}-d${Number(d.toFixed(1))}`, label: `Lid for ${n} strip${n === 1 ? '' : 's'}, ${Number(d.toFixed(1))} mm deep`, pieces: lidOut, flip: true, note: 'Print upside down (plate on the bed, tenons up).' },
    },
  };
}

/** The part's pieces moved to sit on the bed: flipped if the part prints upside down, and its minimum corner at the origin. */
export function printPose(part) {
  const f = part.flip;
  const pieces = part.pieces.map((p) => (f ? { poly: p.poly.map((q) => [q[0], -q[1]]).reverse(), z0: -p.z1, z1: -p.z0 } : p));
  const pts = pieces.flatMap((p) => p.poly);
  const mx = Math.min(...pts.map((q) => q[0])), my = Math.min(...pts.map((q) => q[1])), mz = Math.min(...pieces.map((p) => p.z0));
  return pieces.map((p) => ({ poly: p.poly.map((q) => [q[0] - mx, q[1] - my]), z0: p.z0 - mz, z1: p.z1 - mz }));
}
