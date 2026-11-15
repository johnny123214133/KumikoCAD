// The cuts a sander can't make: grooves (laps), the V-notches in a strip's side and in its end, and
// bending. Listed with the numbers a saw guide or a file needs. Pure; the piece is pieces.js's.

const sorted = (list) => [...list].sort((a, b) => a.x - b.x);
const phiOf = (c) => (Math.atan2(1, Math.abs(c)) * 180) / Math.PI;

// The groove walls of a lap's cut-away region(s): the non-axial edges, as { x (crossing the centreline), phi }.
function wallsOf(regions) {
  const walls = [];
  for (const poly of regions) {
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const dy = q[1] - p[1];
      if (Math.abs(dy) < 1e-4) return; // along the strip
      const c = (q[0] - p[0]) / dy;
      const x = p[0] - p[1] * c;
      if (!walls.some((w) => Math.abs(w.x - x) < 0.02 && Math.abs(w.c - c) < 1e-3)) walls.push({ x, c, phi: phiOf(c) });
    });
  }
  return sorted(walls);
}

/**
 * The non-sander operations of a piece: [{ kind, ... }] in order along the piece.
 *   lap       a groove: { face: 'top'|'bottom', depth (mm), x0, x1 (along), y0, y1 (across), walls, partial }
 *   notch     a V-notch in a long side: { side: 'L'|'R', x, angle (included), reach (apex depth), open (width at the face) }
 *   vNotchEnd a V-notch end: { end: 's'|'e', angle, depth, open }
 *   curved    a bent strip: { curve }
 */
export function featureOpsOf(piece, shape) {
  const ops = [];
  for (const c of piece.cuts) {
    if (c.role.startsWith('cut-') && c.regions?.length) {
      const pts = c.regions.flat();
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      ops.push({ kind: 'lap', face: c.role.startsWith('cut-top') ? 'top' : 'bottom', depth: c.depth * piece.thickness, x: Math.min(...xs), x0: Math.min(...xs), x1: Math.max(...xs), y0, y1, walls: wallsOf(c.regions), partial: y1 - y0 < piece.width - 0.05, regions: c.regions });
    } else if (c.role === 'notch') {
      ops.push({ kind: 'notch', side: c.side, x: c.x, angle: c.angle, reach: c.reach, open: c.open });
    }
  }
  for (const end of ['s', 'e']) {
    const v = shape?.vNotch?.[end];
    if (!v) continue;
    const a = v.angle * Math.PI / 180;
    ops.push({ kind: 'vNotchEnd', end, x: v.x, angle: v.angle, depth: Math.abs((piece.width / 2) / Math.tan(a)), open: piece.width });
  }
  if (piece.curved) ops.push({ kind: 'curved', x: 0, curve: piece.curveText ? JSON.parse(piece.curveText) : null });
  return ops.sort((a, b) => a.x - b.x);
}
