/** Where the memories shine on the planet and how brightly. Pure, no picture in here. */
export interface Place { /** compass direction seen from the tree: the one its limb points to */ turn: number; /** angle away from the tree */ away: number; /** angle its lamps fill */ wide: number }
type P3 = [number, number, number]
const TAU = Math.PI * 2, GOLD = 2.39996
const rnd = (n: number, k: number) => { const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s) }

export const point = (turn: number, away: number): P3 => [Math.sin(away) * Math.sin(turn), Math.cos(away), Math.sin(away) * Math.cos(turn)]
export const angle = (a: P3, b: P3) => Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))

/** Every topic lies in the direction of its limb. Only how far out is free, and that is used to keep them apart: the large ones choose first. */
export function places(limbs: { x: number; z: number }[], counts: number[]): Place[] {
  const all = counts.reduce((a, b) => a + b, 0) || 1, out: Place[] = [], had: { p: P3; wide: number }[] = []
  for (const i of counts.map((_, i) => i).sort((a, b) => counts[b] - counts[a] || a - b)) {
    const turn = Math.atan2(limbs[i].x, limbs[i].z), wide = 0.05 + 0.16 * Math.sqrt(counts[i] / all)
    let best = -Infinity, away = 0.6
    for (let a = 0.34; a <= 1.16; a += 0.02) {
      const p = point(turn, a), room = Math.min(0.5, ...had.map(h => angle(p, h.p) - h.wide - wide)) - 0.08 * Math.abs(a - 0.66)
      if (room > best) { best = room; away = a }
    }
    out[i] = { turn, away, wide }; had.push({ p: point(turn, away), wide })
  }
  return out
}
/** The lamp of one memory within its topic. It keeps its place for as long as the map does; `late` ones find theirs between the others. */
export function lamp(id: number, at: Place): P3 {
  const r = at.wide * Math.sqrt(rnd(id, 1)) * (0.55 + 0.45 * rnd(id, 2)), a = rnd(id, 3) * TAU + id * GOLD, n = point(at.turn, at.away)
  const e: P3 = [Math.cos(at.turn), 0, -Math.sin(at.turn)], s: P3 = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]]
  return [0, 1, 2].map(k => n[k] * Math.cos(r) + (e[k] * Math.cos(a) + s[k] * Math.sin(a)) * Math.sin(r)) as P3
}
/** 0..1. The same things that make a topic bright: new, thought of, understood. `age` in days. */
export const bright = (age: number | null, recalled: number, lit: boolean) => Math.min(1, 0.22 + 0.28 * (age === null ? 0 : 0.5 ** (Math.max(0, age) / 180)) + 0.35 * recalled / (recalled + 2) + (lit ? 0.35 : 0))
/** How strong each of `n` ties is drawn. Their light adds up too: hundreds at full strength are a white cage around the planet. */
export const faint = (n: number) => Math.min(1, (24 / Math.max(1, n)) ** 0.8)
/** A line over the ground from one lamp to another, high enough not to cut through the planet. */
export function arc(a: P3, b: P3, n: number): P3[] {
  const w = angle(a, b), s = Math.sin(w)
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, p = s < 1e-5 ? a : [0, 1, 2].map(k => (a[k] * Math.sin((1 - t) * w) + b[k] * Math.sin(t * w)) / s), up = 1 + 0.10 * w * Math.sin(Math.PI * t)
    return [p[0] * up, p[1] * up, p[2] * up] as P3
  })
}
