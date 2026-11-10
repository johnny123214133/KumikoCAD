// Turns a part given as stacked convex plan pieces ({ poly: [[x, y]], z0, z1 }) into one watertight triangle mesh,
// without a CSG library. The pieces may touch or overlap; the result is their union.
//
// Method: every edge of every piece is extended to a full line across the part's bounding box; those lines cut the
// box into convex cells that meet edge to edge (no T-junctions). A cell is solid or void in each height interval, so
// the surface is just the faces between solid and void: tops, bottoms and walls, all conforming by construction.

const Q = 1e4; // vertex merge: 0.1 µm
const q = (v) => Math.round(v * Q);

function lineOf(a, b) { // a·x + b·y = g, normalised, sign fixed
  let dx = b[0] - a[0], dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  let A = dy / L, B = -dx / L;
  let g = A * a[0] + B * a[1];
  if (A < -1e-9 || (Math.abs(A) <= 1e-9 && B < 0)) { A = -A; B = -B; g = -g; }
  return [A, B, g];
}

function splitConvex(poly, A, B, g) { // → [neg side (≤), pos side (≥)] (either may be empty)
  const neg = [], pos = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p0 = poly[i], p1 = poly[(i + 1) % n];
    const f0 = A * p0[0] + B * p0[1] - g, f1 = A * p1[0] + B * p1[1] - g;
    if (f0 <= 0) neg.push(p0);
    if (f0 >= 0) pos.push(p0);
    if ((f0 < 0 && f1 > 0) || (f0 > 0 && f1 < 0)) {
      const t = f0 / (f0 - f1), m = [p0[0] + t * (p1[0] - p0[0]), p0[1] + t * (p1[1] - p0[1])];
      neg.push(m); pos.push(m);
    }
  }
  return [neg, pos];
}

const ccw = (poly) => { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], r = poly[(i + 1) % poly.length]; a += p[0] * r[1] - r[0] * p[1]; } return a >= 0 ? poly : poly.slice().reverse(); };
const area2 = (poly) => { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], r = poly[(i + 1) % poly.length]; a += p[0] * r[1] - r[0] * p[1]; } return a; };

/** @returns {{ verts: number[][], tris: number[][] }} verts in mm */
export function meshFromPieces(pieces) {
  const P = pieces.filter((p) => p.poly.length >= 3 && p.z1 - p.z0 > 1e-9).map((p) => ({ poly: ccw(p.poly), z0: p.z0, z1: p.z1 }));
  if (!P.length) return { verts: [], tris: [] };

  // lines
  // Lines closer than 0.1 µm are one line, so no sliver cell can be thinner than that (a dropped sliver would leave a hole).
  const lines = [];
  for (const p of P) for (let i = 0; i < p.poly.length; i++) {
    const L = lineOf(p.poly[i], p.poly[(i + 1) % p.poly.length]);
    if (!L) continue;
    if (!lines.some((M) => Math.abs(M[0] - L[0]) < 1e-7 && Math.abs(M[1] - L[1]) < 1e-7 && Math.abs(M[2] - L[2]) < 1e-4)) lines.push(L);
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of P) for (const v of p.poly) { x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]); }

  // cells
  let cells = [{ poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], bb: [x0, y0, x1, y1] }];
  const bbOf = (poly) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const v of poly) { a = Math.min(a, v[0]); c = Math.max(c, v[0]); b = Math.min(b, v[1]); d = Math.max(d, v[1]); } return [a, b, c, d]; };
  for (const [A, B, g] of lines) {
    const next = [];
    for (const cell of cells) {
      const bb = cell.bb;
      // quick reject: all four bounding-box corners on one side
      const cs = [A * bb[0] + B * bb[1], A * bb[2] + B * bb[1], A * bb[0] + B * bb[3], A * bb[2] + B * bb[3]];
      if (Math.min(...cs) >= g - 1e-9 || Math.max(...cs) <= g + 1e-9) { next.push(cell); continue; }
      const [neg, pos] = splitConvex(cell.poly, A, B, g);
      for (const part of [neg, pos]) if (part.length >= 3 && Math.abs(area2(part)) > 1e-12) next.push({ poly: part, bb: bbOf(part) });
    }
    cells = next;
  }

  // heights
  const zs = [...new Set(P.flatMap((p) => [Math.round(p.z0 * 1e6) / 1e6, Math.round(p.z1 * 1e6) / 1e6]))].sort((a, b) => a - b);
  const nz = zs.length - 1;

  // solidity per cell and interval
  const solid = cells.map((cell) => {
    let cx = 0, cy = 0;
    for (const v of cell.poly) { cx += v[0]; cy += v[1]; }
    cx /= cell.poly.length; cy /= cell.poly.length;
    const row = new Uint8Array(nz);
    for (const p of P) {
      let inside = true;
      for (let i = 0; i < p.poly.length && inside; i++) {
        const a = p.poly[i], b = p.poly[(i + 1) % p.poly.length];
        if ((b[0] - a[0]) * (cy - a[1]) - (b[1] - a[1]) * (cx - a[0]) < -1e-9) inside = false;
      }
      if (!inside) continue;
      for (let k = 0; k < nz; k++) { const zm = (zs[k] + zs[k + 1]) / 2; if (zm > p.z0 && zm < p.z1) row[k] = 1; }
    }
    return row;
  });

  // Vertices. Points of the arrangement that agree to 0.1 µm are one vertex (found by a neighbour search, not by rounding,
  // which would split two points that straddle a rounding boundary).
  const CELL = 2e-4, TOL = 1e-4;
  const grid = new Map(), xy = [];
  const gk = (i, j) => `${i}|${j}`;
  const xyId = (x, y) => {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const id of grid.get(gk(i + di, j + dj)) ?? []) if (Math.abs(xy[id][0] - x) < TOL && Math.abs(xy[id][1] - y) < TOL) return id;
    const id = xy.length; xy.push([x, y]);
    const k = gk(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(id);
    return id;
  };
  const vmap = new Map(), verts = [];
  const V = (id, zi) => { const k = id * 4096 + zi; let v = vmap.get(k); if (v === undefined) { v = verts.length; verts.push([xy[id][0], xy[id][1], zs[zi]]); vmap.set(k, v); } return v; };

  // A cell that has collapsed (two corners merged, or no area) is dropped: its boundary cancels against its neighbours'.
  const cellIds = cells.map((c) => {
    const ids = ccw(c.poly).map((v) => xyId(v[0], v[1])).filter((id, i, arr) => id !== arr[(i + arr.length - 1) % arr.length]);
    let a2 = 0; for (let i = 0; i < ids.length; i++) { const p = xy[ids[i]], r = xy[ids[(i + 1) % ids.length]]; a2 += p[0] * r[1] - r[0] * p[1]; }
    return ids.length < 3 || Math.abs(a2) < 1e-8 ? [] : ids;
  });
  const edgeOwner = new Map();
  cellIds.forEach((ids, ci) => { for (let i = 0; i < ids.length; i++) edgeOwner.set(`${ids[i]}>${ids[(i + 1) % ids.length]}`, ci); });

  const tris = [];
  const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) tris.push([a, b, c]); };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };

  cellIds.forEach((ids, ci) => {
    if (!ids.length) return;
    const row = solid[ci];
    // tops and bottoms
    for (let k = 0; k < nz; k++) {
      if (!row[k]) continue;
      if (k === 0 || !row[k - 1]) { const vs = ids.map((id) => V(id, k)); for (let i = 1; i < vs.length - 1; i++) tri(vs[0], vs[i + 1], vs[i]); }
      if (k === nz - 1 || !row[k + 1]) { const vs = ids.map((id) => V(id, k + 1)); for (let i = 1; i < vs.length - 1; i++) tri(vs[0], vs[i], vs[i + 1]); }
    }
    // walls, one quad per height interval (merging heights would leave T-junctions against the neighbour)
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i], b = ids[(i + 1) % ids.length];
      const nb = edgeOwner.get(`${b}>${a}`);
      const other = nb === undefined ? null : solid[nb];
      for (let k = 0; k < nz; k++) {
        if (!(row[k] && !(other && other[k]))) continue;
        quad(V(a, k), V(b, k), V(b, k + 1), V(a, k + 1));
      }
    }
  });
  return { verts, tris };
}

/** Closed-surface check: every edge used as often one way as the other (no holes). A pinched edge (two solid regions that only touch along an edge, counted in pinchedEdges) is closed but not a clean manifold; slicers take it. Also volume (mm³) and bounds. */
export function meshStats(mesh) {
  const dir = new Map();
  for (const t of mesh.tris) for (let i = 0; i < 3; i++) { const k = `${t[i]}>${t[(i + 1) % 3]}`; dir.set(k, (dir.get(k) ?? 0) + 1); }
  let open = 0, bad = 0;
  for (const [k, n] of dir) { const [a, b] = k.split('>'); const m = dir.get(`${b}>${a}`) ?? 0; if (m !== n) open++; if (n > 1) bad++; }
  let vol = 0;
  for (const [a, b, c] of mesh.tris) { const p = mesh.verts[a], r = mesh.verts[b], s = mesh.verts[c]; vol += (p[0] * (r[1] * s[2] - r[2] * s[1]) - p[1] * (r[0] * s[2] - r[2] * s[0]) + p[2] * (r[0] * s[1] - r[1] * s[0])) / 6; }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of mesh.verts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], v[i]); hi[i] = Math.max(hi[i], v[i]); }
  return { triangles: mesh.tris.length, vertices: mesh.verts.length, openEdges: open, repeatedEdges: bad, watertight: open === 0, pinchedEdges: bad, volume: vol, size: hi.map((h, i) => h - lo[i]) };
}
