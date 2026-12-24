// First-person walker: circle-vs-segment collision, stairs, mouse, keyboard and touch.
import * as THREE from 'three';
import { clamp, lerp } from './core.js';
import { surfH, colliders } from './station.js';

export class Player {
  constructor(cam, el) {
    this.cam = cam; this.el = el; this.p = new THREE.Vector3(-1.5, 0, 17); this.v = new THREE.Vector2(); this.yaw = 0; this.pitch = 0; this.eye = 1.66; this.y = 0; this.bob = 0; this.keys = {}; this.mv = [0, 0]; this.on = false; this.ride = null; this.step = null; this.lastStep = 0; this.fly = null; this.tyaw = null;
    const typing = e => /INPUT|BUTTON|SELECT/.test(e.target.tagName) && e.target.type !== 'range';
    addEventListener('keydown', e => { if (typing(e) && (e.code === 'Space' || e.code === 'Enter')) return; if (e.target.type === 'range' && /^Arrow/.test(e.code)) return; this.keys[e.code] = true; if (/^Arrow|Space/.test(e.code) && this.on) e.preventDefault(); }); addEventListener('keyup', e => this.keys[e.code] = false); addEventListener('blur', () => this.keys = {});
    const look = (dx, dy, k) => { this.yaw -= dx * k; this.pitch = clamp(this.pitch - dy * k, -1.45, 1.45); this.fly = null; };
    document.addEventListener('mousemove', e => { if (document.pointerLockElement === el) look(clamp(e.movementX, -150, 150), clamp(e.movementY, -150, 150), .0021 * this.cam.fov / 62); });
    let touch = {}; el.addEventListener('pointerdown', e => { if (!this.on) return; if (e.pointerType === 'mouse') { if (document.pointerLockElement !== el) { this.drag = [e.clientX, e.clientY]; try { const r = el.requestPointerLock(); r && r.catch && r.catch(() => { }); } catch (_) { } } return; } const left = e.clientX < innerWidth * .42 && !Object.values(touch).some(t => t.left); touch[e.pointerId] = { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, left }; el.setPointerCapture(e.pointerId); });
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { if (this.drag && document.pointerLockElement !== el) { look(e.clientX - this.drag[0], e.clientY - this.drag[1], .0035); this.drag = [e.clientX, e.clientY]; } return; } const t = touch[e.pointerId]; if (!t) return; if (t.left) this.mv = [clamp((e.clientX - t.ox) / 55, -1, 1), clamp((e.clientY - t.oy) / 55, -1, 1)]; else look(e.clientX - t.x, e.clientY - t.y, .0042); t.x = e.clientX; t.y = e.clientY; });
    const up = e => { this.drag = null; const t = touch[e.pointerId]; if (t && t.left) this.mv = [0, 0]; delete touch[e.pointerId]; }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  look(x, y, z, tx, ty, tz) { this.p.set(x, y, z); this.y = y; const d = [tx - x, ty - y, tz - z]; this.yaw = Math.atan2(-d[0], -d[2]); this.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); }
  stand(x, z, yaw, pitch, fov) { this.p.set(x, 0, z); this.y = surfH(x, z, 1.5); this.yaw = yaw; this.pitch = pitch; }
  update(dt, tram) {
    const k = this.keys, f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) - this.mv[1], s = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + this.mv[0]; const run = k.ShiftLeft || k.ShiftRight, L = Math.max(1, Math.hypot(f, s)), sp = (run ? 3.6 : 1.75) * (this.on ? 1 : 0); const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); if (Math.hypot(f, s) > .05) this.fly = null;
    const wx = (-sy * f + cy * s) / L * sp, wz = (-cy * f - sy * s) / L * sp, a = 1 - Math.exp(-dt * 9); this.v.x += (wx - this.v.x) * a; this.v.y += (wz - this.v.y) * a;
    if (this.fly) { this.cam.position.set(...this.fly); this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); return; }
    if (this.ride) { const g = tram.group, l = this.ride; const yw = Math.atan2(tram.dir.x, tram.dir.z); if (l.yaw !== undefined) { let dy = yw - l.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.yaw += dy; } l.yaw = yw; const cs = Math.cos(yw), sn = Math.sin(yw), lx = this.v.x * cs - this.v.y * sn, lz = this.v.x * sn + this.v.y * cs; l.x = clamp(l.x + lx * dt * .8, -.45, .45); l.z = clamp(l.z + lz * dt * .8, -4.0, 4.0); const w = new THREE.Vector3(l.x, .88 + this.eye - .02, l.z); g.localToWorld(w); this.cam.position.copy(w); this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); this.p.set(w.x, 0, w.z); this.y = w.y - this.eye; return; }
    const n = Math.ceil(Math.hypot(this.v.x, this.v.y) * dt / .08) || 1; for (let i = 0; i < n; i++) { this.p.x += this.v.x * dt / n; this.p.z += this.v.y * dt / n; this.collide(tram); }
    this.p.x = clamp(this.p.x, -24, 25); this.p.z = clamp(this.p.z, -51, 44); const h = surfH(this.p.x, this.p.z, this.y); this.y += (h - this.y) * (1 - Math.exp(-dt * (h > this.y ? 14 : 11)));
    const v = Math.hypot(this.v.x, this.v.y); this.bob += v * dt * 2.05 / (run ? 1.35 : 1); const ph = this.bob; if (Math.floor(ph / Math.PI) !== this.lastStep) { this.lastStep = Math.floor(ph / Math.PI); if (v > .3 && this.step) this.step(this.p.x, this.p.z, this.y, run); }
    const am = Math.min(1, v / 1.7) * .021; this.cam.position.set(this.p.x + Math.cos(this.yaw) * Math.sin(ph) * am * .7, this.y + this.eye + Math.abs(Math.sin(ph)) * am - am * .5, this.p.z - Math.sin(this.yaw) * Math.sin(ph) * am * .7); this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
  collide(tram) {
    const p = this.p, R = .27; for (const c of colliders) { if (this.y < c.y0 || this.y > c.y1) continue; const dx = c.bx - c.ax, dz = c.bz - c.az, l = dx * dx + dz * dz, t = l ? clamp(((p.x - c.ax) * dx + (p.z - c.az) * dz) / l) : 0, qx = p.x - c.ax - dx * t, qz = p.z - c.az - dz * t, d = Math.hypot(qx, qz), m = R + c.r; if (d < m && d > 1e-5) { p.x += qx / d * (m - d); p.z += qz / d * (m - d); } }
    if (tram && tram.visible) { const yw = Math.atan2(tram.dir.x, tram.dir.z), dx = p.x - tram.pos.x, dz = p.z - tram.pos.z, cs = Math.cos(yw), sn = Math.sin(yw); let lx = dx * cs - dz * sn, lz = dx * sn + dz * cs; const hx = 1.14 + R, hz = 4.7 + R; if (Math.abs(lx) < hx && Math.abs(lz) < hz) { if (hx - Math.abs(lx) < hz - Math.abs(lz)) lx = Math.sign(lx) * hx; else lz = Math.sign(lz) * hz; p.x = tram.pos.x + lx * cs + lz * sn; p.z = tram.pos.z - lx * sn + lz * cs; } }
  }
}
