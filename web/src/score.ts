import type { Evolve } from './api'

/** The hit rate, or plainly that there is not enough to have one. */
export const score = (s: Evolve['score']) => !s.n ? '还没有判过对错的预测。'
  : s.rate == null ? `猜中 ${s.hits} 次，共 ${s.n} 次。样本不足，满 ${s.need} 次才算命中率。`
  : `共 ${s.n} 次，猜中 ${s.hits} 次，命中率 ${Math.round(s.rate * 100)}%。`

export const spent = (e: Pick<Evolve, 'on' | 'used' | 'cap'>) => `${e.on ? '' : '自动整理没有打开 · '}今天用了 ${e.used} / ${e.cap} 次模型调用`
