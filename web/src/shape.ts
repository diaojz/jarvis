import { hash } from './spring.ts'

/** The figure of 刁爷 as plain mathematics: how far a place is from its skin. Nothing is downloaded, the browser grows it in a moment.
 *  Units of the model: the head is about 1.1 wide around the origin, looking at +z; the falling light ends at `HEM`. */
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

const ARM: P[] = [[1.16, -2.40, -0.14, 0.27], [1.40, -3.5, -0.26, 0.235], [1.62, -4.8, -0.22, 0.19], [1.80, -6.0, 0.10, 0.155], [1.92, -6.9, 0.36, 0.105], [1.98, -7.8, 0.58, 0.03]]

/** A grown man at rest, cut in planes that catch the light: brow, bridge of the nose, cheekbone, jaw. The lids are lowered; an open eye without a person behind it is what frightens. */
export const head: Field = (x, y, z) => {
  x = abs(x)
  let d = melt(egg(x, y - 0.22, z + 0.12, 0.535, 0.60, 0.66), egg(x, y + 0.27, z - 0.06, 0.395, 0.58, 0.45), 0.30)
  d = melt(d, egg(x - 0.26, y + 0.40, z - 0.05, 0.10, 0.15, 0.18), 0.24)                            // corner of the jaw
  d = melt(d, limb(x, y, z, [0.27, -0.45, 0.08, 0.10], [0.07, -0.70, 0.31, 0.080]), 0.24)            // and its line
  d = melt(d, egg(x, y + 0.735, z - 0.35, 0.125, 0.080, 0.10), 0.22)                                // chin
  d = melt(d, egg(x - 0.29, y + 0.20, z - 0.31, 0.12, 0.075, 0.12), 0.16)                           // cheekbone
  d = melt(d, limb(x, y, z, [0.07, 0.065, 0.500, 0.040], [0.34, 0.075, 0.375, 0.040]), 0.12)        // brow
  d = carve(d, egg(x - 0.19, y + 0.065, z - 0.60, 0.125, 0.070, 0.150), 0.10)
  d = melt(d, egg(x - 0.19, y + 0.078, z - 0.395, 0.098, 0.064, 0.098), 0.02)                       // lid
  d = melt(d, limb(x, y, z, [0, 0.02, 0.500, 0.030], [0, -0.265, 0.605, 0.042]), 0.07)              // nose
  d = melt(d, egg(x - 0.058, y + 0.285, z - 0.535, 0.040, 0.036, 0.055), 0.04)
  d = melt(d, egg(x, y + 0.485, z - 0.42, 0.18, 0.11, 0.09), 0.10)                                  // lips
  d = melt(d, egg(x, y + 0.462, z - 0.500, 0.125, 0.022, 0.034), 0.025)
  d = melt(d, egg(x, y + 0.512, z - 0.497, 0.105, 0.027, 0.036), 0.025)
  return melt(d, egg(x - 0.535, y + 0.09, z + 0.04, 0.035, 0.135, 0.080), 0.05)                     // ear
}
/** How low the hair reaches: a line over the forehead, down in front of the ear, and to the nape. */
const hairline = (x: number, z: number) => z > 0.16 ? -0.04 + 0.47 * min(1, (z - 0.16) / 0.20) + 0.03 * Math.sin(x * 9 + 1) : -0.04 - 0.40 * min(1, (0.16 - z) / 0.5)
/** The ground the hair grows on, a little fuller at the back of the head. */
export const mane: Field = (x, y, z) => -melt(-egg(x, y - 0.21, z + 0.11, 0.592, 0.665, 0.785), y - hairline(x, z), 0.03)
/** Short hair, strand by strand: brushed up and to one side in front, close at the sides. `root` and `normal` on the ground it grows on; `n` points on each. */
export function crop(root: Float32Array, normal: Float32Array, n: number) {
  const count = root.length / 3, pos = new Float32Array(count * n * 3), out = new Float32Array(pos.length), along = new Float32Array(count * n)
  for (let i = 0; i < count; i++) {
    const [x, y, z] = root.subarray(i * 3, i * 3 + 3), [a, b, c] = normal.subarray(i * 3, i * 3 + 3), top = max(0, min(1, (y - 0.30) / 0.40)), front = max(0, min(1, (z + 0.1) / 0.5))
    // Strands that stand together lean the same way.
    const lock = Math.sin(x * 17 + 3 * Math.sin(z * 6)) + Math.sin(z * 15 + x * 5), long = (0.055 + top * (0.17 + 0.13 * front)) * (0.65 + 0.5 * hash(i + 0.19)), u = 0.45 * top + 0.10 * lock * top + 0.16 * (hash(i + 0.61) - 0.5), v = top * 0.55 - (1 - top) * 0.8, w = -0.55 - 0.25 * (1 - top) + 0.16 * (hash(i + 0.83) - 0.5)
    for (let k = 0; k < n; k++) {
      const t = (k + hash(i * 7 + k + 0.37)) / n, up = 0.75 * t - 0.30 * t * t, q = i * n + k, X = a + u * t * 1.3, Y = b + v * t * 0.5, Z = c + w * t * 0.7, l = hypot(X, Y, Z) || 1
      pos.set([x + long * (a * up + u * t * t), y + long * (b * up + v * t * (0.4 + 0.3 * front)), z + long * (c * up + w * t * t)], q * 3); out.set([X / l, Y / l, Z / l], q * 3); along[q] = t
    }
  }
  return { pos, normal: out, along }
}
const arm: Field = (x, y, z) => chain(abs(x), y, z, ARM, 0.3)
/** A plain round collar, close to the neck. */
export const collar: Field = (x, y, z) => max(abs(hypot(x, z + 0.17) - 0.40 + 0.25 * (y + 1.9)) - 0.03, abs(y + 1.93) - 0.13)
export const body: Field = (x, y, z) => {
  const s = abs(x)
  let d = limb(s, y, z, [0, -0.55, -0.14, 0.27], [0, -1.95, -0.18, 0.29])
  d = melt(d, limb(s, y, z, [0.10, -1.78, -0.22, 0.20], [0.95, -2.20, -0.17, 0.20]), 0.30)          // neck into shoulder
  d = melt(d, limb(s, y, z, [0.1, -2.10, -0.20, 0.24], [1.14, -2.36, -0.14, 0.30]), 0.40)
  d = melt(d, egg(s, y + 3.2, z + 0.06, 0.98, 1.42, 0.58), 0.5)
  d = melt(d, egg(s - 0.42, y + 2.95, z - 0.30, 0.42, 0.34, 0.20), 0.30)                            // chest
  d = melt(d, egg(s, y + 4.9, z + 0.02, 0.74, 1.3, 0.44), 0.7)
  d = melt(d, egg(s, y + 6.6, z + 0.02, 0.76, 1.25, 0.54), 0.8)
  return melt(melt(d, arm(x, y, z), 0.3), collar(x, y, z), 0.04)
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

const TAU = Math.PI * 2, GOLD = 0.6180339887
/** Places spread evenly over a surface: which triangle, and where in it. Any first part of them covers the whole surface as well, so fewer can be drawn. `weight` draws more of them to where it matters. */
export function scatter(pos: ArrayLike<number>, index: ArrayLike<number>, n: number, weight: (x: number, y: number, z: number) => number = () => 1) {
  const sum = new Float64Array(index.length / 3), tri = new Uint32Array(n), at = new Float32Array(n * 2); let all = 0
  for (let i = 0; i < sum.length; i++) {
    const [a, b, c] = [index[i * 3] * 3, index[i * 3 + 1] * 3, index[i * 3 + 2] * 3], x = pos[b] - pos[a], y = pos[b + 1] - pos[a + 1], z = pos[b + 2] - pos[a + 2], u = pos[c] - pos[a], v = pos[c + 1] - pos[a + 1], w = pos[c + 2] - pos[a + 2]
    all += hypot(y * w - z * v, z * u - x * w, x * v - y * u) * weight(pos[a], pos[a + 1], pos[a + 2]); sum[i] = all
  }
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) * GOLD % 1) * all; let lo = 0, hi = sum.length - 1
    while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m] < t) lo = m + 1; else hi = m }
    let u = hash(i + 0.17), v = hash(i + 0.71); if (u + v > 1) { u = 1 - u; v = 1 - v }
    tri[i] = lo; at[i * 2] = u; at[i * 2 + 1] = v
  }
  /** The value of something known at the corners, at every one of the places. */
  return (of: ArrayLike<number>, size: number) => {
    const out = new Float32Array(n * size)
    for (let i = 0; i < n; i++) { const t = tri[i] * 3, u = at[i * 2], v = at[i * 2 + 1], a = index[t] * size, b = index[t + 1] * size, c = index[t + 2] * size; for (let k = 0; k < size; k++) out[i * size + k] = of[a + k] * (1 - u - v) + of[b + k] * u + of[c + k] * v }
    return out
  }
}
/** Below the hips and the hands the body runs out in falling light, close together, not like a skirt. */
export function gown(n: number): Strands {
  const root = new Float32Array(n * 4), flow = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const q = i % 10, s = hash(i + 0.13), own = hash(i + 0.79)
    if (q < 8) {
      const a = hash(i + 0.31) * TAU, y = -4.7 - 2.3 * s, c = Math.sin(a), d = Math.cos(a); let lo = 0, hi = 1.6
      for (let k = 0; k < 14; k++) { const r = (lo + hi) / 2; if (body(c * r, y, d * r) < 0) lo = r; else hi = r }
      lo += 0.03; root.set([c * lo, y, d * lo, (y - HEM) * (0.55 + 0.45 * hash(i + 0.57))], i * 4); flow.set([c, d, 0.10 + 0.30 * hash(i + 0.47), own], i * 4)
    } else {
      const side = q === 8 ? -1 : 1, t = 2.6 + 2.3 * s, k = Math.floor(t), a = ARM[k], b = ARM[k + 1], u = t - k, w = hash(i + 0.31) * TAU, r = (a[3] + (b[3] - a[3]) * u) * 0.9
      root.set([side * (a[0] + (b[0] - a[0]) * u + Math.cos(w) * r), a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + Math.sin(w) * r, 0.8 + 1.5 * hash(i + 0.57) * (0.4 + 0.6 * s)], i * 4)
      flow.set([side * 0.55, -0.55, 0.12 + 0.2 * hash(i + 0.47), own], i * 4)
    }
  }
  return { root, flow, count: n }
}
