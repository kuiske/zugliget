import * as THREE from 'three';
import { S, U, env, applyEnv, groundH, clamp, lerp, sstep, trackDist } from './core.js';
import { bakeTextures } from './textures.js';
import { makeMaterials, depthMat } from './materials.js';
import { Kit } from './batch.js';
import { makeDecals } from './decals.js';
import { buildStation, surfH } from './station.js';
import { buildGround, buildLine, buildPlants, foliageTextures } from './terrain.js';
import { buildTrees } from './trees.js';
import { buildTrams } from './tram.js';
import { buildGhosts } from './ghosts.js';
import { Post } from './post.js';
import { Player } from './player.js';
import { Sound } from './audio.js';

const $ = i => document.getElementById(i), body = document.body, canvas = $('view');
const coarse = matchMedia('(pointer:coarse)').matches, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const quality = coarse ? .45 : 1;
let store = {}; try { store = JSON.parse(localStorage.getItem('zugliget') || '{}'); } catch (e) { }
const keep = () => { try { localStorage.setItem('zugliget', JSON.stringify({ grade })); } catch (e) { } };
let grade = store.grade || 'silver', decayT = 0, decay = 0;

const YEARS = [[0, 1896], [.25, 1918], [.5, 1955], [.84, 1977], [1, 1993]];
const NOTES = [[0, 'The electric line opens'], [.05, 'Route discs, then numbers'], [.25, 'Route 81'], [.5, 'Renumbered 58'], [.72, 'The last years of the 58'], [.835, 'The last tram, 16 January 1977'], [.88, 'Left to the woods']];
const yearAt = d => { for (let i = 0; i < YEARS.length - 1; i++) if (d <= YEARS[i + 1][0]) return Math.round(lerp(YEARS[i][1], YEARS[i + 1][1], (d - YEARS[i][0]) / (YEARS[i + 1][0] - YEARS[i][0]))); return 1993; };
const ageAt = d => { let i = 0; while (i < YEARS.length - 2 && d > YEARS[i + 1][0]) i++; const [a, b] = [YEARS[i], YEARS[i + 1]]; return (lerp(a[1], b[1], clamp((d - a[0]) / (b[0] - a[0]))) - 1896) / 97; };

const step = (p, t) => new Promise(r => { $('bar').style.width = p + '%'; $('golabel').textContent = t; setTimeout(r, 16); });
function fail(t) { $('golabel').textContent = 'Cannot start'; document.querySelector('.lede').textContent = t; }

async function boot() {
  let renderer; try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch (e) { return fail('This walk needs WebGL 2, and this browser did not provide it. Turning on hardware acceleration usually helps.'); }
  renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false;
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xffffff, 1, 1000); const cam = new THREE.PerspectiveCamera(62, 1, .08, 620);
  await step(6, 'Firing bricks'); const T = bakeTextures(renderer); U.uNoise.value = T.noise; applyEnv(0);
  await step(18, 'Painting signs'); const M = makeMaterials(T), depth = depthMat(), decals = await makeDecals(renderer); M.decal = decals.mk('uDecay', .6);
  await step(28, 'Raising the station'); const K = buildStation(Object.keys(M));
  await step(48, 'Laying track'); buildLine(K); let tris = 0;
  for (const k in K.b) { if (!K.b[k].nv) continue; tris += K.b[k].ni / 3; const shade = k !== 'glass' && k !== 'decal', me = K.b[k].mesh(M[k], shade ? depth : null, shade); if (k === 'glass') me.renderOrder = 2; if (k === 'decal') me.renderOrder = 1; scene.add(me); }
  await step(58, 'Grading the forecourt'); scene.add(buildGround(T)); const FT = foliageTextures();
  await step(66, 'Planting chestnuts'); const trees = buildTrees(renderer, T, FT, quality); scene.add(trees);
  await step(80, 'Sowing weeds'); buildPlants(FT, quality).forEach(m => scene.add(m));
  await step(88, 'Bringing the tram up'); const tram = buildTrams(T, decals); scene.add(tram.group, buildGhosts());

  // sky dome, also the source of the ambient light
  const skyM = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...U, uDisc: { value: 1 }, uGround: { value: 0 } }, vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform vec3 uSkyTop,uSkyHor,uFogCol,uFogSun,uSunDir,uSunCol,uGrassA; uniform float uCloud,uTime,uDisc,uGround,uDecay; uniform sampler2D uNoise; void main(){ vec3 d=normalize(vD); float h=max(d.y,0.); vec3 c=mix(uSkyHor,uSkyTop,pow(h,.55)); float s=max(dot(d,uSunDir),0.); vec2 p=d.xz/(h+.12); float n=texture2D(uNoise,p*.045+uTime*.0004).r*.6+texture2D(uNoise,p*.13-uTime*.0006).g*.4; float cl=smoothstep(.62-.30*uCloud,.80-.12*uCloud,n)*smoothstep(.02,.25,h); float lit=.72+.5*texture2D(uNoise,p*.05+uSunDir.xz*.02+uTime*.0004).r; c=mix(c,mix(uSkyHor*1.12,vec3(1.),.45)*lit,cl*mix(.85,.6,uCloud));
      float sun=1.-smoothstep(.55,1.,uDecay); c+=uFogSun*(pow(s,6.)*.35+pow(s,60.)*.6)*sun; c+=uSunCol*smoothstep(.9994,.9998,s)*40.*uDisc*sun; c=mix(c,mix(uFogCol,uFogSun*1.35,pow(s,5.)*.75),exp(-h*mix(9.,2.2,smoothstep(.4,1.,uDecay)))*mix(.7,1.,uDecay)); if(uGround>.5&&d.y<0.) c=mix(uFogCol*.35,mix(vec3(.36,.30,.225),vec3(.13,.115,.095),uDecay),smoothstep(0.,-.25,d.y)); gl_FragColor=vec4(c,1.); }` });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyM); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
  const envScene = new THREE.Scene(), em = skyM.clone(); em.uniforms = { ...U, uDisc: { value: 0 }, uGround: { value: 1 } }; em.depthTest = false; envScene.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), em)); const pm = new THREE.PMREMGenerator(renderer); let envRT = null, envD = -1;
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; const sm = coarse ? 2048 : 4096; sun.shadow.mapSize.set(sm, sm); const sc = sun.shadow.camera; sc.left = -34; sc.right = 34; sc.top = 36; sc.bottom = -34; sc.near = 1; sc.far = 130; sun.shadow.bias = -.00035; sun.shadow.normalBias = .035; sun.shadow.radius = 1.6; sun.target.position.set(0, 2, -9); sun.position.copy(sun.target.position).addScaledVector(U.uSunDir.value, 62); scene.add(sun, sun.target);
  const post = new Post(renderer, cam, sun), player = new Player(cam, canvas), sound = new Sound();

  const light = () => { applyEnv(decay); U.uAge.value = ageAt(decay); trees.userData.update(U.uAge.value); sun.color.copy(U.uSunCol.value); sun.intensity = env.si; sun.shadow.radius = lerp(1.5, 5, sstep(.5, 1, decay)); scene.environmentIntensity = env.env; trees.userData.far.uniforms.uSunI.value = env.si; trees.userData.far.uniforms.uAmb.value = env.env * .85; if (Math.abs(decay - envD) > .03 || (envD !== decay && Math.abs(decay - decayT) < .001)) { envD = decay; const n = pm.fromScene(envScene, 0, .1, 20); scene.environment = n.texture; if (envRT) envRT.dispose(); envRT = n; } };
  light();

  // ---- resolution follows frame time -------------------------------------------------------------------------
  let scale = Math.min(devicePixelRatio || 1, coarse ? 1.25 : 1.5), W = 0, H = 0; const size = () => { W = innerWidth; H = innerHeight; if (!W || !H) return; renderer.setPixelRatio(1); renderer.setSize(Math.round(W * scale), Math.round(H * scale), false); cam.aspect = W / H; cam.updateProjectionMatrix(); post.size(Math.round(W * scale), Math.round(H * scale), coarse ? 2 : 4); }; size(); addEventListener('resize', size);

  // ---- interface ---------------------------------------------------------------------------------------------
  const dIn = $('decay'), hint = (t, ms = 5000) => { $('hint').textContent = t; $('hint').classList.add('on'); clearTimeout(hint.t); hint.t = setTimeout(() => $('hint').classList.remove('on'), ms); };
  const peek = () => { body.classList.add('peek'); clearTimeout(peek.t); peek.t = setTimeout(() => body.classList.remove('peek'), 1800); };
  const setD = v => { decayT = clamp(v); dIn.value = decayT * 100; }; dIn.addEventListener('input', () => decayT = dIn.value / 100);
  const setG = g => { grade = g; document.querySelector(`[name=grade][value=${g}]`).checked = true; keep(); }; document.querySelectorAll('[name=grade]').forEach(r => r.addEventListener('change', () => setG(r.value))); if (!['silver', 'colour', 'autochrome'].includes(grade)) grade = 'silver'; setG(grade);
  // where the reference photographs were taken from: eye, target, field of view, decay
  const VIEWS = [{ e: [-8.6, 1.75, 23.5], t: [3.0, 4.3, 0], f: 46, d: 0, tram: 'B' }, { e: [11.6, 10.8, 19.5], t: [-.6, 3.0, -6], f: 47, d: 0, fly: 1 }, { e: [-4.0, 1.5, 7.3], t: [-7.6, 1.95, 0], f: 62, d: 0, tram: 'B' }, { e: [-8.7, 1.6, 21.6], t: [-2.6, 4.0, 1], f: 50, d: 1, tram: 'B' }, { e: [.1, S.F + 1.66, .55], t: [1.4, S.F + 2.6, 8], f: 72 }, { e: [3.5, S.F + 1.66, -7.9], t: [-2.4, S.F + 1.7, -1.2], f: 70 }];
  let fov = 62; const go = i => { const v = VIEWS[i]; if (!v) return; player.ride = null; player.look(...v.e, ...v.t); player.y = surfH(v.e[0], v.e[2], v.e[1] - .9); player.fly = v.fly || Math.abs(player.y + player.eye - v.e[1]) > .3 ? v.e : null; fov = v.f; if (v.d !== undefined) setD(v.d); if (v.tram && !(tram.state === 'run' && Math.hypot(tram.pos.x - v.e[0], tram.pos.z - v.e[2]) < 5)) tram.place(tram.stops['S' + v.tram]), tram.at = v.tram; hint(v.fly ? 'Walk to step back down' : '', v.fly ? 3500 : 1); };
  document.querySelectorAll('[data-v]').forEach(b => b.addEventListener('click', () => { go(+b.dataset.v); canvas.focus(); }));
  const snd = $('snd'), toggleS = v => { try { sound.ctx ? sound.set(v ?? !sound.on) : sound.start(); } catch (e) { } snd.textContent = sound.on ? 'Sound on' : 'Sound off'; snd.setAttribute('aria-pressed', sound.on); }; snd.addEventListener('click', () => toggleS());
  const act = $('act'); let actF = null; act.addEventListener('click', () => { actF && actF(); canvas.focus(); });
  const start = () => { if (player.on) return; body.classList.remove('intro'); player.on = true; player.fly = null; canvas.focus(); toggleS(true); try { const r = canvas.requestPointerLock && !coarse && canvas.requestPointerLock(); r && r.catch && r.catch(() => { }); } catch (e) { } hint(coarse ? 'Use the plate below to age the station' : 'Q and R age the station. G changes the photograph. Esc frees the mouse.', 8000); if (!coarse) setTimeout(() => { if (document.pointerLockElement !== canvas) hint('Drag to look around. Q and R age the station. G changes the photograph.', 8000); }, 700); };
  $('go').addEventListener('click', start);
  document.addEventListener('pointerlockchange', () => body.classList.toggle('locked', document.pointerLockElement === canvas));
  addEventListener('keydown', e => { if (e.repeat || !player.on) return; if (e.code === 'KeyG') { setG({ silver: 'colour', colour: 'autochrome', autochrome: 'silver' }[grade]); peek(); } else if (e.code === 'KeyE') actF && actF(); else if (e.code === 'KeyH') body.classList.toggle('clean'); else if (e.code === 'KeyM') toggleS(); else if (/^Digit[1-6]$/.test(e.code)) go(+e.code[5] - 1); });
  canvas.addEventListener('wheel', e => { fov = clamp(fov + e.deltaY * .03, 24, 78); }, { passive: true });
  player.step = (x, z, y, run) => { const inR = Math.abs(x) < 4.4 && z < -.1 && z > -8.9, pl = x > -1 && x < 5.2 && z < -9 && z > -27, st = y > groundH(x, z) + .12; const kind = inR ? 'wood' : pl || st ? 'stone' : decay > .35 && trackDist(x, z) > 1 ? 'leaves' : 'dirt'; sound.step(kind, decay, run); };

  // clock hands: local time while the line runs, stopped for good after the last tram
  const hands = []; { const hm = new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: .6 }); for (const [x, y, z, r, k] of [[2.2, S.F + 3.45, S.FZ + .385, 0, .74], [2.4, S.P + 3.05, -16.16, 0, .62], [2.4, S.P + 3.05, -16.38, Math.PI, .62]]) { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = r; const h = [[.20, .022], [.31, .014]].map(([l, w], i) => { const a = new THREE.Mesh(new THREE.BoxGeometry(w * k, l * k * 1.18, .004).translate(0, l * k * .5, .004 + i * .005), hm); g.add(a); return a; }); g.add(new THREE.Mesh(new THREE.CylinderGeometry(.018 * k, .018 * k, .016, 12).rotateX(Math.PI / 2), hm)); hands.push(h); scene.add(g); } }
  const tick = () => { const n = new Date(), m = decay > .85 ? 47 : n.getMinutes() + n.getSeconds() / 60, h = decay > .85 ? 11 : n.getHours() % 12; hands.forEach(q => { q[0].rotation.z = -(h + m / 60) * Math.PI / 6; q[1].rotation.z = -m * Math.PI / 30; }); };
  await step(95, 'Letting the light in'); renderer.compile(scene, cam); await step(100, 'Walk in'); $('go').disabled = false;

  // ---- frame ---------------------------------------------------------------------------------------------------
  const post_ = post.u; let last = performance.now(), time = 0, ft = 16, slow = 0, lastShadow = -1, shadowT = 0, fade = 0; const ext = { post, cam, player, tram, scene, renderer, setD, setG, go, U, tris, jump: v => { setD(v); decay = v; envD = -1; }, fov: v => fov = v };
  function frame(now) {
    requestAnimationFrame(frame); const raw = now - last; last = now; if (document.hidden || !W) return; const dt = Math.min(.05, raw / 1000); time += dt; ext.frame(dt, raw);
  }
  ext.frame = (dt, raw = 16) => {
    const k = player.keys; if (player.on) { if (k.KeyQ) { setD(decayT - dt * .16); peek(); } if (k.KeyR) { setD(decayT + dt * .16); peek(); } }
    const od = decay; decay += clamp(decayT - decay, -dt * .55, dt * .55) * (still ? 1 : 1); if (Math.abs(decayT - decay) < .0008) decay = decayT; U.uDecay.value = decay; U.uTime.value = time; if (od !== decay || envD < 0) light();
    const act_ = Math.abs(decayT - decay) > .001 ? 1 : 0; U.uWin.value += ((act_ ? 1 : .015) - U.uWin.value) * (1 - Math.exp(-dt * (act_ ? 2.5 : 2.2))); if (U.uWin.value > .02 && !act_) renderer.shadowMap.needsUpdate = true;
    const y = yearAt(decay); if ($('year').textContent !== '' + y) { $('year').textContent = y; let n = NOTES[0][1]; for (const q of NOTES) if (decay >= q[0]) n = q[1]; $('note').textContent = n; dIn.setAttribute('aria-valuetext', `${y}, ${n}`); }
    tram.update(dt, decay, player.on && !player.fly ? player.p : null, !!player.ride);
    if (!player.on) { const a = time * (still ? 0 : .045); player.fly = [-8.6 + Math.sin(a) * 2.2, 1.8 + Math.sin(a * .7) * .15, 23.5 - Math.cos(a) * 1.2 + 1.2]; player.look(...player.fly, 2.2, 4.3, 0); fov = W / H < 1 ? 66 : 46; }
    player.update(dt, tram); if (Math.abs(cam.fov - fov) > .01) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 6)); cam.updateProjectionMatrix(); }
    if (player.on && player.keys.KeyW && fov < 55 && !player.ride) fov = 62;
    // boarding
    let label = null; actF = null; if (player.on && tram.stopped && tram.visible) { const dx = player.p.x - tram.pos.x, dz = player.p.z - tram.pos.z; if (player.ride) { label = 'Step off'; actF = () => { const side = tram.at === 'A' ? -1 : 1, yw = Math.atan2(tram.dir.x, tram.dir.z), px = Math.cos(yw), pz = -Math.sin(yw); const s = tram.at === 'A' ? 1 : 1; const q = { x: tram.pos.x + px * 1.6 * s + tram.dir.x * 3, z: tram.pos.z + pz * 1.6 * s + tram.dir.z * 3 }; player.ride = null; player.p.set(q.x, 0, q.z); player.y = surfH(q.x, q.z, 3); }; } else if (!player.fly && Math.abs(dx * tram.dir.z - dz * tram.dir.x) < 2.6 && Math.abs(dx * tram.dir.x + dz * tram.dir.z) < 5.6) { label = tram.retired ? 'Climb aboard the abandoned car' : 'Board the tram'; actF = () => { const f = dx * tram.dir.x + dz * tram.dir.z; player.ride = { x: 0, z: f > 0 ? 3.1 : -3.1 }; if (!tram.retired) tram.hold = Math.min(Math.max(tram.hold, 3), 6); }; } }
    if (act.dataset.l !== (label || '')) { act.dataset.l = label || ''; act.hidden = !label; act.textContent = label ? (coarse ? label : `E   ${label}`) : ''; }
    if (tram.bell) { tram.bell = false; sound.bell(cam.position.distanceTo(tram.pos)); }
    const inside = Math.abs(cam.position.x) < 4.3 && cam.position.z < 0 && cam.position.z > -9; sound.update(decay, tram, cam, time, inside);
    const riding = player.ride && (tram.state === 'away' || tram.s > 0 && (tram.s < 12 || tram.s > (ext.len ??= tram.stops.SB + 82))); fade += ((riding ? 0 : 1) - fade) * (1 - Math.exp(-dt * (riding ? 2.2 : 1.6)));
    tick(); shadowT += raw; if (lastShadow !== decay || (tram.visible && tram.v > .01 && shadowT > 30) || shadowT > 1500) { renderer.shadowMap.needsUpdate = true; lastShadow = decay; shadowT = 0; }
    const e = 1 - Math.exp(-dt * 3.2); post_.uSil.value += ((grade === 'silver' ? 1 : 0) - post_.uSil.value) * e; post_.uAut.value += ((grade === 'autochrome' ? 1 : 0) - post_.uAut.value) * e; if (time < .3) { post_.uSil.value = grade === 'silver' ? 1 : 0; post_.uAut.value = grade === 'autochrome' ? 1 : 0; }
    // the eye opens up indoors
    const exT = env.ex * (inside && cam.position.y > S.F ? lerp(1.8, 1.45, decay) : player.ride ? 1.25 : (cam.position.z < -9 && cam.position.z > -27 && cam.position.x > -1 && cam.position.x < 4.6) ? 1.3 : 1); post_.uEx.value += (exT - post_.uEx.value) * (1 - Math.exp(-dt * 1.8)); post_.uFade.value = fade;
    renderer.info.reset(); post.render(scene, env.si * .28);
    if (raw < 200) { ft += (raw - ft) * .04; if (time > 4) { if (ft > 24 && scale > .7 && ++slow > 50) { scale = Math.max(.7, scale * .85); slow = 0; size(); } else if (ft <= 24) slow = 0; } } ext.ft = ft; ext.scale = scale;
  };
  requestAnimationFrame(frame);
}
boot().catch(e => { console.error(e); fail('Something went wrong while building the station: ' + e.message); });
