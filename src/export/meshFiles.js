// Binary STL and 3MF writers for the triangle meshes made by geometry/jigs/solidMesh.js. Units are mm.
import { zipStore } from './zipStore.js';

/** mesh: { verts: [[x,y,z]], tris: [[a,b,c]] } -> Uint8Array (binary STL) */
export function stlBytes(mesh, name = 'part') {
  const n = mesh.tris.length;
  const buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf);
  const head = `kumiko miter jig: ${name}`.slice(0, 79);
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i) & 0x7f);
  dv.setUint32(80, n, true);
  let o = 84;
  for (const [a, b, c] of mesh.tris) {
    const p = mesh.verts[a], q = mesh.verts[b], r = mesh.verts[c];
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    for (const v of [[nx, ny, nz], p, q, r]) for (const x of v) { dv.setFloat32(o, x, true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const num = (x) => (Math.round(x * 1e4) / 1e4).toString();

/** objects: [{ name, mesh }] -> Uint8Array (3MF, millimetres; each object is laid out on its own build item, spaced along X) */
export function threeMfBytes(objects, title = 'Miter jig') {
  const items = [], defs = [];
  let x = 0;
  objects.forEach((o, i) => {
    const id = i + 1;
    const xs = o.mesh.verts.map((v) => v[0]), w = xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
    const vs = o.mesh.verts.map((v) => `<vertex x="${num(v[0])}" y="${num(v[1])}" z="${num(v[2])}"/>`).join('');
    const ts = o.mesh.tris.map((t) => `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`).join('');
    defs.push(`<object id="${id}" type="model" name="${esc(o.name)}"><mesh><vertices>${vs}</vertices><triangles>${ts}</triangles></mesh></object>`);
    items.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${num(x)} 0 0"/>`);
    x += w + 10;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><resources>${defs.join('')}</resources><build>${items.join('')}</build></model>`;
  const types = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
  return zipStore([{ name: '[Content_Types].xml', data: types }, { name: '_rels/.rels', data: rels }, { name: '3D/3dmodel.model', data: model }]);
}
