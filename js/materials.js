// Physically based materials whose wear is computed per pixel from the decay slider,
// plus the vertex code that lets individual parts sag, slide, drop off or grow.
import * as THREE from 'three';
import { U, link, S } from './core.js';

// ---- global fog: height fog with sun in-scatter, replaces three's own chunks -------------------------------
export const FOG_GLSL = /* glsl */`
uniform vec3 uFogCol,uFogSun,uSunDir; uniform float uFogDen,uFogH,uTime; uniform sampler2D uNoise;
vec3 applyFog(vec3 col, vec3 w){
  vec3 d=w-cameraPosition; float L=max(length(d),1e-3); vec3 rd=d/L; float b=uFogH, ry=rd.y; ry=abs(ry)<1e-3?1e-3:ry;
  float f=uFogDen*exp(-b*max(cameraPosition.y,-4.))*(1.-exp(-L*ry*b))/(ry*b);
  float m=texture2D(uNoise,w.xz*.012+vec2(uTime*.0035,0.)).r+texture2D(uNoise,w.xz*.031+vec2(0.,w.y*.05-uTime*.002)).r; f*=.45+.55*m;
  float a=1.-exp(-max(f,0.)); float s=pow(max(dot(rd,uSunDir),0.),5.); return mix(col,mix(uFogCol,uFogSun*1.35,s*.75),a);
}`;
const C = THREE.ShaderChunk;
C.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogW;\n#endif`;
C.fog_vertex = `#ifdef USE_FOG\n { vec4 fw=vec4(transformed,1.);\n #ifdef USE_INSTANCING\n fw=instanceMatrix*fw;\n #endif\n vFogW=(modelMatrix*fw).xyz; }\n#endif`;
C.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vFogW;\n ${FOG_GLSL}\n#endif`;
C.fog_fragment = `#ifdef USE_FOG\n gl_FragColor.rgb=applyFog(gl_FragColor.rgb,vFogW);\n#endif`;

// ---- parts: every vertex knows its part's pivot, breaking threshold, seed, mode, resting height ------------
export const PART_GLSL = /* glsl */`
attribute vec4 aPiv; attribute vec4 aMis; uniform float uDecay,uWin;
mat3 rotA(vec3 a,float t){ float c=cos(t),s=sin(t),k=1.-c; return mat3(k*a.x*a.x+c,k*a.x*a.y+a.z*s,k*a.x*a.z-a.y*s,k*a.x*a.y-a.z*s,k*a.y*a.y+c,k*a.y*a.z+a.x*s,k*a.x*a.z+a.y*s,k*a.y*a.z-a.x*s,k*a.z*a.z+c); }
void partXf(inout vec3 p,inout vec3 n){
  float mode=aMis.y; if(mode<.5) return; float seed=aMis.x; vec3 pv=aPiv.xyz;
  if(mode<1.5){ float k=clamp((uDecay-aPiv.w)/(.06*uWin),0.,1.); if(k<=0.) return; float a=seed*6.283; vec3 ax=normalize(vec3(cos(a),.35*sin(a*3.),sin(a)));
    mat3 r=rotA(ax,(1.2+1.1*fract(seed*7.3))*min(1.,k*1.25)); float sc=mix(1.,step(.5,aMis.w),smoothstep(.93,1.,k));
    p=r*(p-pv)*sc+pv; n=r*n; float fy=max(pv.y-aMis.z,0.); p.y-=fy*k*k; p.xz+=vec2(cos(a),sin(a))*k*.18*min(fy,3.); }
  else if(mode<2.5){ float k=clamp((uDecay-aPiv.w)/.02,0.,1.); p=mix(p,pv,k); }
  else if(mode<3.5){ float k=smoothstep(aPiv.w,1.05,uDecay); vec3 ax=aMis.z<.5?vec3(1,0,0):(aMis.z<1.5?vec3(0,1,0):vec3(0,0,1)); mat3 r=rotA(ax,aMis.w*k); p=r*(p-pv)+pv; n=r*n; }
  else if(mode<4.5){ float k=smoothstep(aPiv.w,aPiv.w+.14,uDecay); p=mix(pv,p,k); }
  else { float k=clamp((uDecay-aPiv.w)/(.07*uWin),0.,1.); if(k<=0.) return; float a1=min(k*2.2,1.); vec3 h=mode<5.5?vec3(1,0,0):(mode<6.5?vec3(-1,0,0):(mode<7.5?vec3(0,0,1):vec3(0,0,-1)));
    vec3 dn=normalize(vec3(h.x,-${S.PITCH.toFixed(2)},h.z)); mat3 r=rotA(vec3(-h.z,0.,h.x),-3.*max(0.,k-.45)); vec3 e=pv+dn*aMis.w*a1; float t=max(0.,(k-.45)/.55); vec3 q=e+h*t*.9; q.y=mix(e.y,aMis.z,t*t); float keep=step(fract(seed*13.7),.22);
    p=(rotA(vec3(0,1,0),seed*5.*t)*(r*(p-pv)))*mix(1.,keep,smoothstep(.95,1.,k))+q; n=r*n; }
}`;

// Sky visibility: cheap analytic occlusion for indoor spaces and the tram, applied to ambient light only.
export const SKYVIS = /* glsl */`
uniform mat4 uTram;
float skyVis(vec3 w,vec3 n){
  vec3 p=w+n*.12; float v=1.;
  if(p.y>${(S.F - .1).toFixed(2)}&&p.y<${(S.F + 4.7).toFixed(2)}&&abs(p.x)<4.32&&p.z<-.18&&p.z>-8.82){ float e=min(min(4.32-abs(p.x),-.18-p.z),p.z+8.82); v=.46+.22*exp(-e*.7); }
  float cx=smoothstep(-1.,5.6,p.x); if(p.x>-.95&&p.x<5.4&&p.z<-9.&&p.z>-27.&&p.y<6.2) v=min(v,.30+.6*cx);
  vec2 o=p.xz-vec2(0.,${S.POR.z.toFixed(2)}); if(p.y>${(S.F - .1).toFixed(2)}&&p.y<7.1&&dot(o,o)<6.) v=min(v,.42+.4*smoothstep(1.,6.,dot(o,o)));
  vec3 t=(uTram*vec4(w,1.)).xyz; vec3 q=abs(t)-vec3(1.0,0.,4.45);
  if(q.x<1.2&&q.z<1.2){ float under=(1.-smoothstep(-.5,.75,q.x))*(1.-smoothstep(-.4,.7,q.z))*(1.-smoothstep(.0,.95,t.y))*step(-.4,t.y); v*=1.-.82*under; vec3 tn=t; if(q.x<-.06&&q.z<-.06&&t.y>.8&&t.y<3.) v=min(v,.42); }
  return v;
}`;
const SURF_PARS = /* glsl */`
uniform float uDecay,uWet; uniform sampler2D tA,tN,tB,tBN; varying vec3 vOP,vON,vCol,vGr; varying float vSeed; uniform mat3 normalMatrix;
vec3 sN; float sR,sM,sC;
vec2 buv(vec3 p,vec3 n){ vec3 a=abs(n); return a.y>a.x&&a.y>a.z?p.xz:(a.x>a.z?p.zy:p.xy); }
vec3 tan3(vec3 n,vec2 d){ vec3 a=abs(n); return a.y>a.x&&a.y>a.z?vec3(d.x,0.,d.y):(a.x>a.z?vec3(0.,d.y,d.x):vec3(d.x,d.y,0.)); }
vec3 gA,gB; vec2 guv(vec3 p,vec3 n){ gA=normalize(vGr); if(abs(dot(gA,n))>.8) gA=abs(n.y)>.8?vec3(1.,0.,0.):vec3(0.,1.,0.); gB=normalize(cross(n,gA)); gA=cross(gB,n); return vec2(dot(p,gB),dot(p,gA)*.5); }
vec3 gtan(vec2 d){ return gB*d.x+gA*d.y*.5; }
vec4 tap(sampler2D A,sampler2D N,vec2 uv,out vec4 q){ vec4 c=texture2D(A,uv); c.rgb*=c.rgb; q=texture2D(N,uv); q.xy=q.xy*2.-1.; return c; }
`;
const SURF = {
  brick: `vec2 uv=buv(vOP,vON)/1.2; vec4 q; vec4 c=tap(tA,tN,uv,q); vec3 col=c.rgb*(.92+.25*n1.r); sN=tan3(vON,q.xy); sR=q.z; sC=q.w;
    float gr=smoothstep(.40,.72,n1.g*.5+n2.r*.6); col*=mix(1.,.42,gr*D); float ef=smoothstep(.55,.72,n2.g)*smoothstep(.3,.6,n1.r)*D; col=mix(col,vec3(.50,.46,.41),ef*.45);
    float sp=smoothstep(1.02-.30*D,1.06-.30*D,n1.b*.6+n2.g*.5+.1*h3); sp*=step(.02,D); col=mix(col,col*vec3(.55,.45,.42),sp); sC*=1.-.35*sp; sN*=1.+sp;
    col*=mix(1.,.55,st*D); float ms=smoothstep(.62,.95,n2.r+wetLow*.55)*D; col=mix(col,vec3(.085,.11,.04)*(.6+n2.g),ms*.8);`,
  stone: `vec2 uv=buv(vOP,vON)/1.6; vec4 q; vec4 c=tap(tA,tN,uv,q); vec3 col=c.rgb*vCol; sN=tan3(vON,q.xy); sR=q.z; sC=q.w; col*=.95+.1*n1.r;
    col*=mix(1.,.34,smoothstep(.36,.68,n1.g*.55+n2.r*.5)*D); col*=mix(1.,.45,st*D); float cr=smoothstep(.93,.985,n1.b)*smoothstep(.25,.6,D); col*=1.-.7*cr; sN*=1.+cr*2.;
    float up=max(vON.y,0.); float ms=smoothstep(.55,.85,n2.r*.8+n1.r*.35+up*.35+wetLow*.4)*smoothstep(.15,.9,D); col=mix(col,vec3(.075,.095,.035)*(.55+n2.g),ms*.85); sR=mix(sR,.98,ms);`,
  paint: `vec2 uv=guv(vOP,sGN); vec4 q; vec4 c=tap(tA,tN,uv*1.1+vSeed*7.,q); float pk=n2.g*.42+n3.r*.38+(1.-q.w)*.25+vSeed*.10; float ed=mix(1.25,.40,pow(D,.72)); float pe=smoothstep(ed-.012,ed+.012,pk); float rim=smoothstep(ed-.05,ed,pk)*(1.-pe);
    vec3 pc=vCol*(.93+.14*n2.r); pc=mix(pc,pc*vec3(.80,.77,.70)+.02,D*.8); pc*=mix(1.,.55,smoothstep(.4,.75,n1.g)*D); pc*=mix(1.,.6,st*D); pc*=1.-.5*rim; vec3 wc=c.rgb*mix(1.,.62,n1.r*D);
    vec3 col=mix(pc,wc,pe); sN=gtan(q.xy)*mix(.16,1.,pe); sR=mix(mix(.50,.75,D),q.z,pe); sC=mix(1.,q.w,pe);
    float ms=smoothstep(.75,1.05,n2.r+max(vON.y,0.)*.45)*D; col=mix(col,vec3(.08,.10,.04)*(.6+n2.g),ms*.7);`,
  wood: `vec2 uv=guv(vOP,sGN); vec4 q; vec4 c=tap(tA,tN,uv*.9+vSeed*5.,q); vec3 col=c.rgb*vCol*2.1*(.8+.4*vSeed); col=mix(col,vec3(dot(col,vec3(.33)))*vec3(.92,.90,.86),D*.75); col*=mix(1.,.5,smoothstep(.4,.7,n1.g)*D); sN=gtan(q.xy)*mix(.5,1.2,D); sR=mix(.55,q.z,.3+.7*D); sC=q.w;`,
  metal: `float pk=n2.g*.4+n3.r*.45+n1.r*.2; float ed=mix(1.3,.42,pow(D,.8)); float ru=smoothstep(ed-.05,ed+.03,pk); vec3 rc=mix(vec3(.17,.065,.03),vec3(.44,.20,.075),n3.g*.6+n2.r*.5)*.85; vec3 col=mix(vCol*(.9+.2*n2.r),rc,ru); sN=tan3(vON,(n3.rg-.5)*.6*ru); sR=mix(mix(.42,.7,D),.95,ru); sM=mix(MET,0.,ru); sC=1.; col*=mix(1.,.6,st*D);`,
  slate: `vec3 col=vCol*(.80+.36*n2.r)*(.84+.30*vSeed); float li=smoothstep(.62,.74,n3.g*.5+n2.r*.55)*D; col=mix(col,vec3(.42,.42,.33),li*.55); float ms=smoothstep(.55,.85,n1.r*.7+n2.g*.4)*D; col=mix(col,vec3(.08,.10,.035)*(.5+n2.g),ms*.8); sN=tan3(vON,(n3.rg-.5)*.30); sR=mix(.52,.88,max(ms,li))+.1*n2.g; sC=1.;`,
  plaster: `vec2 uv=buv(vOP,vON); vec4 q; vec4 c=tap(tA,tN,uv*.6,q); vec3 col=c.rgb*vCol; sN=tan3(vON,q.xy)*(.4+D); sR=q.z; sC=1.; float dm=smoothstep(.42,.60,n1.g*.6+n1.r*.5); col=mix(col,col*vec3(.55,.47,.33),dm*D*.9); float rg=smoothstep(.02,.0,abs(n1.g*.6+n1.r*.5-.50)); col*=1.-.35*rg*D;
    float ed=mix(1.2,.60,D); float k=n1.r*.55+n2.g*.35+n1.b*.18; float of=smoothstep(ed-.006,ed+.006,k); float rim=smoothstep(ed-.03,ed,k)*(1.-of); vec4 q2; vec4 b=tap(tB,tBN,uv/1.2,q2); col=mix(col*(1.+.25*rim*D),b.rgb*.62,of); sN=mix(sN,tan3(vON,q2.xy),of); sC=mix(sC,q2.w*.8,of); col*=mix(1.,.6,st*D);`,
};
export function partShader(mat, { kind, wear = 'uDecay', met = '0.0', rmul = 1, tex = {} }) {
  mat.onBeforeCompile = sh => {
    link(sh, { tA: { value: tex.A || null }, tN: { value: tex.N || null }, tB: { value: tex.B || null }, tBN: { value: tex.BN || null } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${PART_GLSL}\nattribute vec3 aCol,aGr; varying vec3 vOP,vON,vCol,vGr; varying float vSeed;`)
      .replace('#include <beginnormal_vertex>', `vGr=aGr; vec3 objectNormal=normal; vec3 xfP=position; vOP=position; vON=normal; vCol=aCol; vSeed=aMis.x; partXf(xfP,objectNormal);`)
      .replace('#include <begin_vertex>', `vec3 transformed=xfP;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n#define MET ${met}\n${SURF_PARS}\n${SKYVIS}`)
      .replace('#include <color_fragment>', `
        float D=${wear}; vec3 sGN=normalize(vON); vec2 bu=buv(vOP,sGN); vec4 n1=texture2D(uNoise,bu*.13+vec2(vOP.y*.07,.3)),n2=texture2D(uNoise,bu*.61+.17),n3=texture2D(uNoise,bu*2.3+vSeed); float h3=n3.a;
        float st=abs(sGN.y)<.5?smoothstep(.50,.68,texture2D(uNoise,vec2((vOP.x+vOP.z)*.75,vOP.y*.05)).g):0.; float wetLow=1.-smoothstep(0.,1.3,vFogW.y-${(0.1).toFixed(1)});
        sM=0.; sC=1.; sN=vec3(0.); sR=.8; ${SURF[kind]}
        sR=mix(sR,sR*.72,uWet*step(.6,sGN.y)); sR*=${rmul.toFixed(2)}; diffuseColor.rgb=max(col,0.);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(sR,.06,1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=sM;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+normalMatrix*sN*faceDirection);')
      .replace('#include <aomap_fragment>', `float sv=skyVis(vFogW,inverseTransformDirection(normal,viewMatrix)); reflectedLight.indirectDiffuse*=sv*sC; reflectedLight.indirectSpecular*=sv*sv*sC; reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(1.12,1.0,.82),step(sv,.7)); reflectedLight.directDiffuse*=mix(1.,sC,.5);`);
  };
  mat.customProgramCacheKey = () => kind + wear + met + rmul;
  return mat;
}
export function depthMat(alphaPatch) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => { link(sh); sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${PART_GLSL}`).replace('#include <begin_vertex>', 'vec3 transformed=position; vec3 xn=vec3(0.,1.,0.); partXf(transformed,xn);'); };
  m.customProgramCacheKey = () => 'partdepth';
  return m;
}

export function makeMaterials(T) {
  const std = o => new THREE.MeshStandardMaterial(o), t = (a, b) => ({ A: T[a], N: T[a + 'N'], B: b && T[b], BN: b && T[b + 'N'] });
  const M = {
    brick: partShader(std(), { kind: 'brick', tex: t('brick') }),
    stone: partShader(std(), { kind: 'stone', tex: t('stone') }),
    paint: partShader(std(), { kind: 'paint', tex: t('wood') }),
    wood: partShader(std(), { kind: 'wood', tex: t('wood') }),
    metal: partShader(std(), { kind: 'metal', met: '0.55' }),
    slate: partShader(std(), { kind: 'slate' }),
    plaster: partShader(std(), { kind: 'plaster', tex: t('plaster', 'brick') }),
  };
  // glass: thin dark reflective film that turns to grime
  M.glass = glassMat('uDecay');
  return M;
}
export function glassMat(wear) {
  const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: .05, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    link(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${PART_GLSL}\nattribute vec3 aCol,aGr; varying vec3 vOP,vON,vCol,vGr; varying float vSeed;`)
      .replace('#include <beginnormal_vertex>', `vGr=aGr; vec3 objectNormal=normal; vec3 xfP=position; vOP=position; vON=normal; vCol=aCol; vSeed=aMis.x; partXf(xfP,objectNormal);`).replace('#include <begin_vertex>', `vec3 transformed=xfP;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\nuniform float uDecay; varying vec3 vOP,vON,vCol; varying float vSeed; ${SKYVIS}`)
      .replace('#include <color_fragment>', `float D=${wear}; vec2 bu=abs(vON.x)>.7?vOP.zy:vOP.xy; vec4 n1=texture2D(uNoise,bu*.5+vSeed),n2=texture2D(uNoise,bu*vec2(2.,.3)+vSeed); float g=clamp(D*(.35+.9*n1.g*n1.r+.5*smoothstep(.45,.7,n2.g)),0.,.9)+.02;
        vec3 vv=normalize(vFogW-cameraPosition); float fr=pow(1.-abs(dot(vv,normalize(vON))),4.); diffuseColor=vec4(mix(vec3(.03,.045,.045),vec3(.36,.34,.29)*(.6+.6*n1.r),clamp(g*1.4,0.,1.)),clamp(.16+.6*fr+g*.85,0.,.95));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.06,.75,g);')
      .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+(n1.xyz-.5)*.03);')
      .replace('#include <aomap_fragment>', 'float sv=skyVis(vFogW,vec3(0.)); reflectedLight.indirectDiffuse*=sv; reflectedLight.indirectSpecular*=max(sv,.35)*1.6;');
  };
  m.customProgramCacheKey = () => 'glass' + wear;
  return m;
}
