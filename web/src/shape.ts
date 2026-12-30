import { hash } from './spring.ts'

/** The figure of 守汐 as plain mathematics: how far a place is from its skin. Nothing is downloaded, the browser grows it in a moment.
 *  Units of the model: the head is about 1.1 wide around the origin, looking at +z; the hem of the gown lies at `HEM`. */
export type Field = (x: number, y: number, z: number) => number
export interface Skin { pos: Float32Array; normal: Float32Array; /** 1 in the open, less where the light does not get to. */ open: Float32Array; index: Uint32Array }
/** Strands of light. `root` = where it starts and how long it is, `flow` = [direction x, direction z, how far it swings out, a number of its own]. */
export interface Strands { root: Float32Array; flow: Float32Array; count: number }

/** Below these heights the body is no longer skin but light. */
export const HIP = -7.2, HAND = -7.7, HEM = -14.0
const { hypot, max, min, sqrt, abs } = Math
const melt = (a: number, b: number, k: number) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k / 4 }
const carve = (a: number, b: number, k: number) => -melt(-a, b, k)
const egg = (x: number, y: number, z: number, a: number, b: number, c: number) => {
  const k = hypot(x / a, y / b, z / c), g = hypot(x / (a * a), y / (b * b), z / (c * c))
  return g < 1e-9 ? -min(a, b, c) : k * (k - 1) / g
}
type P = [number, number, number, number]
/** A round limb from one place to the next, each with its own thickness. */
const limb = (x: number, y: number, z: number, a: P, b: P) => {
  const X = b[0] - a[0], Y = b[1] - a[1], Z = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2]
  const t = max(0, min(1, (px * X + py * Y + pz * Z) / (X * X + Y * Y + Z * Z)))
  return hypot(px - X * t, py - Y * t, pz - Z * t) - a[3] - (b[3] - a[3]) * t
}
const chain = (x: number, y: number, z: number, c: P[], k: number) => { let d = limb(x, y, z, c[0], c[1]); for (let i = 1; i + 1 < c.length; i++) d = melt(d, limb(x, y, z, c[i], c[i + 1]), k); return d }

const ARM: P[] = [[1.20, -2.44, -0.14, 0.25], [1.48, -3.5, -0.28, 0.215], [1.80, -4.8, -0.24, 0.175], [2.06, -6.0, 0.14, 0.15], [2.22, -6.9, 0.48, 0.105], [2.30, -7.8, 0.78, 0.03]]

/** A calm human face: brow, nose, closed lips, chin, and the hollows in which the light of the eyes lies. */
export const head: Field = (x, y, z) => {
  x = abs(x)
  let d = melt(egg(x, y - 0.20, z + 0.12, 0.55, 0.64, 0.70), egg(x, y + 0.27, z - 0.10, 0.405, 0.58, 0.45), 0.36)
  d = melt(d, egg(x - 0.29, y + 0.17, z - 0.30, 0.13, 0.10, 0.15), 0.20)                           // cheekbone
  d = melt(d, limb(x, y, z, [0.05, 0.135, 0.545, 0.035], [0.33, 0.150, 0.41, 0.035]), 0.14)         // brow
  d = melt(d, egg(x, y + 0.52, z - 0.42, 0.16, 0.13, 0.115), 0.12)                                  // where the lips lie
  d = melt(d, egg(x, y + 0.775, z - 0.36, 0.13, 0.095, 0.10), 0.14)                                 // chin
  d = carve(d, egg(x - 0.215, y - 0.005, z - 0.72, 0.145, 0.085, 0.25), 0.14)
  d = melt(d, egg(x - 0.205, y + 0.005, z - 0.385, 0.120, 0.085, 0.115), 0.035)                     // lids
  d = melt(d, limb(x, y, z, [0, 0.10, 0.545, 0.034], [0, -0.265, 0.655, 0.046]), 0.085)             // nose
  d = melt(d, egg(x - 0.055, y + 0.300, z - 0.580, 0.042, 0.036, 0.055), 0.05)
  const lips = min(limb(x, y, z, [0.018, -0.497, 0.540, 0.026], [0.108, -0.522, 0.480, 0.010]), limb(x, y, z, [0, -0.560, 0.532, 0.032], [0.090, -0.530, 0.487, 0.010]))
  return melt(d, lips, 0.030)
}
const arm: Field = (x, y, z) => chain(abs(x), y, z, ARM, 0.3)
export const body: Field = (x, y, z) => {
  const s = abs(x)
  let d = limb(s, y, z, [0, -0.66, -0.12, 0.235], [0, -1.95, -0.20, 0.265])
  d = melt(d, limb(s, y, z, [0.1, -2.02, -0.22, 0.22], [1.18, -2.38, -0.14, 0.27]), 0.62)
  d = melt(d, egg(s, y + 3.2, z + 0.06, 0.98, 1.42, 0.60), 0.6)
  d = melt(d, egg(s - 0.36, y + 3.05, z - 0.26, 0.42, 0.46, 0.34), 0.5)
  d = melt(d, egg(s, y + 4.9, z + 0.02, 0.58, 1.3, 0.42), 0.7)
  d = melt(d, egg(s, y + 6.6, z + 0.02, 0.86, 1.25, 0.60), 0.8)
  return melt(d, arm(x, y, z), 0.4)
}

/** Surface nets: one point in every cell the skin passes through. Whole blocks far from it are skipped. */
export function skin(f: Field, lo: [number, number, number], hi: [number, number, number], cell: number, shade: Field = f): Skin {
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / cell / 8) * 8), [X, Y, Z] = n, sx = X + 1, sy = Y + 1, id = (i: number, j: number, k: number) => i + sx * (j + sy * k)
  const val = new Float32Array(sx * sy * (Z + 1)).fill(NaN), point = new Int32Array(val.length).fill(-1), blocks: number[][] = [], reach = 4 * cell * sqrt(3) * 1.6
  for (let k = 0; k < Z; k += 8) for (let j = 0; j < Y; j += 8) for (let i = 0; i < X; i += 8)
    if (abs(f(lo[0] + (i + 4) * cell, lo[1] + (j + 4) * cell, lo[2] + (k + 4) * cell)) < reach) blocks.push([i, j, k])
  const at = (i: number, j: number, k: number) => { const q = id(i, j, k); let v = val[q]; if (v !== v) v = val[q] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell); return v }
  const pos: number[] = [], cells: number[][] = [], index: number[] = []
  for (const [bi, bj, bk] of blocks) for (let k = bk; k < bk + 8; k++) for (let j = bj; j < bj + 8; j++) for (let i = bi; i < bi + 8; i++) {
    let c = 0, x = 0, y = 0, z = 0
    const edge = (a: number, b: number, i0: number, j0: number, k0: number, ax: number) => { if (a < 0 === b < 0) return; const t = a / (a - b); c++; x += i0 + (ax === 0 ? t : 0); y += j0 + (ax === 1 ? t : 0); z += k0 + (ax === 2 ? t : 0) }
    const a = at(i, j, k), b = at(i + 1, j, k), d = at(i, j + 1, k), e = at(i + 1, j + 1, k), g = at(i, j, k + 1), h = at(i + 1, j, k + 1), l = at(i, j + 1, k + 1), m = at(i + 1, j + 1, k + 1)
    const under = +(a < 0) + +(b < 0) + +(d < 0) + +(e < 0) + +(g < 0) + +(h < 0) + +(l < 0) + +(m < 0)
    if (!under || under === 8) continue
    edge(a, b, 0, 0, 0, 0); edge(d, e, 0, 1, 0, 0); edge(g, h, 0, 0, 1, 0); edge(l, m, 0, 1, 1, 0)
    edge(a, d, 0, 0, 0, 1); edge(b, e, 1, 0, 0, 1); edge(g, l, 0, 0, 1, 1); edge(h, m, 1, 0, 1, 1)
    edge(a, g, 0, 0, 0, 2); edge(b, h, 1, 0, 0, 2); edge(d, l, 0, 1, 0, 2); edge(e, m, 1, 1, 0, 2)
    point[id(i, j, k)] = pos.length / 3; cells.push([i, j, k])
    pos.push(lo[0] + (i + x / c) * cell, lo[1] + (j + y / c) * cell, lo[2] + (k + z / c) * cell)
  }
  const quad = (a: number, b: number, c: number, d: number, turn: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (turn) index.push(a, c, b, a, d, c); else index.push(a, b, c, a, c, d) }
  for (const [i, j, k] of cells) {
    const a = at(i, j, k) < 0, p = (x: number, y: number, z: number) => x < 0 || y < 0 || z < 0 ? -1 : point[id(x, y, z)]
    if (a !== at(i + 1, j, k) < 0) quad(p(i, j - 1, k - 1), p(i, j, k - 1), p(i, j, k), p(i, j - 1, k), !a)
    if (a !== at(i, j + 1, k) < 0) quad(p(i - 1, j, k - 1), p(i - 1, j, k), p(i, j, k), p(i, j, k - 1), !a)
    if (a !== at(i, j, k + 1) < 0) quad(p(i - 1, j - 1, k), p(i, j - 1, k), p(i, j, k), p(i - 1, j, k), !a)
  }
  const N = pos.length / 3, out = new Float32Array(pos), normal = new Float32Array(N * 3), open = new Float32Array(N), e = cell * 0.5
  for (let i = 0; i < N * 3; i += 3) {
    let x = out[i], y = out[i + 1], z = out[i + 2], a = 0, b = 0, c = 0
    // Two small steps onto the true skin take away the last trace of the grid.
    for (let s = 0; s < 3; s++) {
      a = f(x + e, y, z) - f(x - e, y, z); b = f(x, y + e, z) - f(x, y - e, z); c = f(x, y, z + e) - f(x, y, z - e)
      const l = hypot(a, b, c) || 1, d = max(-e, min(e, f(x, y, z))); a /= l; b /= l; c /= l
      if (s < 2) { x -= a * d; y -= b * d; z -= c * d }
    }
    out[i] = x; out[i + 1] = y; out[i + 2] = z; normal[i] = a; normal[i + 1] = b; normal[i + 2] = c
    let dark = 0
    for (const [h, w] of [[0.12, 0.35], [0.32, 0.35], [0.8, 0.3]]) dark += w * max(0, 1 - shade(x + a * h, y + b * h, z + c * h) / h)
    open[i / 3] = 1 - min(1, dark)
  }
  return { pos: out, normal, open, index: new Uint32Array(index) }
}

const TAU = Math.PI * 2
/** The scalp the hair lies on: middle and half sizes. */
export const SCALP = { at: [0, 0.20, -0.12], size: [0.575, 0.675, 0.725] } as const
/** From where on, seen from the middle of the head, hair grows: high above the forehead, low at the back. `az`: 0 is the front. */
export const hairline = (az: number) => 0.76 - 1.20 * Math.pow((1 - Math.cos(az)) / 2, 0.62)
/** Hair. `root` = [azimuth, height, azimuth where it leaves the head, length], `flow` = [height where it leaves, how loose, lock, a number of its own]. */
export function hair(n: number): Strands {
  const root = new Float32Array(n * 4), flow = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const lock = Math.floor(hash(i + 0.17) * 46), side = lock % 2 ? 1 : -1, k = hash(lock + 0.61)
    // Hair falls in locks. From the parting it goes to its own side, and none of it ever crosses the face.
    const az = side * (0.05 + (Math.PI - 0.05) * min(1, max(0, k + (hash(i + 0.29) - 0.5) * 0.20))), low = hairline(az), el = low + (1.50 - low) * hash(i + 0.43) ** 1.25
    const end = side * (1.62 + 1.40 * min(1, max(0, 0.75 * hash(lock + 0.83) * k ** 0.4 + 0.25 * hash(i + 0.91))))
    root.set([az, el, abs(end) < abs(az) ? az : end, 0.62 + 0.38 * hash(lock + 0.37) + 0.16 * hash(i + 0.71)], i * 4)
    flow.set([-0.10 - 0.35 * hash(i + 0.53), hash(i + 0.67) ** 2, lock / 46, hash(i + 0.79)], i * 4)
  }
  return { root, flow, count: n }
}
/** A cape: it starts along the ridge of the shoulders and falls over them to all sides. `flow` = [direction x, direction z, how far out, a number of its own]. */
export function cape(n: number): Strands {
  const root = new Float32Array(n * 4), flow = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const x = (hash(i + 0.13) * 2 - 1) * 1.42, s = abs(x), y = -2.12 - 0.22 * s, a = (hash(i + 0.31) - 0.5) * 2.5, c = Math.sin(a), d = Math.cos(a); let lo = 0, hi = 0.9
    for (let k = 0; k < 14; k++) { const r = (lo + hi) / 2; if (body(x, y + d * r, -0.16 + c * r) < 0) lo = r; else hi = r }
    root.set([x, y + d * lo, -0.16 + c * lo, 0.62 + 0.40 * hash(i + 0.57)], i * 4)
    const X = x * 0.75, Z = c * (1.15 - 0.35 * s), l = hypot(X, Z) || 1; flow.set([X / l, Z / l, 0.50 + 0.30 * hash(i + 0.47), hash(i + 0.79)], i * 4)
  }
  return { root, flow, count: n }
}
/** The gown: from the breast and the hips to the ground, from the forearms like sleeves, and from the shoulders down the back. */
export function gown(n: number): Strands {
  const root = new Float32Array(n * 4), flow = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const q = i % 10, s = hash(i + 0.13), own = hash(i + 0.79)
    if (q < 7) {
      const a = hash(i + 0.31) * TAU, y = q < 4 ? -2.75 - 0.9 * s - 0.35 * Math.cos(2 * a) : -5.2 - 1.6 * s, c = Math.sin(a), d = Math.cos(a); let lo = 0, hi = q < 4 ? 1.02 : 1.6
      for (let k = 0; k < 14; k++) { const r = (lo + hi) / 2; if (body(c * r, y, d * r) < 0) lo = r; else hi = r }
      root.set([c * lo, y, d * lo, y - HEM - 0.5 * hash(i + 0.57)], i * 4); flow.set([c, d, 1.5 + 0.9 * hash(i + 0.47), own], i * 4)
    } else if (q < 9) {
      const side = q === 7 ? -1 : 1, t = 2 + 2.9 * s, k = Math.floor(t), a = ARM[k], b = ARM[k + 1], u = t - k, w = hash(i + 0.31) * TAU, r = (a[3] + (b[3] - a[3]) * u) * 0.9
      root.set([side * (a[0] + (b[0] - a[0]) * u + Math.cos(w) * r), a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + Math.sin(w) * r, 1.3 + 2.3 * hash(i + 0.57) * (0.4 + 0.6 * s)], i * 4)
      flow.set([side * 0.55, -0.55, 0.35 + 0.5 * hash(i + 0.47), own], i * 4)
    } else {
      const x = (s - 0.5) * 2.1
      root.set([x, -2.5 - 0.35 * abs(x), -0.60 + 0.24 * abs(x), 8.2 + 2.6 * hash(i + 0.57)], i * 4); flow.set([x * 0.75, -0.8, 1.5 + 0.8 * hash(i + 0.47), own], i * 4)
    }
  }
  return { root, flow, count: n }
}
