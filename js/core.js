// Shared state: uniforms, random numbers, site dimensions and the "weather" of the decay slider.
import * as THREE from 'three';

export const U = {
  uDecay: { value: 0 }, uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.62, 0.62, 0.48).normalize() }, uSunCol: { value: new THREE.Color() },
  uFogCol: { value: new THREE.Color() }, uFogSun: { value: new THREE.Color() },
  uFogDen: { value: 0.003 }, uFogH: { value: 0.05 },
  uSkyTop: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() }, uCloud: { value: 0 },
  uLeafA: { value: new THREE.Color() }, uLeafB: { value: new THREE.Color() },
  uGrassA: { value: new THREE.Color() }, uGrassB: { value: new THREE.Color() },
  uWind: { value: 0.5 }, uNoise: { value: null }, uTram: { value: new THREE.Matrix4() }, uTramOn: { value: 1 },
  uAge: { value: 0 },                          // 0 in 1896, 1 in 1993, linear in years (uDecay is not)
  uWet: { value: 0 }, uWin: { value: 0.02 },   // uWin: how long a part stays in the air, shrinks when the slider rests
};
export const link = (shader, extra) => Object.assign(shader.uniforms, U, extra || {});

export function RNG(seed) {                       // mulberry32
  let a = seed >>> 0;
  const f = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.pick = a => a[Math.floor(f() * a.length)];
  return f;
}
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Site dimensions in metres. +z is the front (porch) side, the building runs back along -z.
export const S = {
  F: 1.9,            // floor of the front pavilion above the forecourt
  P: 1.45,           // platform level under the canopy
  W: 4.5,            // half width of the pavilions
  FZ: -9,            // back wall of the front pavilion
  CZ: -27,           // end of the canopy, front wall of the rear pavilion
  RZ: -35,           // back wall of the rear pavilion
  WALL: 5.3,         // wall height above F
  PITCH: 0.9,        // roof rise per metre
  POR: { z: 1.7, r: 2.3 },   // porch octagon: centre and inradius
  ARC: { r0: 2.62, r1: 4.25, a0: 0.42, a1: Math.PI / 2 }, // stair annulus around the porch
  LAND: 0.6,         // height of the shared lower landing
};

const hash2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return lerp(lerp(hash2(i, j), hash2(i + 1, j), u), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), u), v);
}
export const slopeZ = z => 1.2 * sstep(8, -11, z) * 1.0 + 0.3 * clamp((-z - 11) / 25) - 0.012 * Math.max(0, z - 8);
export function groundH(x, z) {
  let h = slopeZ(z);
  // valley sides: the road corridor stays level across, the woods climb either side and behind
  const wl = 12.5 + Math.max(0, z - 10) * 0.05, wr = 17 + Math.max(0, z - 10) * 0.03;
  const dl = Math.max(0, -x - wl), dr = Math.max(0, x - wr), db = Math.max(0, -z - 50);
  h += 0.34 * Math.pow(dl, 1.13) * (dl / (dl + 5)) + 0.26 * Math.pow(dr, 1.1) * (dr / (dr + 6)) + 0.30 * Math.pow(db, 1.12) * (db / (db + 8));
  const off = clamp((dl + dr + db) / 8);
  h += off * (vnoise(x * 0.09, z * 0.09) - 0.5) * 2.2 + off * (vnoise(x * 0.021 + 9, z * 0.021) - 0.5) * 12 * clamp((dl + dr + db) / 60);
  if (h > 40) h = 40 + (h - 40) * 0.6;
  return h + (vnoise(x * 0.7, z * 0.7) - 0.5) * 0.05;
}

// Tram line: in from town on the east side, around the back, out on the west side.
const P3 = (x, z) => new THREE.Vector3(x, 0, z), pts = [];
[[1.7, 120], [1.7, 95], [1.9, 70], [3.6, 46], [6.2, 28], [7.4, 13], [7.4, 0], [7.4, -14], [7.4, -28]].forEach(p => pts.push(P3(...p)));
for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; pts.push(P3(7.4 * Math.cos(a), -38 - 7.4 * Math.sin(a))); }
[[-7.4, -28], [-7.4, -14], [-7.4, -1], [-7.9, 10], [-6.6, 22], [-3.6, 36], [-1.9, 56], [-1.7, 75], [-1.7, 95], [-1.7, 120]].forEach(p => pts.push(P3(...p)));
export const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
path.arcLengthDivisions = 1200;
export const PATH_LEN = path.getLength();
export const pathPt = (s, out = new THREE.Vector3()) => { path.getPointAt(clamp(s / PATH_LEN), out); out.y = groundH(out.x, out.z); return out; };
export const PATH_S = []; for (let i = 0; i <= 900; i++) PATH_S.push(pathPt(i / 900 * PATH_LEN).clone());
export function trackDist(x, z) { let m = 1e9; for (let i = 0; i < PATH_S.length; i += 2) { const p = PATH_S[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < m) m = d; } return Math.sqrt(m); }
export function nearestS(x, z) { let m = 1e9, b = 0; PATH_S.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < m) { m = d; b = i; } }); return b / 900 * PATH_LEN; }

// Season and light, keyed on decay: high summer 1896 -> gold autumn -> November fog.
const C = h => new THREE.Color(h);
const K = [
  { d: 0.00, sun: C('#ffe3b8'), si: 6.6, env: 0.72, fog: C('#b7cbd8'), fs: C('#ffe6bd'), fd: 0.0024, fh: 0.035, top: C('#4387c4'), hor: C('#cfe0e8'), cl: 0.35, la: C('#3b5a1e'), lb: C('#6c8433'), ga: C('#3d5a22'), gb: C('#7d9146'), ex: 1.06, w: 0.5, wet: 0 },
  { d: 0.35, sun: C('#ffd9a0'), si: 5.8, env: 0.76, fog: C('#c4c9c4'), fs: C('#ffdca6'), fd: 0.0050, fh: 0.045, top: C('#5684b0'), hor: C('#d3d7d0'), cl: 0.5, la: C('#7a7d22'), lb: C('#b79a30'), ga: C('#5b6a26'), gb: C('#a19a4c'), ex: 0.95, w: 0.7, wet: 0.05 },
  { d: 0.62, sun: C('#ffc98a'), si: 3.1, env: 0.85, fog: C('#b9b6ac'), fs: C('#f6cf9e'), fd: 0.014, fh: 0.05, top: C('#8397a6'), hor: C('#c9c4b8'), cl: 0.8, la: C('#a8591a'), lb: C('#cf8f26'), ga: C('#6a6330'), gb: C('#a08f55'), ex: 1.0, w: 0.9, wet: 0.35 },
  { d: 0.84, sun: C('#d9d3c8'), si: 0.95, env: 1.0, fog: C('#aab0af'), fs: C('#c8c6be'), fd: 0.0185, fh: 0.045, top: C('#99a3a8'), hor: C('#b9bdbb'), cl: 1, la: C('#7b4a22'), lb: C('#94652c'), ga: C('#5f5a34'), gb: C('#8b7d50'), ex: 1.28, w: 0.6, wet: 0.7 },
  { d: 1.00, sun: C('#cfd3d4'), si: 0.45, env: 1.05, fog: C('#adb3b2'), fs: C('#b4b8b7'), fd: 0.021, fh: 0.034, top: C('#9ea6a9'), hor: C('#b2b7b7'), cl: 1, la: C('#6a431f'), lb: C('#8a5c28'), ga: C('#55512f'), gb: C('#80744c'), ex: 1.42, w: 0.45, wet: 1 },
];
export const env = { si: 1, env: 1, ex: 1 };
export function applyEnv(d) {
  let i = 0; while (i < K.length - 2 && d > K[i + 1].d) i++;
  const a = K[i], b = K[i + 1], t = clamp((d - a.d) / (b.d - a.d)), c = (u, k) => u.value.copy(a[k]).lerp(b[k], t), n = k => lerp(a[k], b[k], t);
  c(U.uSunCol, 'sun'); c(U.uFogCol, 'fog'); c(U.uFogSun, 'fs'); c(U.uSkyTop, 'top'); c(U.uSkyHor, 'hor');
  c(U.uLeafA, 'la'); c(U.uLeafB, 'lb'); c(U.uGrassA, 'ga'); c(U.uGrassB, 'gb');
  U.uFogDen.value = n('fd'); U.uFogH.value = n('fh'); U.uCloud.value = n('cl'); U.uWind.value = n('w'); U.uWet.value = n('wet');
  env.si = n('si'); env.env = n('env'); env.ex = n('ex');
}
