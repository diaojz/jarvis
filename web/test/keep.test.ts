import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ago, told } from '../src/keep.ts'

const k = { id: 'a', name: '林一', at: 1000, error: '', copies: 3, running: false }

test('多久以前，时钟倒退也不出现负数', () => {
  assert.equal(ago(1000, 900), '刚刚')
  assert.equal(ago(0, 59 * 60), '59 分钟前')
  assert.equal(ago(0, 3 * 3600), '3 小时前')
  assert.equal(ago(0, 49 * 3600), '2 天前')
})

test('失败时说原因，也说上一份好的是什么时候', () => {
  assert.equal(told(k, 1000), '上次成功：刚刚，留有 3 份')
  assert.match(told({ ...k, error: '找不到备份文件夹' }, 1000 + 86400), /没有成功：找不到备份文件夹。上次成功：1 天前/)
  assert.equal(told({ ...k, copies: null }, 1000), '上次成功：刚刚')
  assert.match(told({ ...k, at: null, copies: 0 }, 0), /还没有成功过/)
  assert.equal(told({ ...k, running: true, error: 'x' }, 0), '正在备份')
})
