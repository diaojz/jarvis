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
  const u = px - X * t, v = py - Y * t, w = pz - Z * t
  return sqrt(u * u + v * v + w * w) - a[3] - (b[3] - a[3]) * t
}
const chain = (x: number, y: number, z: number, c: P[], k: number) => { let d = limb(x, y, z, c[0], c[1]); for (let i = 1; i + 1 < c.length; i++) d = melt(d, limb(x, y, z, c[i], c[i + 1]), k); return d }

const ARM: P[] = [[1.02, -2.42, -0.14, 0.25], [1.27, -3.5, -0.28, 0.225], [1.58, -4.8, -0.24, 0.185], [1.86, -6.0, 0.14, 0.155], [2.04, -6.9, 0.48, 0.105], [2.14, -7.8, 0.78, 0.03]]

/** A young, friendly face, drawn rather than copied from life: round cheeks, a small nose, a soft chin. Eyes, brows and mouth are painted on it in light. */
export const head: Field = (x, y, z) => {
  x = abs(x)
  let d = melt(egg(x, y - 0.20, z + 0.12, 0.57, 0.62, 0.68), egg(x, y + 0.20, z - 0.08, 0.465, 0.53, 0.46), 0.36)
  d = melt(d, egg(x - 0.24, y + 0.27, z - 0.30, 0.17, 0.15, 0.17), 0.20)                            // cheek
  d = melt(d, egg(x, y + 0.64, z - 0.33, 0.12, 0.09, 0.11), 0.18)                                   // chin
  d = carve(d, egg(x - 0.21, y + 0.05, z - 0.76, 0.16, 0.11, 0.22), 0.14)
  d = melt(d, limb(x, y, z, [0, -0.08, 0.500, 0.024], [0, -0.275, 0.580, 0.036]), 0.09)             // nose
  d = melt(d, egg(x, y + 0.465, z - 0.475, 0.10, 0.045, 0.05), 0.08)                                // where the mouth lies
  return melt(d, egg(x - 0.555, y + 0.07, z + 0.03, 0.045, 0.115, 0.075), 0.05)                     // ear
}
/** Short hair, parted at one side, in soft locks that taper to a point. */
const LOCKS: P[][] = [
  [[0.11, 0.74, 0.27, 0.05], [0.03, 0.62, 0.49, 0.095], [-0.05, 0.40, 0.605, 0.082], [-0.17, 0.165, 0.625, 0.008]],
  [[0.09, 0.76, 0.22, 0.05], [-0.12, 0.64, 0.43, 0.105], [-0.26, 0.39, 0.545, 0.092], [-0.40, 0.125, 0.53, 0.008]],
  [[0.06, 0.78, 0.14, 0.05], [-0.27, 0.65, 0.32, 0.115], [-0.47, 0.33, 0.40, 0.100], [-0.565, -0.04, 0.35, 0.010]],
  [[0.03, 0.80, 0.02, 0.05], [-0.38, 0.60, 0.16, 0.11], [-0.575, 0.20, 0.15, 0.10], [-0.575, -0.22, 0.19, 0.018]],
  [[0.13, 0.74, 0.27, 0.05], [0.19, 0.63, 0.47, 0.092], [0.25, 0.42, 0.570, 0.078], [0.37, 0.180, 0.550, 0.008]],
  [[0.15, 0.76, 0.21, 0.05], [0.31, 0.64, 0.38, 0.105], [0.45, 0.36, 0.43, 0.095], [0.55, 0.00, 0.37, 0.010]],
  [[0.17, 0.78, 0.08, 0.05], [0.42, 0.60, 0.18, 0.11], [0.58, 0.20, 0.15, 0.10], [0.575, -0.24, 0.19, 0.018]],
  ...Array.from({ length: 9 }, (_, i): P[] => { const a = 1.75 + 2.78 * i / 8, c = Math.sin(a), d = Math.cos(a), q = 0.10 * hash(i + 0.3)
    return [[c * 0.56, 0.20, -0.13 + d * 0.66, 0.13], [c * 0.57, -0.22, -0.10 + d * 0.62, 0.125], [c * 0.50, -0.50, -0.10 + d * 0.54, 0.075], [c * 0.58, -0.66 - q, -0.10 + d * 0.62, 0.014]] }),
]
export const mane: Field = (x, y, z) => {
  let d = carve(egg(x, y - 0.24, z + 0.14, 0.645, 0.665, 0.755), egg(x, y + 0.36, z - 0.62, 0.54, 0.74, 0.62), 0.06)
  for (const c of LOCKS) d = melt(d, chain(x, y, z, c, 0.05), 0.026)
  return d
}
const arm: Field = (x, y, z) => chain(abs(x), y, z, ARM, 0.3)
/** The collar of the coat stands up around the neck and is open in front. */
export const collar: Field = (x, y, z) => {
  const r = hypot(x, z + 0.17), d = max(abs(r - 0.43 - 0.20 * (y + 1.9)) - 0.035, abs(y + 1.83) - 0.27)
  return max(d, -max(abs(x) - 0.05 - 0.55 * max(0, y + 2.05), -z))
}
export const body: Field = (x, y, z) => {
  const s = abs(x)
  let d = limb(s, y, z, [0, -0.60, -0.12, 0.215], [0, -1.95, -0.18, 0.235])
  d = melt(d, limb(s, y, z, [0.1, -2.06, -0.20, 0.22], [1.00, -2.38, -0.14, 0.27]), 0.50)
  d = melt(d, egg(s, y + 3.2, z + 0.06, 0.86, 1.42, 0.56), 0.6)
  d = melt(d, egg(s, y + 4.9, z + 0.02, 0.60, 1.3, 0.42), 0.7)
  d = melt(d, egg(s, y + 6.6, z + 0.02, 0.80, 1.25, 0.58), 0.8)
  return melt(melt(d, arm(x, y, z), 0.4), collar(x, y, z), 0.04)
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
/** A cape: it starts along the ridge of the shoulders and falls over them to all sides. `flow` = [direction x, direction z, how far out, a number of its own]. */
export function cape(n: number): Strands {
  const root = new Float32Array(n * 4), flow = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const x = (hash(i + 0.13) * 2 - 1) * 1.22, s = abs(x), y = -2.12 - 0.22 * s, a = (hash(i + 0.31) - 0.5) * 2.5, c = Math.sin(a), d = Math.cos(a); let lo = 0, hi = 0.9
    for (let k = 0; k < 14; k++) { const r = (lo + hi) / 2; if (body(x, y + d * r, -0.16 + c * r) < 0) lo = r; else hi = r }
    root.set([x, y + d * lo, -0.16 + c * lo, 0.62 + 0.40 * hash(i + 0.57)], i * 4)
    const X = x * 0.75, Z = c * (1.15 - 0.35 * s), l = hypot(X, Z) || 1; flow.set([X / l, Z / l, 0.30 + 0.22 * hash(i + 0.47), hash(i + 0.79)], i * 4)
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
      root.set([c * lo, y, d * lo, y - HEM - 0.5 * hash(i + 0.57)], i * 4); flow.set([c, d, 0.85 + 0.6 * hash(i + 0.47), own], i * 4)
    } else if (q < 9) {
      const side = q === 7 ? -1 : 1, t = 2 + 2.9 * s, k = Math.floor(t), a = ARM[k], b = ARM[k + 1], u = t - k, w = hash(i + 0.31) * TAU, r = (a[3] + (b[3] - a[3]) * u) * 0.9
      root.set([side * (a[0] + (b[0] - a[0]) * u + Math.cos(w) * r), a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + Math.sin(w) * r, 1.3 + 2.3 * hash(i + 0.57) * (0.4 + 0.6 * s)], i * 4)
      flow.set([side * 0.55, -0.55, 0.35 + 0.5 * hash(i + 0.47), own], i * 4)
    } else {
      const x = (s - 0.5) * 2.1
      root.set([x, -2.5 - 0.35 * abs(x), -0.60 + 0.24 * abs(x), 8.2 + 2.6 * hash(i + 0.57)], i * 4); flow.set([x * 0.75, -0.8, 0.9 + 0.5 * hash(i + 0.47), own], i * 4)
    }
  }
  return { root, flow, count: n }
}
