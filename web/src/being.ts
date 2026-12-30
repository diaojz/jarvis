import * as THREE from 'three'
import { plate, refine } from './face'
import type { Face, Look } from './face'
import { f, GROUND, HEART, LIB } from './glsl'
import { body, crop, gown, HAND, head, HEM, HIP, mane, scatter, skin } from './shape'
import type { Skin, Strands } from './shape'
import { NOISE, thin } from './spirit'
import type { Thin } from './spirit'
import { clamp, hash, smooth, Spring } from './spring'
import type { Cue, Tune } from './sfx'
import type { Tree, Voice } from './tree'

/** Size close up and size at the shore; `FLOOR` is the height of the ground in units of the model, the falling light ends just above it. */
const SIZE = 0.60, FLOOR = -13.75, TALL = 0.505
/** Close up it floats this much higher than the middle of the memories, so that the chest is clear of the ground. `NECK`: the body sits this much closer under the head than it was modelled. */
const LIFT = 0.36
const NECK = 0.62
type Num = { value: number }
type Own = Record<'uGrain' | 'uGold' | 'uLevel' | 'uSpeed' | 'uOpen' | 'uOn' | 'uLoose' | 'uGone' | 'uUp' | 'uNear' | 'uTalk' | 'uHear' | 'uLag' | 'uTouch', Num>

/** Everything the parts of the figure know. */
const KNOWS = `${NOISE}
#ifdef MANE
#define RIM 0.0
#else
#define RIM 1.0
#endif
uniform vec3 uHue; uniform float uTime,uLoose,uLevel,uOpen,uGone,uUp,uOn,uTalk,uHear,uTouch,uFocus,uFade,uLag,uNear,uScale,uPx,uGold;
/** How much of itself the figure has gathered here: 1 whole, 0 nothing. */
float gathered(vec3 p){
#ifndef TRUNK
  float up=mix(-1.4,1.6,uUp); return 1.0-smoothstep(up-0.5,up,p.y);
#else
  float up=mix(-8.8,0.6,uUp), s=1.0-smoothstep(up-1.6,up,p.y), arm=smoothstep(1.05,1.5,abs(p.x)+max(0.0,-p.y-5.0)*0.2);
  s=min(s,mix(smoothstep(${f(HIP)},${f(HIP + 1.9)},p.y),smoothstep(${f(HAND + 0.9)},${f(HAND + 3.6)},p.y),arm));
  // Close up the head, the shoulders and the chest stay; below, it runs out in dust.
  float low=mix(-9.8,-4.0,uGone); return min(s,smoothstep(low,low+mix(1.7,2.3,uGone),p.y+0.25*abs(p.x)*uGone));
#endif
}
/** Where the face of somebody takes the place of its own. */
float lent(vec3 p){
#ifndef HEAD
  return 0.0;
#else
  // Up to the forehead only: that, the ears and the hair stay its own. Further down the whole jaw makes room.
  float y=p.y+0.22, d=length(vec2(p.x/0.47,y/mix(0.75,0.50,step(0.0,y)))); return smoothstep(0.02,0.20,p.z+0.45*smoothstep(-0.15,-0.45,p.y))*smoothstep(d-0.05,d+0.22,uOpen*1.22);
#endif
}
/** Gold is a warmer light on all of it, not a mask: full on the head, gone at the chest. */
float warm(vec3 p){
#ifdef TRUNK
  return uGold*uOpen*0.85*smoothstep(-5.2,-1.2,p.y);
#else
  return uGold*uOpen;
#endif
}
/** Hair follows the head, and everything breathes. */
vec3 alive(vec3 p){
#ifdef MANE
  float k=smoothstep(0.2,1.0,p.y); p.x-=uLag*0.05*k; return p;
#elif defined(TRUNK)
  float k=smoothstep(1.6,0.2,length(p-vec3(0.0,-3.1,0.0))); return p+vec3(p.x*0.012,0.010,0.022)*sin(uTime*0.8)*k;
#else
  return p;
#endif
}
/** Light that runs over it. Listening it gathers inwards, thinking it climbs, speaking it goes out from the throat. */
float stream(vec3 p){
#ifdef TRUNK
  p.y+=${f(NECK)};
#endif
  float d=length(p-vec3(0.0,-1.0,0.2)), n=ns(p*2.3+vec3(0.0,-uTime*0.25,0.0));
  float think=pow(0.5+0.5*sin(p.y*4.2-uTime*2.4+n*4.0),6.0), hear=pow(0.5+0.5*sin(d*5.0+uTime*2.6+n*1.5),8.0), talk=pow(0.5+0.5*sin(d*5.5-uTime*6.0+n),4.0)*exp(-d*0.45);
  return 0.55*think*smoothstep(0.4,1.0,uLoose)+0.40*hear*uHear*(0.5+uLevel)+1.5*talk*uTalk*uLevel+0.10*n;
}`

/** A man made of light, the way films show somebody who is there and not there: one kind of light from head to foot, bright along the edge and dim inside,
 *  the features only told by where the light falls. No skin, no painted eyes: a doll with a face frightens, a presence does not.
 *  A thin dark shell keeps the far side from shining through; on it lie some hundred thousand points, and the edges run out into dust.
 *  Far away the whole figure stands above the water; close up head and chest are left, in the middle of the memories. A photo lends it somebody's features, in the same points. */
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
  private built = new Spring(0, 1.5); private open = new Spring(0, 4.2); private turn = new Spring(0.15, 3); private loose = new Spring(0, 2.4);
  private facing = new Spring(0, 1.6); private trail = new Spring(0, 2.1); private feel = new Spring(0, 9); private tilt = new Spring(0, 2.2)
  private look = { x: new Spring(0, 4), y: new Spring(0, 4) }
  private halo: THREE.Mesh
  private face: THREE.Group | null = null; private worn: Thin | null = null; private map: THREE.Texture | null = null
  private strands: Thin[] = []; private density = 1; private dress: THREE.Mesh | null = null
  private u: Tree['u'] & Own
  private voice: Voice = 'idle'; private level = 0

  constructor(private tree: Tree) {
    const n = (value = 0) => ({ value })
    this.u = { ...tree.u, uGrain: n(1), uGold: n(), uLevel: n(), uSpeed: n(), uOpen: n(), uOn: n(), uLoose: n(), uGone: n(), uUp: n(), uNear: n(1), uTalk: n(), uHear: n(), uLag: n(), uTouch: n() }
    this.group.position.y = HEART
    this.halo = this.ring()
    this.head.add(this.inside); this.whole.add(this.head, this.trunk); this.group.add(this.whole, this.halo)
    this.ready = this.grow()
  }

  private async grow() {
    // Between the pieces the page may draw a frame.
    const rest = () => new Promise(r => setTimeout(r))
    await rest(); const h = skin(head, [-0.75, -1.05, -1.0], [0.75, 1.0, 0.85], 0.021, (x, y, z) => Math.min(head(x, y, z), mane(x, y, z) + 0.05))
    await rest(); const b = skin(body, [-2.5, HAND - 0.3, -1.3], [2.5, -0.3, 1.3], 0.07, (x, y, z) => Math.min(body(x, y, z), head(x, y - 0.62, z)))
    await rest(); const m = skin(mane, [-0.8, -0.8, -1.1], [0.8, 1.15, 0.8], 0.026)
    await rest(); this.dress = this.cloth(gown(2600))
    await rest(); this.head.add(...this.part(h, 'HEAD', 52000, (_x, _y, z) => z > 0.1 ? 3 : 1))
    await rest(); this.head.add(...this.shell(whole(m), { MANE: '' }), this.hair(m, 17000, 8))
    this.head.scale.set(1.07, 1.0, 1.07)
    await rest(); this.trunk.add(...this.part(b, 'TRUNK', 110000, (_x, y) => y > -4.6 ? 2 : 1), this.dress)
    this.setDensity(this.density)
    this.built.to = 1
  }
  /** Share of the strands that is drawn; the rest of the figure is always whole. */
  setDensity(v: number) { this.density = v; thin(this.worn ? [...this.strands, this.worn] : this.strands, 0.25 + 0.75 * v); this.u.uGrain.value = 1 / Math.sqrt(0.25 + 0.75 * v) }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material) { const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o }

  /** The dark shell: first only its depth, so that nothing behind the nearest skin is seen, then a breath of colour that grows towards the edge. */
  private shell(g: THREE.BufferGeometry, defines: Record<string, string>, more: Record<string, THREE.IUniform> = {}) {
    const make = (first: boolean) => {
      const o = this.mesh(g, new THREE.ShaderMaterial({ uniforms: { ...this.u, ...more }, defines, transparent: true, depthWrite: first, colorWrite: !first, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader: `${KNOWS}
varying vec3 vO,vN,vE; varying vec2 vUv;
void main(){ vO=position; vUv=uv; vec4 m=modelViewMatrix*vec4(alive(position),1.0); vN=normalMatrix*normal; vE=-m.xyz; gl_Position=projectionMatrix*m; }`,
        fragmentShader: `${KNOWS}
varying vec3 vO,vN,vE; varying vec2 vUv;
#ifdef LENT
uniform sampler2D uMap;
#endif
void main(){
#ifdef LENT
  float s=smoothstep(0.05,0.60,texture2D(uMap,vUv).g)*smoothstep(0.3,0.9,uOpen);
#else
  vec3 o=vO;
#ifdef TRUNK
  // The shell ends in uneven strips, or it would cut the falling light off along a line.
  float turn_=atan(o.x,o.z); o.y-=(1.0-uGone)*(1.5*ns(vec3(turn_*7.0+20.0,o.y*0.35,3.0))+0.7*ns(vec3(turn_*23.0+80.0,o.y*0.5,9.0)))*smoothstep(-3.6,-5.4,o.y);
#endif
  float s=gathered(o)*(1.0-lent(vO));
#endif
  s=smoothstep(0.30,0.95,s); if(s<${first ? '0.5' : '0.01'}) discard;
  float nv=max(0.0,dot(normalize(vN),normalize(vE))), rim=pow(1.0-nv,2.4)*RIM, a=s*(0.94+0.05*rim)*uFade; vec3 film=mix(uHue,vec3(0.45,0.38,1.0),0.5-0.5*normalize(vN).x); float w=warm(vO); film=mix(film,vec3(0.95,0.55,0.28),w);
  gl_FragColor=vec4((film*(0.018+0.20*rim)+mix(uHue,vec3(0.95,0.60,0.32),w)*0.05*stream(vO))*mix(1.0,0.5,uFocus)*a,a); }` }))
      o.renderOrder = first ? 2 : 3
      return o
    }
    return [make(true), make(false)]
  }
  /** Points of light on a skin. `own` = [how open the place is, a number of its own]. */
  private grains(g: THREE.BufferGeometry, defines: Record<string, string>, more: Record<string, THREE.IUniform> = {}) {
    const o = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...this.u, ...more }, defines, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `${KNOWS}
uniform float uGrain; attribute vec2 own; varying vec3 vC; varying float vA;
#ifdef LENT
uniform sampler2D uMap;
#endif
void main(){ vec3 p=alive(position), n=normalize(normal); float seed=own.y, q=fract(seed*57.31), r=fract(seed*913.7), r_=fract(seed*377.1), mark=1.0, eye=0.0;
#ifdef LENT
  vec4 t=texture2D(uMap,uv); float g=smoothstep(0.0,0.75,t.g)*smoothstep(0.15,0.95,uOpen); mark=mix(0.10,1.0,smoothstep(0.06,0.54,t.r)); eye=t.b;
#else
  float g=gathered(position)*(1.0-lent(position));
#endif
  // Where it is not whole the points let go one by one and drift off.
  float life=g*1.30-seed, off=1.0-clamp(life/0.30,0.0,1.0); if(life<=0.0){ vA=0.0; gl_Position=vec4(2.0,2.0,2.0,1.0); gl_PointSize=0.0; return; }
  vec3 way=vec3(ns(p*3.0+uTime*0.12)-0.5,ns(p*3.0+31.0-uTime*0.10)-0.5,ns(p*3.0+57.0+uTime*0.11)-0.5);
  p+=n*0.006+(n*0.10+way*0.5)*off*off;
  // A few are always on their way, up and to one side.
  float free_=step(0.955,q), go=fract(uTime*(0.05+0.05*r)+r*7.0)*free_; p+=(n*0.16+vec3(-0.42,0.30,-0.10)*(0.4+r)+way*0.6)*go*go*(0.8+0.9*uLoose);
  p+=n*0.030*uTalk*uLevel*stream(position);
  vec4 m=modelViewMatrix*vec4(p,1.0); vec3 N=normalize(normalMatrix*n), E=normalize(-m.xyz); float nv=dot(N,E), see=mix(smoothstep(0.0,0.14,nv),1.0,step(0.02,go));
  if(see<0.01){ vA=0.0; gl_Position=vec4(2.0,2.0,2.0,1.0); gl_PointSize=0.0; return; }
  // One soft light from above, a weaker one from the other side, and the edge.
#ifdef LENT
  n=normalize(mix(n,normalize(vec3(-0.25,0.35,1.0)),eye*0.8));
#endif
  float key=max(0.0,dot(n,normalize(vec3(-0.52,0.62,0.59)))), side=max(0.0,dot(n,normalize(vec3(0.94,0.05,0.34)))), rim=pow(1.0-clamp(nv,0.0,1.0),2.2), l=0.045+(0.82*pow(key,3.4)+0.10*side)*mix(0.25,1.0,own.x);
#ifdef TRUNK
  l*=0.55;
#elif defined(LENT)
  l*=0.62;
#endif
#ifdef HEAD
  // The lowered lids, the brows and a hint of a smile: quiet lines where the light is missing, nothing painted.
  float ax=abs(position.x)-0.19, lid=position.y+0.118-0.9*ax*ax, bx=abs(position.x)-0.20, brow=position.y-0.115+1.1*bx*bx+0.10*max(0.0,bx), mx=position.x/0.12, lips=position.y+0.490-0.018*mx*mx;
  l*=1.0-step(0.2,position.z)*max(0.92*exp(-lid*lid*7000.0)*smoothstep(0.110,0.080,abs(ax)),max(0.70*exp(-brow*brow*2600.0)*smoothstep(0.145,0.095,abs(bx)),0.80*exp(-lips*lips*12000.0)*smoothstep(1.1,0.7,abs(mx))));
  // The hair keeps the light off the forehead and the temples, so the face has no edge of its own.
  l=0.85*l*mix(1.0,0.22,max(smoothstep(0.17,0.40,position.y),smoothstep(0.36,0.52,abs(position.x))));
#elif defined(MANE)
  l=(l+0.05)*(0.25+1.1*r_*r_)*(0.45+0.9*own.x); rim*=0.35+0.65*own.x;
#endif
  l=l*mark+rim*0.40+stream(position)*(0.25+0.5*l)+0.10*uTouch*rim;
  vec3 low_=mix(uHue,vec3(0.26,0.24,1.0),0.55+0.30*side), high=mix(uHue,vec3(0.86,0.95,1.0),0.55);
  float w=warm(position); low_=mix(low_,vec3(0.74,0.38,0.20),w); high=mix(high,vec3(1.0,0.88,0.68),w);
  vC=mix(low_,high,smoothstep(0.06,0.80,l))*(0.16+0.95*l)*(0.72+0.56*r); vA=see*uFade*(1.0-0.75*off)*(1.0-go)*mix(1.0,0.42,uFocus)*clamp(0.16+1.25*l,0.0,1.0)*0.85;
  gl_PointSize=clamp(uScale*0.185*(0.75+0.5*q)*uGrain/max(-m.z,0.1),1.05*uPx,5.0*uPx); gl_Position=projectionMatrix*m; gl_Position.z-=0.0004*gl_Position.w; }`,
      fragmentShader: 'varying vec3 vC; varying float vA; void main(){ float d=length(gl_PointCoord-0.5), a=vA*smoothstep(0.5,0.22,d); if(a<0.01) discard; gl_FragColor=vec4(vC*a,a*0.8); }' }))
    o.frustumCulled = false; o.renderOrder = 4
    return o
  }
  /** Hair: points in rows along the strands. Neighbours in the list lie far apart, so with fewer of them it only gets thinner. */
  private hair(s: Skin, count: number, each: number) {
    const at = scatter(s.pos, s.index, count, (_x, y) => y > 0.4 ? 1.6 : 1), c = crop(at(s.pos, 3), at(s.normal, 3), each), n = count * each, own = new Float32Array(n * 2), g = new THREE.BufferGeometry()
    for (let i = 0; i < n; i++) { own[i * 2] = c.along[i]; own[i * 2 + 1] = hash(Math.floor(i / each) + 0.43) }
    g.setAttribute('position', new THREE.BufferAttribute(c.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(c.normal, 3)); g.setAttribute('own', new THREE.BufferAttribute(own, 2))
    this.strands.push({ geo: g, all: n })
    return this.grains(g, { MANE: '' })
  }
  private part(s: Skin, name: 'HEAD' | 'TRUNK', n: number, weight?: (x: number, y: number, z: number) => number) {
    const g = new THREE.BufferGeometry(), at = scatter(s.pos, s.index, n, weight), open = at(s.open, 1), own = new Float32Array(n * 2), defines = { [name]: '' }
    for (let i = 0; i < n; i++) { own[i * 2] = open[i]; own[i * 2 + 1] = hash(i + 0.43) }
    g.setAttribute('position', new THREE.BufferAttribute(at(s.pos, 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(at(s.normal, 3), 3)); g.setAttribute('own', new THREE.BufferAttribute(own, 2))
    this.strands.push({ geo: g, all: n })
    return [...this.shell(whole(s), defines), this.grains(g, defines)]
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
  /** Falling light under the hips and the hands. */
  private cloth(s: Strands) {
    return this.threads(s, 24, `
vec3 along(float t){ float own=flow.w, w=uTime*0.45, a=atan(flow.x,flow.y), fold=0.5+0.5*sin(a*9.0+sin(w*0.7+a*2.0)*0.8+t*1.6), swing=flow.z*(0.45+0.75*fold); vec3 p=root.xyz; float len=root.w*min(1.0,uUp*1.6);
  float down=t-0.10*t*t*t*step(5.0,root.w); p.y-=len*down; p.xz+=flow.xy*swing*(0.22*t+0.78*pow(t,2.6));
  float amp=(0.05+0.16*t)*t*(1.0+0.7*uLoose); p.x+=amp*(sin(w+p.y*0.9+a)+0.5*sin(w*2.1+p.y*1.7+own*4.0)); p.z+=amp*(cos(w*0.8+p.y*0.8+a)+0.5*cos(w*1.7+p.y*1.5+own*5.0));
  p.xz+=vec2(sin(own*40.0),cos(own*40.0))*0.07*t; p.y=max(p.y,${f(HEM)}+0.12*own); return p; }`,
      `float b=sin(a_(flow.xy)*9.0+sin(uTime*0.315+a_(flow.xy)*2.0)*0.8+t*1.6); vC=mix(mix(uHue,vec3(0.16,0.42,1.0),0.5),vec3(0.42,0.30,1.0),smoothstep(0.3,1.1,t*0.85+0.25*b)); vA*=(1.0-smoothstep(0.0,0.6,uGone))*smoothstep(0.0,0.35,uUp)*(0.35+0.65*pow(0.5+0.5*b,2.0))*smoothstep(0.0,0.22,t);`.replaceAll('a_(flow.xy)', 'atan(flow.x,flow.y)'))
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
  /** Gather again, from the lowest leaf up to the eyes. */
  assemble(yaw: number) { this.built.jump(0); this.built.to = 1; this.open.jump(0); this.facing.jump(yaw); this.trail.jump(yaw); this.begun = this.lit = this.raised = false }
  setVoice(v: Voice) { this.voice = v }
  setLevel(v: number) { this.level = clamp(v) }
  /** Somebody's features, in the same light as the rest. `gold` only warms its colour. */
  setFace(f: Face | null, look: Look) {
    if (this.face) {
      this.inside.remove(this.face); this.face.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } })
      this.map?.dispose(); this.face = this.worn = this.map = null
    }
    this.u.uGold.value = f && look === 'gold' ? 1 : 0
    if (!f) return
    const half = refine(f.pos, f.uv, f.tri), fine = refine(half.pos, half.uv, half.tri), g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(fine.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(fine.uv, 2)); g.setIndex(fine.tri)
    g.computeVertexNormals()
    // Whichever way round the net is listed, the nose must point outwards.
    if (g.attributes.normal.getZ(1) < 0) { fine.tri = fine.tri.map((_, i, t) => t[i - i % 3 + 2 - i % 3]); g.setIndex(fine.tri); g.computeVertexNormals() }
    let front = 0
    for (let i = 2; i < fine.pos.length; i += 3) front = Math.max(front, fine.pos[i])
    // Nothing to see until the picture is ready, a moment later.
    const c = document.createElement('canvas'); c.width = c.height = 1
    const map = this.map = new THREE.CanvasTexture(c); map.colorSpace = THREE.NoColorSpace
    const n = 64000, at = scatter(fine.pos, fine.tri, n), dots = new THREE.BufferGeometry(), own = new Float32Array(n * 2), more = { uMap: { value: map } }
    for (let i = 0; i < n; i++) { own[i * 2] = 1; own[i * 2 + 1] = hash(i + 0.43) }
    dots.setAttribute('position', new THREE.BufferAttribute(at(fine.pos, 3), 3)); dots.setAttribute('normal', new THREE.BufferAttribute(at(g.attributes.normal.array, 3), 3)); dots.setAttribute('uv', new THREE.BufferAttribute(at(fine.uv, 2), 2)); dots.setAttribute('own', new THREE.BufferAttribute(own, 2))
    this.face = new THREE.Group(); this.face.add(...this.shell(g, { LENT: '' }, more), this.grains(dots, { LENT: '' }, more)); this.worn = { geo: dots, all: n }
    this.face.scale.set(1.04, 1.08, 1); this.face.position.set(0, -0.05, 0.60 - front); this.inside.add(this.face); this.setDensity(this.density)
    void plate(f).then(img => { if (this.map === map) { map.image = img; map.dispose(); map.needsUpdate = true } }).catch(() => {})
  }

  /** `aim`: -1..1, where the pointer is; the eyes go there first, the head follows a little. `yaw`: where the viewer stands; the head turns there in its own time. */
  update(dt: number, calm: boolean, aim: { x: number; y: number }, yaw: number, cam: THREE.Camera) {
    const u = this.u, step = (s: Spring, w = s.w) => calm ? (s.jump(s.to), s.x) : s.step(dt, w), time = u.uTime.value, level = this.level, v = this.voice
    const b = step(this.built), up = smooth(b / 0.92), on = smooth((b - 0.86) / 0.13), raise = (this.up || this.tree.apart.to > 0.5) && b > 0.98
    this.open.to = raise && this.face ? 1 : 0
    const k = step(this.open)
    if (!this.begun && b > 0.02) { this.begun = true; if (!calm) this.oncue('assemble') }
    if (!this.lit && on > 0.4) { this.lit = true; this.oncue('power') }
    if (raise !== this.raised) { this.raised = raise; this.oncue(raise ? 'visor-up' : 'visor-down') }
    // Listening it pulls itself together, thinking it lets go.
    this.loose.to = { idle: 0.22, listen: 0, think: 1, speak: 0.35 }[v];
    this.turn.to = calm ? 0 : v === 'think' ? 4 : 1
    u.uLoose.value = step(this.loose); u.uTalk.value += ((v === 'speak' ? 1 : 0) - u.uTalk.value) * Math.min(1, dt * 6); u.uSpeed.value += step(this.turn) * dt
    u.uHear.value += ((v === 'listen' ? 1 : 0) - u.uHear.value) * Math.min(1, dt * 5); this.feel.to = this.touched ? 1 : 0; u.uTouch.value = step(this.feel)
    u.uLevel.value += (level - u.uLevel.value) * Math.min(1, dt * 16); u.uOpen.value = k; u.uUp.value = b > 0.995 ? 1 : up
    u.uOn.value = on * u.uFade.value * smooth((this.near - 0.7) / 0.3);
    this.inside.visible = k > 0.01
    // Standing, the body keeps its place and only the head looks round; close up all of it faces the viewer.
    const still = 0.16 + (yaw - 0.16) * smooth((this.near - 0.25) / 0.6), away = Math.atan2(Math.sin(yaw - still), Math.cos(yaw - still)), think = v === 'think' && !calm
    this.facing.to = still + Math.min(0.95, Math.max(-0.95, away)) * (Math.abs(away) > 2.2 ? 0 : 1)
    this.look.x.to = calm ? 0 : think ? 0.16 * Math.sin(time * 0.5) : aim.x * 0.32; this.look.y.to = calm ? 0 : think ? -0.13 : aim.y * 0.15; this.tilt.to = v === 'listen' && !calm ? 0.09 : 0
    const x = step(this.look.x), y = step(this.look.y), hang = calm ? 0 : Math.sin(time * 0.8)
    this.trunk.rotation.y = still; this.trunk.position.y = NECK + 0.05 * hang * (1 - this.near)
    this.head.rotation.set(y + 0.07, step(this.facing) + x, step(this.tilt), 'YXZ'); this.head.position.y = calm ? 0 : 0.016 * Math.sin(time * 0.8 - 0.6) + 0.05 * hang * (1 - this.near)
    this.halo.quaternion.copy(cam.quaternion)
    // Hair comes after the head, and swings a little past it.
    const turned = this.head.rotation.y; this.trail.to = turned; u.uLag.value = calm ? 0 : clamp(step(this.trail) - turned, -0.9, 0.9)
    if (this.dress) this.dress.visible = u.uGone.value < 0.6
    this.stand()
  }

  /** Between hanging above the shore and filling the picture. */
  private stand() {
    const k = this.near, size = TALL * (SIZE / TALL) ** k, far = 1 - k
    this.whole.scale.setScalar(size); this.whole.position.y = (GROUND + 0.02 - FLOOR * TALL - HEART) * far + LIFT * k; this.halo.position.y = this.whole.position.y
    this.u.uNear.value = k; this.u.uGone.value = smooth((k - 0.45) / 0.5)
  }
}

function whole(s: Skin) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3)); g.setAttribute('aOpen', new THREE.BufferAttribute(s.open, 1)); g.setIndex(new THREE.BufferAttribute(s.index, 1))
  return g
}
