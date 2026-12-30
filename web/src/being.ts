import * as THREE from 'three'
import { plate, refine } from './face'
import type { Face, Look } from './face'
import { f, GROUND, HEART, LIB } from './glsl'
import { body, cape, gown, hair, HAND, head, HEM, HIP, SCALP, skin } from './shape'
import type { Skin, Strands } from './shape'
import { NOISE, thin } from './spirit'
import type { Thin } from './spirit'
import { clamp, smooth, Spring } from './spring'
import type { Cue, Tune } from './sfx'
import type { Tree, Voice } from './tree'

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
/** Size close up and size at the shore; `FLOOR` is the height of the ground in units of the model, the hem of the gown lies just above it. */
const SIZE = 0.74, FLOOR = -13.75, TALL = 0.505
/** Close up it floats this much higher than the middle of the memories, so that the shoulders are clear of the ground. `NECK`: the body sits this much closer under the head than it was modelled. */
const LIFT = 0.24
const NECK = 0.5
const THIN = 0.066
type Num = { value: number }
type Own = Record<'uLevel' | 'uSpeed' | 'uOpen' | 'uOn' | 'uLoose' | 'uGone' | 'uUp' | 'uNear' | 'uEye' | 'uBlink' | 'uWide' | 'uTalk' | 'uHear' | 'uLag' | 'uTouch', Num> & { uGaze: { value: THREE.Vector2 } }

/** A mind that has put on a body of glass. Thoughts run through it as light, and what is cloth and hair on others is light on it as well:
 *  the same threads that hang from the tree. No joints, no screws, and it does not touch the ground.
 *  Far away the whole figure hangs above the water; close up head and shoulders are left, in the middle of the memories. The face opens;
 *  behind it is a light, or the face of somebody. */
export class Being {
  readonly group = new THREE.Group()
  readonly ready: Promise<void>
  /** Keep the face open even when the functions are folded away. */
  up = false
  /** Called on the very frame in which something in the picture makes a noise. */
  oncue: (k: Cue, tune?: Tune) => void = () => {}
  /** 0: the whole figure is in the picture, 1: only the face. */
  near = 1
  /** Somebody points at it. */
  touched = false
  private begun = false; private lit = false; private raised = false
  private whole = new THREE.Group(); private trunk = new THREE.Group(); private head = new THREE.Group(); private inside = new THREE.Group()
  private key = new THREE.DirectionalLight(0xdcecff, 0); private dusk = new THREE.DirectionalLight(0x9a7cff, 0); private cold = new THREE.DirectionalLight(0x9cc4ff, 0)
  private built = new Spring(0, 1.5); private open = new Spring(0, 4.2); private power = new Spring(0, 8); private turn = new Spring(0.15, 3); private loose = new Spring(0, 2.4); private wide = new Spring(0, 6)
  private facing = new Spring(0, 1.6); private trail = new Spring(0, 2.1); private feel = new Spring(0, 9); private tilt = new Spring(0, 2.2)
  private look = { x: new Spring(0, 4), y: new Spring(0, 4) }
  private halo: THREE.Mesh; private core: THREE.Mesh
  private face: THREE.Mesh | null = null
  private env: THREE.Texture; private mats: THREE.MeshPhysicalMaterial[] = []; private strands: Thin[] = []; private density = 1; private dress: THREE.Mesh | null = null
  private u: Tree['u'] & Own
  private voice: Voice = 'idle'; private level = 0
  private blink = { at: 2, twice: false }

  constructor(private tree: Tree, gl: THREE.WebGLRenderer) {
    const n = (value = 0) => ({ value })
    this.u = { ...tree.u, uLevel: n(), uSpeed: n(), uOpen: n(), uOn: n(), uLoose: n(), uGone: n(), uUp: n(), uNear: n(1), uEye: n(), uBlink: n(1), uWide: n(), uTalk: n(), uHear: n(), uLag: n(), uTouch: n(), uGaze: { value: new THREE.Vector2() } }
    this.group.position.y = HEART
    this.halo = this.ring(); this.core = this.light(); this.inside.add(this.core)
    this.head.add(this.inside); this.whole.add(this.head, this.trunk); this.group.add(this.whole, this.halo)
    for (const l of [this.key, this.dusk, this.cold]) this.whole.add(l, l.target)
    this.env = studio(gl)
    this.ready = this.grow()
  }

  private async grow() {
    // Between the pieces the page may draw a frame.
    const rest = () => new Promise(r => setTimeout(r))
    await rest(); const h = skin(head, [-0.75, -1.05, -1.0], [0.75, 1.0, 0.85], 0.024)
    await rest(); const b = skin(body, [-2.7, HAND - 0.3, -1.3], [2.7, -0.3, 1.3], 0.07, (x, y, z) => Math.min(body(x, y, z), head(x, y, z)))
    await rest(); const locks = this.locks(hair(3400))
    await rest(); this.dress = this.cloth(gown(4200))
    this.head.add(this.mesh(whole(h), this.glass('head')), locks)
    this.trunk.add(this.mesh(whole(b), this.glass('trunk')), this.dress, this.mantle(cape(1500)))
    this.setDensity(this.density)
    this.built.to = 1
  }
  /** Share of the strands that is drawn; the rest of the figure is always whole. */
  setDensity(v: number) { this.density = v; thin(this.strands, 0.25 + 0.75 * v) }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material) { const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o }

  /** Glass with light in it. It is drawn as a solid thing, so it still hides what is behind it; the depth is in the shading: the eye's ray is
   *  bent at the skin and followed inwards, past threads of thought to one bright place in the middle. */
  private glass(part: 'head' | 'trunk') {
    const m = new THREE.MeshPhysicalMaterial({ color: 0x0a1424, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.55, iridescenceIOR: 1.6, iridescenceThicknessMinimum: 220, iridescenceThicknessMaximum: 520, envMap: this.env, side: THREE.DoubleSide, alphaToCoverage: true })
    this.mats.push(m)
    m.defines = { ...m.defines, [part.toUpperCase()]: '' }
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
uniform float uTime,uLevel,uOpen; attribute float aOpen; varying vec3 vO,vRay,vOn; varying float vOpen;`).replace('#include <begin_vertex>', `#include <begin_vertex>
  vO=position; vOn=normal; vOpen=aOpen; vRay=(inverse(modelMatrix)*vec4(cameraPosition,1.0)).xyz-position;
#ifdef HEAD
  // Opening, the skin of the face lifts off a little before it is gone.
  transformed+=normal*0.07*sin(3.14159*clamp(uOpen,0.0,1.0))*smoothstep(0.0,0.5,position.z);
#else
  transformed+=normal*0.012*sin(uTime*0.8)*smoothstep(1.6,0.2,length(position-vec3(0.0,-3.1,0.0)));
#endif`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
${NOISE}
uniform vec3 uHue; uniform vec2 uGaze; uniform float uTime,uLoose,uLevel,uOpen,uGone,uUp,uNear,uOn,uEye,uBlink,uWide,uTalk,uHear,uTouch,uFocus; varying vec3 vO,vRay,vOn; varying float vOpen;
float gEdge=0.0;
/** How much of itself the body has gathered here: 1 whole, 0 nothing. */
float gathered(vec3 p){
#ifdef HEAD
  float up=mix(-1.4,1.5,uUp), s=1.0-smoothstep(up-0.5,up,p.y);
  // Deep in thought, the back of the crown comes loose.
  return min(s,1.0-0.55*smoothstep(0.45,1.0,uLoose)*smoothstep(0.42,0.86,p.y));
#else
  float up=mix(-8.8,0.4,uUp), s=1.0-smoothstep(up-1.6,up,p.y), arm=smoothstep(0.9,1.5,abs(p.x)+max(0.0,-p.y-5.0)*0.2);
  s=min(s,mix(smoothstep(${f(HIP)},${f(HIP + 1.9)},p.y),smoothstep(${f(HAND + 0.9)},${f(HAND + 3.6)},p.y),arm));
  // Close up only neck and shoulders stay, and they fade towards their ends.
  float low=mix(-9.8,-3.25,uGone); s=min(s,smoothstep(low,low+mix(1.7,1.15,uGone),p.y));
  return min(s,mix(1.0,1.0-smoothstep(1.10,1.80,length(p.xz)),smoothstep(0.35,1.0,uGone)));
#endif
}
/** The face opens from the middle outwards, like a curtain of thin blinds. */
float curtain(vec3 p){
#ifdef HEAD
  float d=length((p.xy-vec2(0.0,-0.05))/vec2(0.45,0.66)), front=gl_FrontFacing?smoothstep(-0.10,0.22,p.z):smoothstep(0.12,0.34,p.z);
  return 1.0-front*smoothstep(d-0.10,d+0.50,uOpen*1.42);
#else
  return 1.0;
#endif
}
/** Threads of thought: where two noises are both in the middle, there is a line. */
float nerve(vec3 p){ float a=abs(ns(p)-0.5), b=abs(ns(p.yzx*1.13+17.3)-0.5); return exp(-(a*a+b*b)*150.0); }
float stroke(float d,float w){ float e=fwidth(d); return smoothstep(w+e,w-e*0.2,abs(d)); }`).replace('#include <map_fragment>', `#include <map_fragment>
  float s=gathered(vO), c0=curtain(vO), a=1.0; if(s<=0.02||c0<=0.02) discard;
  if(s<0.985){ 
#ifdef HEAD
    float n=ns(vO*7.0+vec3(0.0,-uTime*0.35,0.0))*0.6+ns(vO*19.0-vec3(0.0,uTime*0.8,0.0))*0.4, e=0.05;
#else
    // The body frays into threads that hang down.
    float n=ns(vec3(vO.x*46.0,vO.y*0.8+uTime*0.10,vO.z*46.0))*0.7+ns(vec3(vO.x*7.0,vO.y*0.5,vO.z*7.0))*0.3, e=0.34;
#endif
     a=smoothstep(n-e,n+e,s*1.16-0.04); gEdge=smoothstep(0.26,0.0,s*1.16-n)*(1.0-smoothstep(0.80,0.985,s));
#ifndef HEAD
    gEdge*=0.22; a*=smoothstep(0.05,0.75,s);
#endif
  }
  if(c0<0.985){ float y=vO.y/${f(THIN)}+0.15*sin(vO.x*3.0), e=fwidth(y), q=abs(fract(y)-0.5), gap=c0*0.5;
    // Too fine to be seen one by one: the same amount of skin, evenly.
    a*=mix(smoothstep(gap+e*0.5,gap-e*0.5,q),c0,smoothstep(0.35,0.7,e)); gEdge=max(gEdge,(1.0-smoothstep(0.75,0.985,c0))*smoothstep(gap-0.16-e,gap,q)); }
  if(a<0.12) discard; diffuseColor.a=a;`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  vec3 lit=mix(uHue,vec3(1.0),0.35), N=normalize(vOn), V=normalize(vRay); float dim=mix(1.0,0.45,uFocus);
  totalEmissiveRadiance+=lit*gEdge*(0.55+0.8*uLevel);
  if(!gl_FrontFacing){ diffuseColor.rgb*=0.2; totalEmissiveRadiance+=uHue*(0.015+0.30*nerve(vO*4.0+vec3(0.0,-uTime*0.15,0.0)))*(0.5+uLevel); }
  else {
    float nv=max(dot(N,V),0.0), rim=pow(1.0-nv,2.6), key=0.5+0.5*dot(N,normalize(vec3(-0.50,0.60,0.62))), cool=max(0.0,dot(N,normalize(vec3(0.90,0.05,-0.10))));
    // What the glass itself scatters: enough to read every feature of the face, no more.
    vec3 c=vec3(0.008,0.022,0.060)+vec3(0.08,0.28,0.56)*key*key*key*0.30+vec3(0.30,0.14,0.80)*cool*cool*0.24; c*=mix(0.35,1.0,vOpen);
    vec3 R=refract(-V,N,0.78);
#ifdef HEAD
    const vec3 CORE=vec3(0.0,0.24,-0.10); const float DEEP=0.13, FINE=3.6, WIDE=9.0;
#else
    const vec3 CORE=vec3(0.0,-3.05,0.02); const float DEEP=0.17, FINE=1.9, WIDE=2.6;
#endif
    vec3 k=CORE-vO; float l=length(k-R*max(0.0,dot(k,R))), inner=exp(-l*l*WIDE), web=0.0, busy=smoothstep(0.3,1.0,uLoose);
    for(int i=0;i<5;i++){ float z=0.04+DEEP*float(i); vec3 q=vO+R*z; float run=0.35+0.65*pow(0.5+0.5*sin(length(q-CORE)*(5.0+FINE)-uTime*(1.6+2.6*busy)-uLevel*3.0),4.0); web+=nerve(q*FINE+vec3(0.0,-uTime*0.05,float(i)*3.1))*run*(1.0-0.15*float(i)); }
    web*=smoothstep(0.10,0.60,nv);
    c+=(uHue*0.8+vec3(0.10,0.10,0.45))*inner*(0.13+0.05*sin(uTime*1.3)+0.26*busy+0.30*uLevel);
#ifdef HEAD
    // The face stays calm; thoughts are behind the forehead.
    web*=mix(0.22+0.3*busy,1.0,smoothstep(0.20,0.50,vO.y)+smoothstep(0.25,-0.05,vO.z));
#endif
    c+=mix(uHue,vec3(0.62,0.45,1.0),0.35+0.3*sin(vO.y*3.0))*web*(0.55+0.7*busy+0.8*uLevel);
    // The edge of the glass splits the light, from blue over violet to rose.
    vec3 film=0.5+0.5*cos(6.2832*(vec3(0.02,0.36,0.62)+rim*0.55+N.y*0.32+vO.y*0.10+0.35*ns(vO*1.4+uTime*0.06))); film=film*vec3(0.52,0.78,1.20)+vec3(0.02,0.10,0.22);
    c+=film*rim*(1.15+0.5*uTouch+0.5*uHear)+film*pow(1.0-nv,1.2)*0.10;
#ifdef HEAD
    if(vO.z>0.0){
      float x=abs(vO.x), front=smoothstep(0.10,0.35,N.z);
      // Fine lines that run from the parting over the temples and down the cheeks. Listening, light runs along them inwards, speaking outwards.
      float way=vO.y*2.2+uTime*(uTalk-uHear*1.6-0.35), pulse=0.22+pow(0.5+0.5*sin(way*3.0),10.0)*(0.9+1.5*uLevel);
      float ch=stroke(x-(0.335+0.045*sin(vO.y*5.5+0.4)),0.0022)*smoothstep(-0.56,-0.36,vO.y)*smoothstep(0.34,0.18,vO.y)+stroke(x-(0.375+0.040*sin(vO.y*5.5+0.1)),0.0015)*smoothstep(-0.40,-0.22,vO.y)*smoothstep(0.26,0.10,vO.y)*0.6;
      float top=stroke(vO.x,0.0024)*smoothstep(0.21,0.30,vO.y)*smoothstep(0.70,0.50,vO.y), gem=stroke(abs(vO.x)*1.7+abs(vO.y-0.205)-0.030,0.0035)+exp(-dot(vec2(vO.x*1.7,vO.y-0.205),vec2(vO.x*1.7,vO.y-0.205))*2600.0)*(0.7+uLevel);
      c+=lit*(ch*pulse*0.5+top*pulse+gem*0.9)*front*uEye*0.8;
      // Two lights in the glass. They look, blink, and grow round when it listens.
      vec2 g=vec2(x-0.205,vO.y-0.004); g.y-=g.x*0.16; float w=0.108, t=clamp(abs(g.x)/w,0.0,1.0), arc=1.0-t*t, high=(0.036+0.014*uWide)*uBlink*arc, below=(0.022+0.010*uWide)*uBlink*arc, e=fwidth(g.y)*1.2;
      float open=smoothstep(-e,e,high-g.y)*smoothstep(-e,e,g.y+below)*step(abs(g.x),w), lash=smoothstep(0.0035+e,0.0035,abs(g.y-high))*(1.0-t*t*t)*step(abs(g.x),w);
      vec2 ey=vec2(vO.x-sign(vO.x)*0.200-uGaze.x*0.8,vO.y-0.010-uGaze.y*0.6); float r=length(ey), er=fwidth(r), iris=smoothstep(0.040+er,0.040-er,r), hole=smoothstep(0.013+er,0.013-er,r), ray=0.6+0.4*sin(atan(ey.y,ey.x)*22.0);
      vec3 eye=uHue*0.10+iris*(uHue*(0.45+0.35*ray)+vec3(0.5)*smoothstep(0.030,0.040,r))+hole*vec3(0.9);
      c=mix(c,eye,open*uEye); c+=(mix(uHue,vec3(1.0),0.5)*lash*0.85+uHue*exp(-dot(g/vec2(0.15,0.09),g/vec2(0.15,0.09)))*(0.13+0.10*uWide+0.12*uTouch))*uEye;
      // Words are light between the lips.
      vec2 m=vec2(vO.x,vO.y+0.527)/vec2(0.075+0.045*uLevel,0.009+0.022*uLevel); c+=lit*exp(-dot(m,m))*(0.10+uLevel*1.3)*uTalk*uOn*(1.0-uOpen);
    }
#endif
    totalEmissiveRadiance+=c*dim;
  }`).replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  if(!gl_FrontFacing){ material.clearcoat=0.0; material.iridescence=0.0; material.roughness=1.0; }
#ifdef HEAD
  // No hard reflections under the eyes and on the nose: they would be read before the look is.
  else { vec2 m0=vec2((abs(vO.x)-0.16)/0.20,(vO.y+0.08)/0.24); float soft_=exp(-dot(m0,m0))*step(0.0,vO.z); material.clearcoat*=1.0-0.88*soft_; material.roughness=mix(material.roughness,0.55,soft_); }
#endif`)
    }
    m.customProgramCacheKey = () => 'being-' + part
    return m
  }

  /** Threads of light, the same kind that hangs from the tree. `place` gives the point at 0..1 of a strand. */
  private threads(s: Strands, seg: number, place: string, shade: string) {
    const g = new THREE.InstancedBufferGeometry(), v: number[] = [], ix: number[] = []
    for (let i = 0; i <= seg; i++) v.push(i / seg, -1, 0, i / seg, 1, 0)
    for (let i = 0; i < seg; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3)
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.instanceCount = s.count
    g.setAttribute('root', new THREE.InstancedBufferAttribute(s.root, 4)); g.setAttribute('flow', new THREE.InstancedBufferAttribute(s.flow, 4))
    this.strands.push({ geo: g, all: s.count })
    const o = this.mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide,
      vertexShader: `${LIB}
uniform float uLoose,uLevel,uSpeed,uGone,uUp,uNear,uTalk,uHear,uLag; attribute vec4 root,flow; varying float vS,vT,vA,vSeed; varying vec3 vC;
${place}
void main(){ float t=position.x; vec3 p=along(t); vS=position.y; vT=t; vSeed=flow.w; float z=max(0.1,distance((modelMatrix*vec4(p,1.0)).xyz,cameraPosition));
  gl_Position=ribbon(p,along(t+0.02),position.y,clamp(8.5/z,0.6,1.7)*(0.7+0.6*flow.w)); float far=1.0-uNear; vA=uFade*mix(1.0,0.35,uFocus)*(1.0+1.3*wave((modelMatrix*vec4(p,1.0)).xyz));
  ${shade} }`,
      fragmentShader: `uniform float uTime,uLevel,uTalk,uHear,uLoose,uNear; varying float vS,vT,vA,vSeed; varying vec3 vC;
void main(){ float bead=pow(0.5+0.5*cos(6.2832*(vT*(14.0+9.0*vSeed)+vSeed*7.0)),6.0), run=pow(fract(vT*0.7-uTime*(0.09+0.10*uTalk+0.12*uLoose)+vSeed*13.0),14.0), tip=smoothstep(0.93,1.0,vT);
  // Each strand covers a little of what is behind it: a thousand of them are thick, but never burnt out.
  float a=vA*smoothstep(1.0,0.15,abs(vS)); if(a<0.004) discard;
  float l=0.20+0.30*vT+0.35*bead*vT+run*(0.9+1.8*uLevel)+tip*0.9; gl_FragColor=vec4((vC*l+vec3(0.8,0.85,1.0)*(run*0.35+tip*0.25))*a*0.62,a*mix(0.42,0.58,uNear)); }` }))
    o.renderOrder = 4
    return o
  }
  /** Hair: over the scalp to the side or the back of the head, then down, as if under water. When the head turns it comes after; in thought it rises. */
  private locks(s: Strands) {
    const c = SCALP.at, r = SCALP.size
    return this.threads(s, 26, `
vec3 lie(float az,float el,float up){ return vec3(${c.map(f).join(',')})+vec3(sin(az)*cos(el),sin(el),cos(az)*cos(el))*(vec3(${r.map(f).join(',')})+up); }
vec3 along(float t){ float own=flow.w, k=min(t/0.30,1.0), d=max(0.0,(t-0.30)/0.70), q=k*k*(3.0-2.0*k);
  vec3 p=lie(mix(root.x,root.z,q),mix(root.y,flow.x,k*k),0.012+0.05*flow.y+0.05*q*own); float len=root.w*mix(5.6,2.35,uNear), w=uTime*0.55+flow.z*31.0, calm=1.0-0.6*uHear;
  vec2 o=normalize(vec2(sin(root.z),cos(root.z)-0.35)); float out_=(0.10+0.50*own*own+0.30*flow.z)*sqrt(d)*(0.75+0.9*uLoose);
  p.y-=len*d*(1.0-0.20*uLoose)-0.10*sin(3.1416*d)*uLoose; p.xz+=o*out_; p.z-=0.30*d*(1.0-0.5*uNear);
  float amp=(0.04+0.17*d)*d*calm*(1.0+0.8*uLoose); p.x+=amp*(sin(w+d*4.2)+0.5*sin(w*1.9+d*8.0+own*3.0)); p.z+=amp*(cos(w*0.8+d*3.6)+0.5*cos(w*1.6+d*7.0+own*4.0));
  p.xz+=vec2(sin(own*40.0),cos(own*40.0))*0.05*d; float a=uLag*d*(0.6+0.4*own), e=cos(a), g=sin(a); p.xz=vec2(e*p.x+g*p.z,-g*p.x+e*p.z); return p; }`,
      `vC=mix(mix(uHue,vec3(0.22,0.42,1.0),0.45),vec3(0.60,0.26,1.0),smoothstep(0.15,1.0,t*0.8+flow.z*0.45-0.1)); vA*=smoothstep(0.55,1.0,uUp+0.25*(1.0-t))*(0.45+0.55*sin(flow.z*50.0+uTime*0.3)*sin(flow.z*50.0+uTime*0.3))*smoothstep(0.0,0.05,t)*mix(1.0,1.0-smoothstep(0.62,1.0,t),uNear)*mix(0.55,1.0,uNear);`)
  }
  /** The gown falls in folds that wander, and lies down in a wide circle above the ground. */
  private cloth(s: Strands) {
    return this.threads(s, 24, `
vec3 along(float t){ float own=flow.w, w=uTime*0.45, a=atan(flow.x,flow.y), fold=0.5+0.5*sin(a*9.0+sin(w*0.7+a*2.0)*0.8+t*1.6), swing=flow.z*(0.45+0.75*fold); vec3 p=root.xyz; float len=root.w*min(1.0,uUp*1.6);
  float down=t-0.10*t*t*t*step(5.0,root.w); p.y-=len*down; p.xz+=flow.xy*swing*(0.22*t+0.78*pow(t,2.6));
  float amp=(0.05+0.16*t)*t*(1.0+0.7*uLoose); p.x+=amp*(sin(w+p.y*0.9+a)+0.5*sin(w*2.1+p.y*1.7+own*4.0)); p.z+=amp*(cos(w*0.8+p.y*0.8+a)+0.5*cos(w*1.7+p.y*1.5+own*5.0));
  p.xz+=vec2(sin(own*40.0),cos(own*40.0))*0.07*t; p.y=max(p.y,${f(HEM)}+0.12*own); return p; }`,
      `float b=sin(a_(flow.xy)*9.0+sin(uTime*0.315+a_(flow.xy)*2.0)*0.8+t*1.6); vC=mix(mix(uHue,vec3(0.16,0.42,1.0),0.5),vec3(0.60,0.24,1.0),smoothstep(0.1,1.0,t*0.85+0.25*b)); vA*=(1.0-smoothstep(0.0,0.6,uGone))*smoothstep(0.0,0.35,uUp)*(0.35+0.65*pow(0.5+0.5*b,2.0))*smoothstep(0.0,0.10,t);`.replaceAll('a_(flow.xy)', 'atan(flow.x,flow.y)'))
  }
  /** Over the shoulders lies a cape. It stays when the rest of the gown is gone, and hides where the body ends. */
  private mantle(s: Strands) {
    return this.threads(s, 20, `
vec3 along(float t){ float own=flow.w, w=uTime*0.5, a=atan(flow.x,flow.y); vec3 p=root.xyz; float q=sqrt(t+0.0004)-0.02, len=root.w*mix(3.4,1.0,uNear);
  p.xz+=flow.xy*flow.z*(0.85*q+0.35*t*t); p.y+=0.05*sin(3.1416*min(1.0,t*2.0))-len*t*(0.35+0.65*t);
  float amp=0.07*t*t*(1.0+0.8*uLoose); p.x+=amp*(sin(w+a*2.0+t*3.0)+0.6*sin(w*2.0+own*6.0)); p.z+=amp*(cos(w*0.8+a*2.0+t*3.0)+0.6*cos(w*1.7+own*5.0)); return p; }`,
      `float b=0.5+0.5*sin(root.x*7.0+atan(flow.x,flow.y)*2.0+uTime*0.2); vC=mix(mix(uHue,vec3(0.18,0.42,1.0),0.5),vec3(0.58,0.26,1.0),smoothstep(0.2,1.0,t*0.8+0.3*b)); vA*=smoothstep(0.55,0.95,uUp)*(0.30+0.70*b*b)*smoothstep(0.0,0.12,t)*smoothstep(1.0,0.70,t)*mix(0.7,0.9,uNear);`)
  }
  /** Its voice: a crown of fine rays around the head. Listening they lean inwards, speaking they reach out, thinking a light goes round.
   *  It lies behind the back of the head, or it would cut through. */
  private ring() {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main(){ vP=position.xy*1.75; vec4 m=modelViewMatrix*vec4(0.0,0.0,0.0,1.0); m.xy+=vP; m.z-=0.92; gl_Position=projectionMatrix*m; }',
      fragmentShader: `${NOISE} uniform vec3 uHue; uniform float uTime,uSpeed,uLevel,uOn,uFocus,uApart,uTalk,uHear,uLoose,uTouch; varying vec2 vP;
float line(float d,float w){ float e=fwidth(d); return smoothstep(w+e,w,abs(d)); }
void main(){ float d=length(vP); if(d>1.74) discard; float a=atan(vP.x,vP.y), n=a*28.6479, i=floor(n+0.5), side=abs(i)/90.0, busy=smoothstep(0.4,1.0,uLoose);
  vec3 tint=mix(uHue,vec3(0.55,0.32,1.0),smoothstep(0.1,0.9,side)); float R=1.22-0.05*uHear;
  // One ray every two degrees, the same on both sides: low voices at the bottom, high ones at the top.
  float tone_=ns(vec3(side*14.0,uTime*3.2,1.0)), long_=0.018+0.02*sin(side*40.0-uTime*0.9)*sin(side*40.0-uTime*0.9)+uLevel*tone_*tone_*0.62+0.05*uTouch, out_=mix(1.0,-0.6,uHear*(1.0-uTalk)), q=(d-R)/(long_*out_);
  float ray=line((n-i)*0.0349*d,0.0032)*step(0.0,q)*smoothstep(1.0,0.2,q)*(0.55+0.8*uLevel);
  float orbit=pow(0.5+0.5*cos(a-uSpeed*0.8),40.0)+pow(0.5+0.5*cos(a+uSpeed*0.55+2.0),60.0);
  float g=ray+line(d-R+0.028*out_,0.0022)*(0.16+0.35*smoothstep(-0.4,1.0,sin(a*2.0+uSpeed*0.3))+orbit*(0.6+1.8*busy))+line(d-R-0.24,0.0012)*0.16*smoothstep(0.2,1.0,sin(a*3.0-uSpeed*0.2));
  // Listening: rings that come in. Speaking: rings that go out.
  float x=fract((d-1.25)*2.2+uTime*(uHear*0.9-uTalk*1.1)); g+=(uHear+uTalk)*0.10*smoothstep(0.06,0.0,abs(x-0.5))*smoothstep(1.25,1.32,d)*smoothstep(1.72,1.4,d)*(0.4+uLevel);
  gl_FragColor=vec4((tint*g*0.95*mix(1.0,0.45,max(uFocus,uApart*0.7))+mix(tint,vec3(1.0),0.1)*(exp(-d*d*1.7)-0.006)*(0.20+0.12*uLevel)*smoothstep(1.74,0.9,d))*uOn,1.0); }` }))
    m.frustumCulled = false; m.renderOrder = 1
    return m
  }
  /** Behind the face: a calm light. */
  private light() {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main(){ vP=uv*2.0-1.0; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform vec3 uHue; uniform float uTime,uLevel,uOpen; varying vec2 vP;
void main(){ float d=length(vP), a=atan(vP.y,vP.x); if(d>1.0) discard;
  float w=0.5+0.5*sin(d*(16.0+4.0*sin(a*2.0+uTime*0.3))-uTime*1.6-uLevel*4.0);
  gl_FragColor=vec4((uHue*(exp(-d*d*4.5)*0.7+w*w*w*0.22*exp(-d*2.0))+vec3(1.0)*exp(-d*d*38.0)*(0.7+uLevel))*uOpen*smoothstep(1.0,0.6,d),1.0); }` }))
    m.position.set(0, 0, 0.1)
    return m
  }

  /** Gather again, from the lowest leaf up to the eyes. */
  assemble(yaw: number) { this.built.jump(0); this.built.to = 1; this.open.jump(0); this.power.jump(0); this.facing.jump(yaw); this.trail.jump(yaw); this.begun = this.lit = this.raised = false }
  setVoice(v: Voice) { this.voice = v }
  setLevel(v: number) { this.level = clamp(v) }
  /** Cast metal: one even gold; the features are cut into it, not painted on. */
  private gilded(map: THREE.Texture, blinds: string) {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xe9a94a, metalness: 1, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.3, envMap: this.env, envMapIntensity: 0.85, map, bumpMap: map, bumpScale: 2.5, side: THREE.DoubleSide, alphaToCoverage: true })
    m.onBeforeCompile = s => {
      s.uniforms.uOpen = this.u.uOpen
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vY;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vY=position.y;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uOpen; varying float vY;${blinds}`)
        .replace('#include <map_fragment>', `vec4 cut=texture2D(map,vMapUv); float a=blinds(vY,cut.g), skin=smoothstep(0.08,0.52,cut.r); if(a<0.12) discard;
  diffuseColor.a=a; diffuseColor.rgb*=mix(vec3(0.13,0.075,0.05),vec3(1.0),skin);`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal=normalize(mix(normal,normalize(normalize(vViewPosition)+vec3(-0.2,0.3,0.0)),cut.b*0.8));')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor=mix(0.62,roughnessFactor,skin);')
    }
    return m
  }
  setFace(f: Face | null, look: Look) {
    if (this.face) {
      const m = this.face.material as THREE.Material & { map?: THREE.Texture | null; uniforms?: { uMap: { value: THREE.Texture } } }
      this.inside.remove(this.face); this.face.geometry.dispose(); m.map?.dispose(); m.uniforms?.uMap.value.dispose(); m.dispose(); this.face = null
    }
    this.core.visible = !f
    if (!f) return
    const half = refine(f.pos, f.uv, f.tri), fine = refine(half.pos, half.uv, half.tri), g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(fine.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(fine.uv, 2)); g.setIndex(fine.tri)
    g.computeVertexNormals()
    // Whichever way round the net is listed, the nose must point outwards.
    if (g.attributes.normal.getZ(1) < 0) { g.setIndex(fine.tri.map((_, i, t) => t[i - i % 3 + 2 - i % 3])); g.computeVertexNormals() }
    let front = 0
    for (let i = 2; i < fine.pos.length; i += 3) front = Math.max(front, fine.pos[i])
    // Nothing to see until the picture is ready, a moment later.
    const c = document.createElement('canvas'); c.width = c.height = 1
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.NoColorSpace; map.anisotropy = 4
    // Towards its outline the face comes apart into the same thin blinds as the shell around it.
    const blinds = `
float blinds(float y,float deep){ float s=smoothstep(0.02,0.85,deep)*smoothstep(0.1,0.8,uOpen), q=abs(fract(y/${THIN.toFixed(3)})-0.5), e=fwidth(y/${THIN.toFixed(3)}); return s>0.985?1.0:mix(smoothstep(s*0.5+e*0.5,s*0.5-e*0.5,q),s,smoothstep(0.35,0.7,e)); }`
    const m = look === 'gold' ? this.gilded(map, blinds) : new THREE.ShaderMaterial({ uniforms: { ...this.u, uMap: { value: map } }, side: THREE.DoubleSide, alphaToCoverage: true,
      vertexShader: 'varying vec2 vUv; varying vec3 vN,vE; varying float vY; void main(){ vUv=uv; vec4 m=modelViewMatrix*vec4(position,1.0); vN=normalMatrix*normal; vE=-m.xyz; vY=position.y; gl_Position=projectionMatrix*m; }',
      fragmentShader: `uniform sampler2D uMap; uniform vec3 uHue; uniform float uTime,uLevel,uOpen; varying vec2 vUv; varying vec3 vN,vE; varying float vY;${blinds}
void main(){ vec4 t=texture2D(uMap,vUv); float a=blinds(vY,t.g); if(a<0.12) discard;
  vec3 n=normalize(vN)*(gl_FrontFacing?1.0:-1.0), e=normalize(vE);
  // The lids are a fold in the net: there the picture tells more than the shape.
  n=normalize(mix(n,normalize(e+vec3(-0.25,0.35,0.0)),t.b*0.85));
  // The light is ours, not the photo's: a soft key from above, a cool one from the side, a bright outline.
  float key=max(0.0,dot(n,normalize(vec3(-0.45,0.62,0.64)))), side=max(0.0,dot(n,normalize(vec3(0.95,0.1,0.25)))), rim=pow(1.0-max(0.0,dot(n,e)),2.6), shine=pow(max(0.0,dot(reflect(-e,n),normalize(vec3(-0.35,0.55,0.76)))),22.0);
  float skin=smoothstep(0.02,0.56,t.r), glint=smoothstep(0.58,0.85,t.r)*(1.0+t.b), wave=exp(-pow((fract(vY*0.5-uTime*0.09)-0.5)*22.0,2.0));
  vec3 deep=uHue*uHue*0.03, mid=uHue*0.26, high=mix(uHue,vec3(1.0),0.60)*0.72;
  float l=(0.03+0.95*key*key*key+0.16*side)*mix(0.10,1.0,skin)*(1.0-0.35*t.b);
  vec3 c=mix(mix(deep,mid,smoothstep(0.0,0.40,l)),high,smoothstep(0.30,0.95,l));
  c+=high*(shine*0.28*skin+glint*0.18)+uHue*(rim*0.55+wave*0.12);
  c*=(0.93+0.07*sin(vY*260.0))*(1.0+0.30*uLevel);
  gl_FragColor=vec4(c,a); }` })
    this.face = new THREE.Mesh(g, m); this.face.frustumCulled = false
    this.face.position.set(0, 0.05, 0.50 - front); this.inside.add(this.face)
    const mine = this.face
    void plate(f).then(img => { if (this.face === mine) { map.image = img; map.dispose(); map.needsUpdate = true } }).catch(() => {})
  }

  /** `aim`: -1..1, where the pointer is; the eyes go there first, the head follows a little. `yaw`: where the viewer stands; the head turns there in its own time. */
  update(dt: number, calm: boolean, aim: { x: number; y: number }, yaw: number, cam: THREE.Camera) {
    const u = this.u, step = (s: Spring, w = s.w) => calm ? (s.jump(s.to), s.x) : s.step(dt, w), time = u.uTime.value, level = this.level, v = this.voice
    const b = step(this.built), up = smooth(b / 0.92), on = smooth((b - 0.86) / 0.13), raise = (this.up || this.tree.apart.to > 0.5) && b > 0.98
    this.open.to = raise ? 1 : 0
    const k = step(this.open)
    if (!this.begun && b > 0.02) { this.begun = true; if (!calm) this.oncue('assemble') }
    if (!this.lit && on > 0.4) { this.lit = true; this.oncue('power') }
    if (raise !== this.raised) { this.raised = raise; this.oncue(raise ? 'visor-up' : 'visor-down') }
    // Listening it pulls itself together, thinking it lets go.
    this.loose.to = { idle: 0.22, listen: 0, think: 1, speak: 0.35 }[v]; this.wide.to = { idle: 0.25, listen: 1, think: -0.35, speak: 0.45 }[v]
    this.power.to = { idle: 1 + 0.08 * Math.sin(time * 1.3), listen: 1.15 + 0.4 * level, think: 0.95 + 0.25 * Math.sin(time * 3), speak: 1 + 0.6 * level }[v] * on
    this.turn.to = calm ? 0 : v === 'think' ? 4 : 1
    u.uLoose.value = step(this.loose); u.uWide.value = step(this.wide); u.uTalk.value += ((v === 'speak' ? 1 : 0) - u.uTalk.value) * Math.min(1, dt * 6); u.uEye.value = step(this.power, 12) * (1 - smooth(k * 2.5)); u.uSpeed.value += step(this.turn) * dt
    u.uHear.value += ((v === 'listen' ? 1 : 0) - u.uHear.value) * Math.min(1, dt * 5); this.feel.to = this.touched ? 1 : 0; u.uTouch.value = step(this.feel)
    u.uLevel.value += (level - u.uLevel.value) * Math.min(1, dt * 16); u.uOpen.value = k; u.uUp.value = b > 0.995 ? 1 : up
    u.uOn.value = on * u.uFade.value * smooth((this.near - 0.7) / 0.3); u.uBlink.value = calm ? 1 : this.lids(dt)
    this.inside.visible = k > 0.01
    // Standing, the body keeps its place and only the head looks round; close up all of it faces the viewer.
    const still = 0.16 + (yaw - 0.16) * smooth((this.near - 0.25) / 0.6), away = Math.atan2(Math.sin(yaw - still), Math.cos(yaw - still)), think = v === 'think' && !calm
    this.facing.to = still + Math.min(0.95, Math.max(-0.95, away)) * (Math.abs(away) > 2.2 ? 0 : 1)
    this.look.x.to = calm ? 0 : think ? 0.16 * Math.sin(time * 0.5) : aim.x * 0.32; this.look.y.to = calm ? 0 : think ? -0.13 : aim.y * 0.15; this.tilt.to = v === 'listen' && !calm ? 0.09 : 0
    const x = step(this.look.x), y = step(this.look.y), hang = calm ? 0 : Math.sin(time * 0.8)
    u.uGaze.value.set(clamp(this.look.x.to * 1.5 - x * 1.1, -0.055, 0.055), clamp(-(this.look.y.to * 1.5 - y * 1.1), -0.035, 0.035))
    this.trunk.rotation.y = still; this.trunk.position.y = NECK + 0.05 * hang * (1 - this.near)
    this.head.rotation.set(y, step(this.facing) + x, step(this.tilt), 'YXZ'); this.head.position.y = calm ? 0 : 0.016 * Math.sin(time * 0.8 - 0.6) + 0.05 * hang * (1 - this.near)
    this.halo.quaternion.copy(cam.quaternion)
    // Hair comes after the head, and swings a little past it.
    const turned = this.head.rotation.y; this.trail.to = turned; u.uLag.value = calm ? 0 : clamp(step(this.trail) - turned, -0.9, 0.9)
    if (this.dress) this.dress.visible = u.uGone.value < 0.6
    this.stand()
  }

  /** Blinks come at uneven times, now and then two together. */
  private lids(dt: number) {
    const b = this.blink; b.at -= dt
    if (b.at < -0.2) { b.twice = !b.twice && Math.random() < 0.2; b.at = b.twice ? 0.08 : 2.2 + Math.random() * 4 }
    return b.at < 0 ? Math.abs(1 + b.at * 10) : 1
  }

  /** Between hanging above the shore and filling the picture. */
  private stand() {
    const k = this.near, size = TALL * (SIZE / TALL) ** k, far = 1 - k, mid = -6.6 * far
    this.whole.scale.setScalar(size); this.whole.position.y = (GROUND + 0.02 - FLOOR * TALL - HEART) * far + LIFT * k; this.halo.position.y = this.whole.position.y
    this.u.uNear.value = k; this.u.uGone.value = smooth((k - 0.45) / 0.5)
    for (const m of this.mats) m.envMapIntensity = 0.42 - 0.12 * far
    for (const l of [this.key, this.dusk, this.cold]) l.target.position.set(0, mid, 0)
    this.key.position.set(-9, mid + 11, 13); this.dusk.position.set(-14, mid + 3, -12); this.cold.position.set(12, mid + 8, -7)
    this.key.intensity = 0.55; this.dusk.intensity = 0.7 + 1.6 * far; this.cold.intensity = 1.0
  }
}

function whole(s: Skin) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3)); g.setAttribute('aOpen', new THREE.BufferAttribute(s.open, 1)); g.setIndex(new THREE.BufferAttribute(s.index, 1))
  return g
}

/** Soft boxes around it, the way glass is photographed: it is only seen by what it reflects. */
function studio(gl: THREE.WebGLRenderer) {
  const room = new THREE.Scene(), box = (at: THREE.Vector3, w: number, h: number, color: number, power: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }))
    m.position.copy(at); m.lookAt(0, 0, 0); room.add(m)
  }
  room.add(new THREE.Mesh(new THREE.SphereGeometry(12, 24, 16), new THREE.MeshBasicMaterial({ color: 0x0b0f16, side: THREE.BackSide })))
  box(V(-5, 5, 5), 4, 3, 0xdff0ff, 6); box(V(6, 2, 4), 1.6, 6, 0xdcecff, 5); box(V(0, 8, -1), 6, 3, 0xffffff, 4); box(V(-7, 0, -2), 2, 7, 0xbfe0ff, 4); box(V(5, 1, -6), 2, 6, 0xb48cff, 5); box(V(0, -3, 7), 7, 1.4, 0x7a8cff, 1.2)
  const p = new THREE.PMREMGenerator(gl), t = p.fromScene(room, 0.025).texture
  room.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } }); p.dispose()
  return t
}
