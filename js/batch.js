// Collects thousands of small parts into one draw call per material, keeping each part individually breakable.
import * as THREE from 'three';
import { RNG } from './core.js';

const v = new THREE.Vector3(), nm = new THREE.Matrix3(), ID = new THREE.Matrix4();
const BOX = new THREE.BoxGeometry(1, 1, 1);
export const MODE = { FALL: 1, VANISH: 2, SAG: 3, GROW: 4, SLIDE_PX: 5, SLIDE_NX: 6, SLIDE_PZ: 7, SLIDE_NZ: 8 };
const rnd = RNG(77);

export class Batch {
  constructor(uv = false) { this.nv = 0; this.ni = 0; this.cap = 4096; this.icap = 8192; this.uv = uv; this.a = {}; for (const [k, n] of this.spec()) this.a[k] = new Float32Array(this.cap * n); this.i = new Uint32Array(this.icap); }
  spec() { const s = [['position', 3], ['normal', 3], ['aCol', 3], ['aPiv', 4], ['aMis', 4], ['aGr', 3]]; if (this.uv) s.push(['uv', 2]); return s; }
  grow(v, i) {
    if (this.nv + v > this.cap) { while (this.nv + v > this.cap) this.cap *= 2; for (const [k, n] of this.spec()) { const b = new Float32Array(this.cap * n); b.set(this.a[k]); this.a[k] = b; } }
    if (this.ni + i > this.icap) { while (this.ni + i > this.icap) this.icap *= 2; const b = new Uint32Array(this.icap); b.set(this.i); this.i = b; }
  }
  // part: {m:mode, t:threshold, r:rest height / axis, a:amount, p:[pivot], s:seed}
  add(g, M = ID, col = [1, 1, 1], part = null) {
    const P = g.attributes.position, N = g.attributes.normal, X = g.index, n = P.count, ic = X ? X.count : n; this.grow(n, ic);
    const { position: ap, normal: an, aCol, aPiv, aMis } = this.a, o = this.nv; nm.getNormalMatrix(M);
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(M); const j = (o + i) * 3; ap[j] = v.x; ap[j + 1] = v.y; ap[j + 2] = v.z; cx += v.x; cy += v.y; cz += v.z;
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); an[j] = v.x; an[j + 1] = v.y; an[j + 2] = v.z; aCol[j] = col[0]; aCol[j + 1] = col[1]; aCol[j + 2] = col[2];
    }
    const pv = part && part.p || [cx / n, cy / n, cz / n], s = part && part.s !== undefined ? part.s : rnd(), m = part ? part.m : 0, t = part ? part.t : 9;
    let r = part && part.r !== undefined ? part.r : 0; if (m === 1 && part.r === undefined) r = Batch.rest(pv[0], pv[1], pv[2]);
    const am = part && part.a !== undefined ? part.a : 0;
    for (let i = 0; i < n; i++) { const j = (o + i) * 4; aPiv[j] = pv[0]; aPiv[j + 1] = pv[1]; aPiv[j + 2] = pv[2]; aPiv[j + 3] = t; aMis[j] = s; aMis[j + 1] = m; aMis[j + 2] = r; aMis[j + 3] = am; }
    if (this.uv) { const uv = g.attributes.uv; for (let i = 0; i < n; i++) { this.a.uv[(o + i) * 2] = uv.getX(i); this.a.uv[(o + i) * 2 + 1] = uv.getY(i); } }
    { // grain follows the longest side of the part
      const bb = g.boundingBox || (g.computeBoundingBox(), g.boundingBox), e = M.elements; let best = -1, k = 1;
      for (let i = 0; i < 3; i++) { const sz = (bb.max.getComponent(i) - bb.min.getComponent(i)) * Math.hypot(e[i * 4], e[i * 4 + 1], e[i * 4 + 2]) * (i === 1 ? 1.02 : 1); if (sz > best) { best = sz; k = i; } }
      const l = Math.hypot(e[k * 4], e[k * 4 + 1], e[k * 4 + 2]) || 1, gx = e[k * 4] / l, gy = e[k * 4 + 1] / l, gz = e[k * 4 + 2] / l, G = this.a.aGr; for (let i = 0; i < n; i++) { const j = (o + i) * 3; G[j] = gx; G[j + 1] = gy; G[j + 2] = gz; } }
    const flip = M.determinant() < 0;
    for (let k = 0; k < ic; k += 3) { const a = X ? X.getX(k) : k, b = X ? X.getX(k + 1) : k + 1, c = X ? X.getX(k + 2) : k + 2; this.i[this.ni++] = o + a; this.i[this.ni++] = o + (flip ? c : b); this.i[this.ni++] = o + (flip ? b : c); }
    this.nv += n; return this;
  }
  mesh(mat, depth, cast = true) {
    const g = new THREE.BufferGeometry(); for (const [k, n] of this.spec()) g.setAttribute(k, new THREE.BufferAttribute(this.a[k].slice(0, this.nv * n), n));
    g.setIndex(new THREE.BufferAttribute(this.i.slice(0, this.ni), 1)); g.computeBoundingSphere(); g.boundingSphere.radius += 6;
    const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; if (depth) m.customDepthMaterial = depth; this.a = null; this.i = null; return m;
  }
}
Batch.rest = () => 0;

// ---- modelling helpers: a frame maps local (right, up, out) to the world -------------------------------------
export const mat = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
export const mul = (...m) => m.reduce((a, b) => a.clone().multiply(b));
export class Kit {
  constructor(names) { this.b = {}; names.forEach(n => this.b[n] = new Batch(n === 'decal')); this.M = ID.clone(); this.stack = []; }
  push(m) { this.stack.push(this.M); this.M = this.M.clone().multiply(m); return this; }
  pop() { this.M = this.stack.pop(); return this; }
  at(m, f) { this.push(m); f(); this.pop(); }
  geo(k, g, m, col, part) { const W = m ? this.M.clone().multiply(m) : this.M; if (part && part.lp) { const q = new THREE.Vector3(...part.lp).applyMatrix4(W); part = { ...part, p: [q.x, q.y, q.z] }; } this.b[k].add(g, W, col, part); }
  // box centred at x,y,z
  box(k, x, y, z, w, h, d, col, part, rx = 0, ry = 0, rz = 0) { this.geo(k, BOX, mat(x, y, z, rx, ry, rz, w, h, d), col, part); }
  beam(k, a, b, w, d, col, part) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A), L = dir.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()); this.geo(k, BOX, new THREE.Matrix4().compose(A.add(B).multiplyScalar(.5), q, new THREE.Vector3(w, L, d)), col, part); }
  cyl(k, x, y, z, r0, r1, h, col, part, seg = 10, m) { const key = `c${r0}_${r1}_${h}_${seg}`; this.cache ??= {}; const g = this.cache[key] ??= new THREE.CylinderGeometry(r1, r0, h, seg); this.geo(k, g, m || mat(x, y + h / 2, z), col, part); }
  lathe(k, prof, m, col, part, seg = 12) { this.geo(k, new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), seg), m, col, part); }
  tube(k, pts, r, col, part, seg = 0, rs = 5, closed = false) { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed); this.geo(k, new THREE.TubeGeometry(c, seg || pts.length * 3, r, rs, closed), null, col, part); }
}
export const extr = (shape, d, cs = 10) => { const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: cs }); g.translate(0, 0, -d / 2); g.clearGroups(); return g; };
export const poly = (pts, holes = []) => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))); holes.forEach(h => s.holes.push(h)); return s; };
export const archPts = (cx, y0, w, spring, r = w / 2, n = 14) => { const a = [[cx - w / 2, y0], [cx + w / 2, y0]]; const rise = r - Math.sqrt(Math.max(0, r * r - w * w / 4)), cy = spring - (r - rise), a0 = Math.asin(w / 2 / r); for (let i = 0; i <= n; i++) { const t = a0 - 2 * a0 * i / n; a.push([cx + r * Math.sin(t), cy + r * Math.cos(t)]); } return a; };
export const hole = pts => new THREE.Path(pts.map(p => new THREE.Vector2(p[0], p[1])));
export const lobe = (cx, cy, r, n, amp, rot, seg = 20) => { const a = []; for (let i = 0; i < seg; i++) { const t = i / seg * 2 * Math.PI; const q = r * (1 - amp + amp * Math.abs(Math.cos(n * (t - rot) / 2))); a.push([cx + q * Math.cos(t), cy + q * Math.sin(t)]); } return hole(a); };

// Fretwork: pack pierced lobes into any region given as a signed distance (positive inside).
export function fret(outline, sd, bb, { min = .035, max = .12, gap = .03, sym = true, seed = 1, depth = .045, holes = [], tries = 700, seg = 14 } = {}) {
  const r = RNG(seed), c = [];
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < tries; i++) {
    let x = r.r(bb[0], bb[2]), y = r.r(bb[1], bb[3]); if (sym && Math.abs(x) < max * .5) x = 0; let d = sd(x, y) - gap; if (sym && x !== 0) d = Math.min(d, Math.abs(x) - gap / 2);
    if (d < min) continue; for (const q of c) d = Math.min(d, Math.hypot(q[0] - x, q[1] - y) - q[2] - gap);
    const lim = [max, max * .7, min * 1.6][pass]; if (d < (pass === 0 ? max * .75 : pass === 1 ? max * .42 : min)) continue; const R = Math.min(d, lim); c.push([x, y, R]); if (sym && x !== 0) c.push([-x, y, R]);
  }
  const s = poly(outline, holes);
  for (const [x, y, R] of c) { const n = R > max * .6 ? 4 : 3; s.holes.push(lobe(x, y, R, n, R > max * .5 ? .42 : .3, x > 0 ? .5 : x < 0 ? Math.PI - .5 : Math.PI / 2, R > max * .5 ? seg + 6 : seg)); }
  return extr(s, depth, 8);
}
export const sdPoly = pts => (x, y) => { let d = 1e9, c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [ax, ay] = pts[j], [bx, by] = pts[i], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay, t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey))); d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t)); if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) c = !c; } return c ? d : -d; };
