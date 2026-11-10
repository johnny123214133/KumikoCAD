// The end faces of a piece, as a sander makes them.
//
// Every end of a straight piece is made of flat faces standing square to the board (the angles in the
// model are plan angles only): a mitre is one face, a taper or an asymmetric mitre two. Each face is a
// line in the piece's plan frame (x along the centreline, y to its left, as in pieces.js):
//
//     x = x0 + c·y        c = cot(angle from the strip to the face),  x0 = where the face crosses the centreline
//
// and keeps the side of it the strip is on: x ≥ the line at the start end, x ≤ it at the finish end.
// The faces are read from the piece's CUTS (exact angles and positions, where the outline is rounded
// to 0.01 mm), and checked against its OUTLINE: a face that shapes nothing is dropped, and a piece
// whose faces don't rebuild its outline is reported as not understood rather than planned wrongly.
//
// Not sandable with a flat face: a V-notch end (concave: a flat face cannot stop at the apex), and
// curved strips (their ends are cut after bending). Both are reported, never planned.

const EPS = 1e-6;
const AXIAL = 1e-4; // an outline edge this close to parallel with the strip is a long side
const ON_LINE = 0.03; // mm — an outline edge this close to a face's line is that face
const MATCH = 0.03; // mm — rebuilt vertices closer than this to the outline's are the same

const RAD = Math.PI / 180;
const cotOf = (deg) => (Math.abs(deg - 90) < 1e-9 ? 0 : 1 / Math.tan(deg * RAD));
// The acute angle between a face and the strip, (0, 90].
const acute = (deg) => (deg <= 90 ? deg : 180 - deg);

/** The faces one end cut makes, or null when it can't be made with flat faces (a V-notch end). */
export function facesOfCut(cut) {
  const c = cotOf(cut.angle), phi = acute(cut.angle);
  if (cut.notch === 'vNotch') return null;
  // a cut at the panel's edge is positioned by the stretch of edge it follows (its own x is that stretch's middle)
  if (cut.role === 'border' && cut.seg?.length) return [{ x: cut.seg.reduce((n, p) => n + p[0] - p[1] * c, 0) / cut.seg.length, c, phi }];
  // a taper is a point: two faces mirrored about the centreline, meeting at the cut's point on it
  if (cut.notch === 'taper') return [{ x: cut.x, c, phi }, { x: cut.x, c: -c, phi }];
  // a mitre, a butt (square) and each of an asymmetric mitre's two cuts: one face
  return [{ x: cut.x, c, phi }];
}

const isEndCut = (c) => c.role === 'end' || c.role === 'border';
const endOf = (c, L) => c.end ?? (c.x < L / 2 ? 's' : 'e');

// Polygon [[x, y]] clipped to the half plane `keep(p) >= 0` (Sutherland–Hodgman, one line).
export function clipHalfPlane(poly, keep) {
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const kp = keep(p), kq = keep(q);
    if (kp >= 0) out.push(p);
    if ((kp >= 0) !== (kq >= 0)) { const t = kp / (kp - kq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
  });
  return out;
}

// Which side of a face the strip keeps, as a function that is >= 0 inside: x ≥ line at the start, x ≤ line at the finish.
export const keepSide = (face, end) => (end === 's' ? ([x, y]) => x - face.x - face.c * y : ([x, y]) => face.x + face.c * y - x);

const area = (poly) => poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0) / 2;

/** The strip rebuilt from faces: a long blank clipped by every face. `ends`: { s: faces, e: faces }. */
export function rebuild(ends, xmin, xmax, halfWidth) {
  let poly = [[xmin - 20, -halfWidth], [xmax + 20, -halfWidth], [xmax + 20, halfWidth], [xmin - 20, halfWidth]];
  for (const end of ['s', 'e']) for (const f of ends[end]) { if (poly.length) poly = clipHalfPlane(poly, keepSide(f, end)); }
  return poly;
}

// Does some non-axial outline edge lie along this face's line?
function shapesOutline(face, outline) {
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const p = outline[i], q = outline[(i + 1) % n];
    if (Math.abs(q[1] - p[1]) < AXIAL && Math.abs(q[0] - p[0]) > EPS) continue; // a long side
    const off = (r) => Math.abs(r[0] - face.x - face.c * r[1]) / Math.hypot(1, face.c);
    if (off(p) < ON_LINE && off(q) < ON_LINE) return true;
  }
  return false;
}

// A cut at the panel's edge that runs ALONG the strip (a half cell cut down the middle of a strip) is
// not an end face: that piece is a rip, trimmed in place.
const lengthwise = (c) => c.role === 'border' && (c.angle < 0.5 || c.angle > 179.5);

/**
 * The ends of a piece as faces.
 * Returns { ok: true, ends: { s: [face], e: [face] }, vNotch: { s?, e? }, xmin, xmax, halfWidth } where a
 * face is { x, c, phi, synthetic? }, or { ok: false, reason } when the piece can't be planned for a flat
 * sander. An end with a V-notch has no faces (vNotch[end] says so): the other end can still be sanded.
 */
export function endFacesOf(piece) {
  if (piece.curved) return { ok: false, reason: 'curved' };
  const outline = piece.outline;
  if (!outline?.length) return { ok: false, reason: 'no outline' };
  if (piece.cuts.some(lengthwise)) return { ok: false, reason: 'cut lengthwise at the panel edge' };
  const xs = outline.map((p) => p[0]);
  const xmin = Math.min(...xs), xmax = Math.max(...xs), halfWidth = piece.width / 2;
  const centroid = [xs.reduce((a, b) => a + b, 0) / xs.length, outline.reduce((a, p) => a + p[1], 0) / outline.length];
  const ends = { s: [], e: [] }, vNotch = {};
  for (const cut of piece.cuts.filter(isEndCut)) {
    const faces = facesOfCut(cut);
    // (an end cut says which end it is; a cut at the panel's edge may not: it keeps the side the strip's middle is on)
    const end = cut.end ?? (faces ? (centroid[0] >= faces[0].x + faces[0].c * centroid[1] ? 's' : 'e') : (cut.x < piece.centreline / 2 ? 's' : 'e'));
    if (!faces) { vNotch[end] = { angle: cut.angle, x: cut.x }; continue; }
    ends[end].push(...faces);
  }
  // faces that shape nothing (an asymmetric mitre whose second cut lies outside the strip, a cut of an
  // end that the panel's edge took away) are not sanded
  for (const end of ['s', 'e']) ends[end] = ends[end].filter((f) => shapesOutline(f, outline));
  // an end with no cut is square, cut where the outline stops
  for (const end of ['s', 'e']) {
    if (!ends[end].length && !vNotch[end]) ends[end] = [{ x: end === 's' ? xmin : xmax, c: 0, phi: 90, synthetic: true }];
  }
  // Does what a sander makes match the piece? A V-notch end is squared at its farthest points for the check
  // (the V is cut by hand, inside that square); a side notch adds vertices to the outline, so there only
  // the rebuilt vertices are looked for in the outline.
  const probe = { s: vNotch.s ? [{ x: xmin, c: 0 }] : ends.s, e: vNotch.e ? [{ x: xmax, c: 0 }] : ends.e };
  const built = rebuild(probe, xmin, xmax, halfWidth);
  const near = (list, v) => list.some((o) => Math.hypot(o[0] - v[0], o[1] - v[1]) < MATCH);
  let fine = built.length >= 3 && built.every((v) => near(outline, v));
  const hasSideNotch = piece.cuts.some((c) => c.role === 'notch');
  if (fine && !vNotch.s && !vNotch.e && !hasSideNotch) {
    // (the outline is rounded to 0.01 mm, which moves a big piece's area more than a small one's)
    const perimeter = outline.reduce((n, p, i) => n + Math.hypot(p[0] - outline[(i + 1) % outline.length][0], p[1] - outline[(i + 1) % outline.length][1]), 0);
    fine = Math.abs(Math.abs(area(built)) - Math.abs(area(outline))) < 0.05 + 0.01 * perimeter && outline.every((o) => near(built, o));
  }
  if (!fine) return { ok: false, reason: hasSideNotch ? 'end notched at the panel edge' : 'end shape not recognised' };
  return { ok: true, ends, vNotch, xmin, xmax, halfWidth };
}

/**
 * How a face is held in the jig. The jig's block has its channel running toward the sanding face, which
 * leans forward on the strip's LEFT (long point on the left, acute angle φ). A face is turned into that
 * with the piece's four ways of lying (pieces.js): the end to be sanded must face the front, and the long
 * point must be on the left, which turning the piece over (bottom face up) fixes.
 *
 * Returns { sx, sy, bottomUp, x0 (the face's crossing of the centreline in the held frame), cot }.
 * Held frame: x' = sx·x, y' = sy·y, x' growing toward the sander.
 */
export function holdFace(face, end) {
  const sx = end === 'e' ? 1 : -1;
  const sy = Math.abs(face.c) < EPS ? sx : Math.sign(sx * face.c);
  return { sx, sy, bottomUp: sx * sy < 0, x0: sx * face.x, cot: sx * sy * face.c };
}
