import * as THREE from 'three'
import type { Atlas } from './api'
import { get } from './api'
import { day, h, modal, num } from './dom'
import { stand } from './ginkgo'
import { RADIUS, SEA } from './planet'
import { arc, bright, faint, lamp, places } from './shine'
import type { Stage } from './stage'
import { tone } from './wood'

interface Insight { fog: number; text: string; ts: number; ids: number[] }
export interface Topic { count: number; last: { id: number; ts: number } | null; recalls: number; most: { id: number; n: number } | null; bonds: number; bond: { a: number; b: number; why: string } | null; insights: Insight[]; lit: number; light: number; why: string }
export interface Glow { base: Atlas['base'] | null; total: number; shown: number; topics: Topic[]; recalled: Record<string, number>; lit: number[]; bonds: [number, number][] }
interface Host { sky: Stage; pid(): string; open(id: number): void }

const UP = RADIUS * 1.006, GONE = 0.16, STEPS = 14
const SEEN = `vec3 n=normalize(wp-vec3(0.0,${(SEA - RADIUS).toFixed(2)},0.0)); vEdge=smoothstep(0.0,0.22,dot(n,normalize(cameraPosition-wp)));`

/** The memories as they are seen from far away: one lamp for each of them, together where the limb of their topic points to, in its colour.
 *  Nothing shines here that is not a memory or a tie between two of them. */
export class Topics {
  readonly box = h('div', { class: 'fogs topics' })
  private els: HTMLButtonElement[] = []; private mid: THREE.Vector3[] = []; private glow: Glow | null = null; private near = -1; private last = 0
  private wide: number[] = []; private turn = 0; private v = new THREE.Vector3(); private eye = new THREE.Vector3(); private n = new THREE.Vector3()
  private u = { uA: { value: 0 }, uPx: { value: 1 }, uNear: { value: -1 } }
  private lamps: THREE.Points; private ties: THREE.LineSegments

  constructor(private host: Host) {
    const base = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.u }
    // aLook: size in scene units, brightness, topic, 1 for the shine around a whole topic.
    this.lamps = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ ...base,
      vertexShader: `attribute vec4 aLook; attribute vec3 aTint; uniform float uPx,uNear; varying vec3 vC; varying float vEdge,vHalo; void main(){ vec3 wp=position; ${SEEN} vHalo=aLook.w; vEdge*=mix(1.0,smoothstep(0.10,0.55,dot(n,normalize(cameraPosition-wp))),vHalo); float on=1.0+0.6*step(abs(aLook.z-uNear),0.5); vC=aTint*aLook.y*on; vec4 m=viewMatrix*vec4(wp,1.0); gl_Position=projectionMatrix*m; float s=aLook.x*uPx/-m.z, least=3.0; vC*=mix(min(1.0,s*s/(least*least)),1.0,vHalo); gl_PointSize=max(s,least); }`,
      fragmentShader: 'uniform float uA; varying vec3 vC; varying float vEdge,vHalo; void main(){ float r=length(gl_PointCoord-0.5)*2.0; if(r>1.0) discard; float f=1.0-r; vec3 c=mix(vC*(exp(-r*r*7.0)*0.9)+vec3(1.0,0.97,0.92)*dot(vC,vec3(0.5))*exp(-r*r*34.0)*1.5,vC*exp(-r*r*3.2),vHalo); gl_FragColor=vec4(c*smoothstep(0.0,0.35,f)*uA*vEdge,1.0); }' }))
    this.ties = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ ...base,
      vertexShader: `attribute vec3 aTint; varying vec3 vC; varying float vEdge; void main(){ vec3 wp=position; ${SEEN} vC=aTint; gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.0); }`,
      fragmentShader: 'uniform float uA; varying vec3 vC; varying float vEdge; void main(){ gl_FragColor=vec4(vC*uA*vEdge,1.0); }' }))
    for (const [o, order] of [[this.ties, 5], [this.lamps, 6]] as const) { o.frustumCulled = false; o.renderOrder = order; o.visible = false; host.sky.tree.group.parent!.add(o) }
    host.sky.onframe.push(cam => this.frame(cam))
    this.box.addEventListener('wheel', e => { e.preventDefault(); document.getElementById('sky')!.dispatchEvent(new WheelEvent('wheel', e)) }, { passive: false })
  }

  clear() { this.turn++; this.glow = null; this.els = []; this.mid = []; this.box.replaceChildren(); this.lamps.geometry.setDrawRange(0, 0); this.ties.geometry.setDrawRange(0, 0) }

  /** After the map: both have to speak of the same topics. */
  async load(hue: number) {
    const my = ++this.turn, pid = this.host.pid(), a = this.host.sky.tree.data
    const g = await get<Glow>(`/p/${pid}/glow`)
    if (my !== this.turn || pid !== this.host.pid() || a !== this.host.sky.tree.data) return
    if (g.topics.length !== a.clusters.length || String(g.base) !== String(a.base ?? null)) return this.clear()      // the map has changed in between; the next one brings its own
    this.draw(a, g, hue)
  }

  private draw(a: Atlas, g: Glow, hue: number) {
    const K = g.topics.length, N = a.points.length, at = K ? places(stand(a).at, g.topics.map(t => t.count)) : [], c = new THREE.Color(), now = Date.now() / 1000, lit = new Set(g.lit)
    const tint = at.map((_, k) => c.setHSL((((tone(hue, K, k)) % 360) + 360) % 360 / 360, 0.88, 0.56).toArray()), pos = new Float32Array((N + K) * 3), col = new Float32Array((N + K) * 3), look = new Float32Array((N + K) * 4), where = new Map<number, [number, number, number]>()
    const put = (i: number, p: number[], t: number[], l: number[]) => { pos.set([p[0] * UP, p[1] * UP + SEA - RADIUS, p[2] * UP], i * 3); col.set(t, i * 3); look.set(l, i * 4) }
    // Light adds up. Many lamps in one place are each smaller and fainter, so that a large topic is a field and not a white spot.
    a.points.forEach((p, i) => {
      const k = p[5], q = lamp(p[0], at[k]), b = bright(p[6] === null ? null : (now - p[6]) / 86400, g.recalled[p[0]] ?? 0, lit.has(p[0])), crowd = Math.min(1, Math.sqrt(60 / g.topics[k].count) * at[k].wide / 0.10)
      where.set(p[0], q); put(K + i, q, tint[k], [(34 + 40 * b) * Math.max(0.30, crowd), (0.35 + 1.5 * b) * Math.max(0.35, crowd), k, 0])
    })
    this.mid = at.map((p, k) => { const q = [Math.sin(p.away) * Math.sin(p.turn), Math.cos(p.away), Math.sin(p.away) * Math.cos(p.turn)]; put(k, q, tint[k], [RADIUS * p.wide * 4.2, 0.05 + 0.34 * g.topics[k].light, k, 1]); return new THREE.Vector3(q[0] * UP, q[1] * UP + SEA - RADIUS, q[2] * UP) })
    this.fill(this.lamps, { position: [pos, 3], aTint: [col, 3], aLook: [look, 4] }, N + K)
    const line: number[] = [], shade: number[] = [], thin = faint(g.bonds.length)
    for (const [x, y] of g.bonds) {
      const p = where.get(x), q = where.get(y)
      if (!p || !q) continue
      const l = arc(p, q, STEPS)
      for (let i = 0; i < STEPS; i++) for (const j of [i, i + 1]) { line.push(l[j][0] * UP, l[j][1] * UP + SEA - RADIUS, l[j][2] * UP); const s = thin * (0.30 + 0.30 * Math.sin(Math.PI * j / STEPS)); shade.push(0.55 * s, 0.85 * s, s) }
    }
    this.fill(this.ties, { position: [new Float32Array(line), 3], aTint: [new Float32Array(shade), 3] }, line.length / 3)
    const held = this.els.indexOf(document.activeElement as HTMLButtonElement)
    this.glow = g; this.wide = at.map(p => p.wide); this.near = -1
    this.els = g.topics.map((t, k) => {
      const name = a.clusters[k].label, el = h('button', { type: 'button', class: 'fog topic', 'aria-label': `${name}，${t.count} 段记忆，看它为什么亮`, onclick: () => this.card(k) }, h('span', {}, name.split(' · ').slice(0, 2).join(' · ')))
      for (const [ev, on] of [['pointerenter', true], ['focus', true], ['pointerleave', false], ['blur', false]] as const) el.addEventListener(ev, () => { this.near = on ? k : -1; this.host.sky.pace.poke(1200) })
      return el
    })
    this.box.replaceChildren(...this.els); if (held >= 0) this.els[held]?.focus()
    this.host.sky.pace.poke(3000)
  }
  private fill(o: THREE.Points | THREE.LineSegments, data: Record<string, [Float32Array, number]>, n: number) {
    const g = new THREE.BufferGeometry()
    for (const [k, [v, s]] of Object.entries(data)) g.setAttribute(k, new THREE.BufferAttribute(v, s))
    g.setDrawRange(0, n); o.geometry.dispose(); o.geometry = g
  }

  /** Why this place shines, the memories that make it so, and the way to its limb. */
  private card(k: number) {
    const g = this.glow!, t = g.topics[k], name = this.host.sky.tree.data.clusters[k].label
    const from = (id: number, text: string) => h('button', { type: 'button', class: 'from', onclick: () => { m.close(); this.host.open(id) } }, text)
    const m = modal('为什么亮',
      h('p', { class: 'insight' }, name), h('p', {}, t.why),
      h('div', { class: 'froms' }, t.last && from(t.last.id, `最近的一段 · ${day(t.last.ts)}`), t.most && from(t.most.id, `引用最多的一段 · ${t.most.n} 次`)),
      t.bond && h('div', {}, h('p', { class: 'hint' }, `最近的一条光脉：${t.bond.why}`), h('div', { class: 'froms' }, from(t.bond.a, '一端的记忆'), from(t.bond.b, '另一端的记忆'))),
      h('div', {}, t.insights.map(s => h('div', {}, h('p', { class: 'hint' }, `${day(s.ts)} 你认可的领悟：${s.text}`), h('div', { class: 'froms' }, s.ids.map((id, i) => from(id, s.ids.length > 1 ? `依据 ${i + 1}` : '依据')))))),
      h('details', {}, h('summary', {}, '光是怎么画的'), h('p', { class: 'hint' }, `一盏小灯是一段记忆，越新、被引用越多就越亮，领悟的依据更亮。细线是光脉，条数多时每条画得淡些。${g.shown < g.total ? `记忆太多，这里从 ${num(g.total)} 段里均匀画出 ${num(g.shown)} 段，段数也按画出的算。` : ''}森林、海水和极光只是风景。`)),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { m.close(); this.host.sky.highlight(this.host.sky.cluster(k), true); this.host.sky.visit(k) } }, '落到这根枝')))
    m.classList.add('lamp')
  }

  private frame(cam: THREE.PerspectiveCamera) {
    const sky = this.host.sky, now = performance.now() / 1000, dt = Math.min(0.06, now - this.last), to = this.glow ? Math.max(0, 1 - sky.way.p / GONE) : 0
    this.last = now; this.u.uA.value += (to - this.u.uA.value) * (sky.calm ? 1 : Math.min(1, dt * 5)); this.u.uNear.value = this.near
    this.lamps.visible = this.ties.visible = this.u.uA.value > 0.01; this.box.classList.toggle('off', sky.way.p > 0.03)
    if (!this.lamps.visible) return
    const tall = 1 / Math.tan(cam.fov * Math.PI / 360); this.u.uPx.value = sky.tree.u.uView.value.y / 2 * tall
    this.eye.setFromMatrixPosition(cam.matrixWorld)
    const names: { x: number; y: number }[] = []
    this.mid.map((p, k) => k).sort((a, b) => this.glow!.topics[b].light - this.glow!.topics[a].light).forEach(k => {
      const el = this.els[k], p = this.mid[k], v = this.v.copy(p), n = this.n.copy(p).setY(p.y - SEA + RADIUS).normalize(), d = v.distanceTo(this.eye)
      el.hidden = n.dot(this.eye) - n.dot(p) < 0.12 * d
      if (el.hidden) return
      v.project(cam)
      const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight, size = Math.max(44, 2 * this.wide[k] * RADIUS * tall / d * innerHeight / 2)
      el.style.width = el.style.height = `${size.toFixed(0)}px`; el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`
      const free = !names.some(q => Math.abs(q.x - x) < 110 && Math.abs(q.y - y - size / 2) < 22); el.classList.toggle('named', free); if (free) names.push({ x, y: y + size / 2 })
    })
  }
}
