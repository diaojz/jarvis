import assert from 'node:assert/strict'
import { test } from 'node:test'
import { score, spent } from '../src/score.ts'

test('样本不足十次时只说次数，不给百分比', () => {
  assert.match(score({ n: 9, hits: 9, need: 10, rate: null }), /样本不足/)
  assert.doesNotMatch(score({ n: 9, hits: 9, need: 10, rate: null }), /%/)
  assert.match(score({ n: 10, hits: 7, need: 10, rate: 0.7 }), /70%/)
  assert.match(score({ n: 0, hits: 0, need: 10, rate: null }), /还没有/)
})

test('关着的时候不说用了几次', () => {
  assert.equal(spent({ on: false, used: 3, cap: 6 }), '自我进化没有打开')
  assert.match(spent({ on: true, used: 3, cap: 6 }), /3 \/ 6/)
})
