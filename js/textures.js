// Every surface is baked on the GPU at load: albedo + height in one texture, normal + roughness + cavity in another.
import * as THREE from 'three';

const NOISE = /* glsl */`
float h21(vec2 p){ uvec2 q=uvec2(ivec2(floor(p*64.+.5)))*1664525u+1013904223u; q.x+=q.y*1664525u; q.y+=q.x*1664525u; q^=q>>16u; q.x+=q.y*1664525u; q.y+=q.x*1664525u; q^=q>>16u; return float(q.x>>8u)/16777216.; }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n+7.1)); }
float vn(vec2 p,vec2 per){ // value noise that repeats after per cells on each axis
  vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  #define H(o) h21(mod(i+o,per)+.37)
  return mix(mix(H(vec2(0)),H(vec2(1,0)),f.x),mix(H(vec2(0,1)),H(vec2(1)),f.x),f.y); }
float vn(vec2 p,float per){ return vn(p,vec2(per)); }
float fbm(vec2 uv,float per,int oct){ float a=.5,s=0.,n=0.; for(int i=0;i<8;i++){ if(i>=oct)break; s+=a*vn(uv*per+float(i)*per*3.,per); n+=a; a*=.52; per*=2.; } return s/n; }
vec3 voro(vec2 uv,float per,float jit){ vec2 p=uv*per,i=floor(p),f=fract(p); float d1=9.,d2=9.,id=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y); vec2 c=mod(i+o,per); vec2 r=o+.5+(h22(c+3.3)-.5)*jit-f; float d=dot(r,r); if(d<d1){d2=d1;d1=d;id=h21(c+9.1);} else if(d<d2)d2=d; }
  return vec3(sqrt(d1),sqrt(d2),id); }
`;
const KINDS = {
  noise: `return vec4(fbm(uv,4.,6), fbm(uv+.3,16.,5), 1.-abs(2.*fbm(uv+.7,6.,6)-1.), fbm(uv+.1,64.,3));`,
  brick: `vec2 g=vec2(uv.x*4.,uv.y*16.); float row=floor(g.y); g.x+=mod(row,2.)*.5; vec2 id=vec2(mod(floor(g.x),4.),row); vec2 f=fract(g);
    float w=(fbm(uv,32.,3)-.5)*.05; vec2 e=min(f,1.-f)*vec2(.30,.075); float ed=min(e.x,e.y)+w*.05;
    float m=smoothstep(.0035,.0075,ed); float r=h21(id+1.7),r2=h21(id+8.1); float gr=fbm(uv,64.,3),lo=fbm(uv,8.,4);
    vec3 b=mix(vec3(.40,.135,.085),vec3(.56,.235,.15),r); b=mix(b,vec3(.27,.10,.085),step(.86,r2)*.8); b*=.72+.5*gr; b=mix(b,b*.7,smoothstep(.55,.75,lo)*.5);
    float pit=smoothstep(.68,.76,vn(uv*96.,96.)); b*=1.-.35*pit; vec3 mo=vec3(.52,.47,.40)*(.65+.5*gr);
    return vec4(mix(mo,b,m), mix(.18+.1*gr, .72+.14*r-.18*pit+.1*gr, m));`,
  stone: `float lo=fbm(uv,4.,6),hi=fbm(uv,48.,4); float pit=smoothstep(.72,.9,vn(uv*150.,150.))*smoothstep(.5,.75,lo); float cr=smoothstep(.985,1.,1.-abs(2.*fbm(uv+.2,5.,5)-1.));
    vec3 c=mix(vec3(.72,.67,.56),vec3(.88,.84,.74),lo); c*=.9+.18*hi; c*=1.-.16*pit; return vec4(c, .6+.18*hi-.14*pit-.2*cr);`,
  wood: `float g=fbm(vec2(uv.x,uv.y*.0625+.0),32.,4); vec2 q=vec2(uv.x*24.+(fbm(uv,4.,4)-.5)*2.,uv.y*2.); float s=vn(vec2(q.x*3.,q.y),vec2(72.,2.)); float fi=.6*vn(vec2(uv.x*180.,uv.y*5.),vec2(180.,5.))+.4*vn(vec2(uv.x*320.,uv.y*9.),vec2(320.,9.));
    float cr=smoothstep(.84,.93,vn(vec2(uv.x*64.,uv.y*2.),vec2(64.,2.)))*.75; float v=.45*s+.35*fi+.2*g; vec3 c=mix(vec3(.345,.30,.25),vec3(.53,.48,.41),v); c*=1.-.6*cr; return vec4(c,.35+.5*v-.45*cr);`,
  plaster: `float lo=fbm(uv,3.,6),hi=fbm(uv,40.,4); return vec4(vec3(.80,.755,.66)*(.86+.2*lo+.06*hi), .5+.2*hi+.2*lo);`,
  dirt: `float lo=fbm(uv,4.,6),hi=fbm(uv,64.,3); vec3 v=voro(uv,26.,.9),v2=voro(uv+.37,60.,.9); float st=smoothstep(.42,.12,v.x)*step(.62,v.z); float st2=smoothstep(.45,.1,v2.x)*step(.5,v2.z);
    vec3 c=mix(vec3(.34,.285,.21),vec3(.50,.43,.33),lo)*(.75+.45*hi); c=mix(c,mix(vec3(.46,.43,.38),vec3(.66,.61,.53),v.z)*(.8+.3*hi),st); c=mix(c,vec3(.55,.5,.42)*(.6+.6*v2.z),st2*.6*(1.-st)); return vec4(c,.3+.12*lo+.1*hi+.42*st+.18*st2);`,
  soil: `float lo=fbm(uv,5.,6),hi=fbm(uv,64.,4),st=vn(vec2(uv.x*90.+3.*lo,uv.y*30.),vec2(90.,30.)); vec3 c=mix(vec3(.17,.135,.085),vec3(.30,.245,.155),lo)*(.6+.8*hi); c=mix(c,vec3(.24,.27,.11)*(.6+.7*st),smoothstep(.42,.62,fbm(uv+.5,6.,5))); return vec4(c,.3+.4*hi+.2*st);`,
  cobble: `vec2 p=uv*vec2(20.); float ax=fract(uv.x*2.)-.5; p.y+=(1.-4.*ax*ax)*2.2; p.y=p.y; float row=floor(p.y); p.x+=.5*mod(row,2.)+.18*(h21(vec2(mod(row,20.),2.))-.5); vec2 id=vec2(mod(floor(p.x),20.),mod(row,20.)); vec2 f=fract(p)-.5; f+=(h22(id)-.5)*.10;
    vec2 q=abs(f)-vec2(.34)+.12; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.12; float r=h21(id+4.2),hi=fbm(uv,64.,4); float m=smoothstep(.035,-.05,d); float dome=smoothstep(.05,-.3,d);
    vec3 c=mix(vec3(.30,.295,.28),vec3(.50,.47,.425),r)*(.7+.5*hi); vec3 j=vec3(.23,.195,.14)*(.6+.7*hi); return vec4(mix(j,c,m), .12+.1*hi+m*(.35+.3*dome+.12*r));`,
  litter: `vec3 col=vec3(.085,.06,.04)*(.6+.8*fbm(uv,48.,3)); float ht=.05;
    for(int L=0;L<5;L++){ float per=9.+float(L)*1.; vec2 p=uv*per+float(L)*.37; vec2 i=floor(p),f=fract(p);
      for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y); vec2 c=mod(i+o,per)+float(L)*17.; vec2 h=h22(c),k=h22(c+31.7); vec2 q=f-o-.5-(h-.5)*.9; float a=k.x*6.283,ca=cos(a),sa=sin(a); q=mat2(ca,-sa,sa,ca)*q;
        float len=.42+.22*k.y; float t=q.x/len*.5+.5; float wd=.23*len*2.*pow(max(sin(3.1416*clamp(t,0.,1.)),0.),.8)*(1.-.35*t); float dn=abs(q.y)-wd*(1.+.12*sin(t*40.)); float in_=smoothstep(.012,-.012,dn)*step(0.,t)*step(t,1.);
        float rib=smoothstep(.02,.0,abs(q.y)); float ve=smoothstep(.35,.0,abs(fract(t*7.-abs(q.y)*4.)-.5)); vec3 lc=mix(vec3(.27,.13,.05),vec3(.55,.32,.12),h21(c+2.)); lc=mix(lc,vec3(.58,.43,.17),step(.8,h21(c+5.))); lc=mix(lc,vec3(.20,.12,.075),step(.62,h21(c+6.))); lc*=.72+.5*fbm(uv+h,32.,3); lc*=1.-.25*rib-.1*ve;
        float hh=.15+float(L)*.15+.10*(k.y-.5)+.12*q.y/len; if(in_>.5){ col=mix(col*.6,lc,in_); ht=hh; } } }
    return vec4(col,ht);`,
  bark: `vec2 q=vec2(uv.x*10.+1.6*(fbm(uv,5.,4)-.5),uv.y*3.); vec3 v=voro(uv+vec2(.10,.06)*(fbm(uv,6.,5)-.5),13.,1.),v2=voro(uv+.4+vec2(.08,.0)*(fbm(uv,9.,4)-.5),23.,1.); float cr=smoothstep(.0,.30,v.y-v.x)*(.65+.35*smoothstep(0.,.25,v2.y-v2.x)); float hi=fbm(vec2(uv.x,uv.y),40.,4); float st=vn(vec2(uv.x*50.,uv.y*8.),vec2(50.,8.)); vec3 c=mix(vec3(.17,.145,.12),vec3(.34,.30,.25),cr*(.5+.5*hi)); c*=.75+.4*st; return vec4(c,cr*.65+.25*hi*st);`,
};
export const SPEC = { // roughness at height 0 and 1, normal strength
  noise: [1, 1, 0], brick: [0.98, 0.84, 5], stone: [0.95, 0.8, 2.2], wood: [0.92, 0.72, 2.4], plaster: [0.95, 0.88, 1.6], dirt: [0.98, 0.9, 4], soil: [1, 0.95, 4], cobble: [0.95, 0.66, 5], litter: [0.95, 0.72, 5], bark: [1, 0.9, 6],
};
export function bakeTextures(renderer, onStep) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), cam = new THREE.Camera(), sc = new THREE.Scene(); quad.frustumCulled = false; sc.add(quad);
  const an = Math.min(8, renderer.capabilities.getMaxAnisotropy()), T = {};
  const rt = n => { const r = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); r.texture.anisotropy = an; return r; };
  const vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
  const draw = (m, t) => { quad.material = m; renderer.setRenderTarget(t); renderer.render(sc, cam); m.dispose(); };
  for (const k in KINDS) {
    const n = k === 'noise' ? 512 : 1024, a = rt(n);
    draw(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: vs, fragmentShader: `varying vec2 vUv; ${NOISE} vec4 S(vec2 uv){ ${KINDS[k]} } void main(){ vec4 c=S(vUv); ${k === 'noise' ? '' : 'c.rgb=sqrt(max(c.rgb,0.));'} gl_FragColor=c; }` }), a);
    T[k] = a.texture;
    if (k !== 'noise') {
      const b = rt(n), [r0, r1, str] = SPEC[k];
      draw(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: a.texture } }, vertexShader: vs, fragmentShader: `varying vec2 vUv; uniform sampler2D t; void main(){ float e=1./${n}.; float h=textureLod(t,vUv,0.).a;
        float dx=textureLod(t,vUv+vec2(e,0.),0.).a-textureLod(t,vUv-vec2(e,0.),0.).a, dy=textureLod(t,vUv+vec2(0.,e),0.).a-textureLod(t,vUv-vec2(0.,e),0.).a; float av=textureLod(t,vUv,5.).a;
        vec3 q=normalize(vec3(-dx*${str.toFixed(2)},-dy*${str.toFixed(2)},1.)); gl_FragColor=vec4(q.xy*.5+.5,mix(${r0.toFixed(2)},${r1.toFixed(2)},h),clamp(.82+(h-av)*1.6,0.,1.)); }` }), b);
      T[k + 'N'] = b.texture;
    }
    onStep && onStep(k);
  }
  renderer.setRenderTarget(null);
  return T;
}
