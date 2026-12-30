import assert from 'node:assert/strict'
import { test } from 'node:test'
import { body, gown, hair, hairline, head, HEM, skin } from '../src/shape.ts'

test('the skin of the head is closed and looks outwards', () => {
  const s = skin(head, [-0.9, -1.2, -1.1], [0.9, 1.2, 1.1], 0.05), edges = new Map<string, number>()
  assert.ok(s.index.length > 3000)
  for (let i = 0; i < s.index.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = s.index[i + k], b = s.index[i + (k + 1) % 3], key = a < b ? `${a}-${b}` : `${b}-${a}`
    edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1))
  }
  assert.ok([...edges.values()].every(n => n === 0), 'every edge is used once in each direction')
  for (let i = 0; i < s.pos.length; i += 3) assert.ok(Math.abs(head(s.pos[i], s.pos[i + 1], s.pos[i + 2])) < 0.02)
})

test('the neck reaches into the head, so the figure is one', () => {
  for (let y = -1.6; y < 0; y += 0.02) assert.ok(head(0, y, -0.1) < 0 || body(0, y, -0.1) < 0, `gap at ${y}`)
})

test('hair grows behind the hairline and never crosses the face', () => {
  const h = hair(2000)
  for (let i = 0; i < h.count; i++) {
    const [az, el, end] = h.root.subarray(i * 4, i * 4 + 4)
    assert.ok(el >= hairline(az) - 1e-6)
    assert.ok(Math.abs(end) >= Math.abs(az) - 1e-6 && Math.sign(end) === Math.sign(az), 'it leaves on its own side, away from the front')
    assert.ok(Math.abs(end) > 1.6, 'at the ears or behind them')
  }
})

test('the gown starts at the figure and ends above the ground', () => {
  const g = gown(2000)
  for (let i = 0; i < g.count; i++) {
    const [x, y, z, len] = g.root.subarray(i * 4, i * 4 + 4)
    assert.ok(Math.abs(body(x, y, z)) < 0.3, `root at ${x}, ${y}, ${z}`)
    assert.ok(len > 0 && y - len >= HEM - 0.6)
  }
})
