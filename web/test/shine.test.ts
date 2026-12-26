import assert from 'node:assert/strict'
import { test } from 'node:test'
import { angle, arc, bright, faint, lamp, places, point } from '../src/shine.ts'
import { pads } from '../src/wood.ts'

const sets = [[3], [2, 1], [30, 20, 16, 13, 10, 7, 4], Array.from({ length: 14 }, (_, i) => 1400 - i * 90)]
const limbs = (c: number[]) => { const all = c.reduce((a, b) => a + b); return pads(c.map(n => n / all)) }

test('a topic lies in the direction of its limb', () => {
  for (const c of sets) { const at = limbs(c); places(at, c).forEach((p, k) => { const q = point(p.turn, p.away); assert.ok(Math.abs(Math.atan2(q[0], q[2]) - Math.atan2(at[k].x, at[k].z)) < 1e-9) }) }
})
test('topics do not lie on top of each other, nor on the tree', () => {
  for (const c of sets) {
    const ps = places(limbs(c), c), at = ps.map(p => point(p.turn, p.away))
    ps.forEach((p, i) => { assert.ok(p.away - p.wide > 0.1); at.forEach((q, j) => { if (i < j) assert.ok(angle(at[i], q) > 0.75 * Math.max(p.wide, ps[j].wide), `${c.length}: ${i} ${j}`) }) })
  }
})
test('a lamp stays within its topic and keeps its place', () => {
  const p = places(limbs(sets[2]), sets[2])[0]
  for (let id = 1; id < 3000; id += 7) { const q = lamp(id, p); assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-9 && angle(q, point(p.turn, p.away)) <= p.wide + 1e-6); assert.deepEqual(q, lamp(id, p)) }
})
test('what is new, thought of or understood is brighter, and nothing is dark', () => {
  assert.ok(bright(1, 0, false) > bright(900, 0, false) && bright(900, 3, false) > bright(900, 0, false) && bright(900, 0, true) > bright(900, 0, false))
  assert.ok(bright(null, 0, false) > 0.2 && bright(0, 1e6, true) <= 1 && bright(-50, 0, false) <= 1)
})
test('a tie runs above the ground, also between neighbours and from a place to itself', () => {
  const a = point(0, 0.5), b = point(2, 1)
  const l = arc(a, b, 14); assert.equal(l.length, 15); assert.ok(l.every(p => Math.hypot(...p) >= 1 - 1e-9)); assert.ok(angle(l[14], b) < 1e-6)
  assert.ok(arc(a, a, 14).flat().every(Number.isFinite))
})
test('a few ties are drawn in full, many together do not outshine the planet', () => {
  assert.equal(faint(0), 1); assert.equal(faint(9), 1)
  assert.ok(faint(400) < 0.15 && faint(400) > 0.05 && 400 * faint(400) < 60)
})
