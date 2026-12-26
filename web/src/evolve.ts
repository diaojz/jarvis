/** What JARVIS found by itself while nobody needed it. All of it is a guess until the person says yes. */
import { del, get, post, DEMO, KIND } from './api'
import type { Evolve, Insight, Seal } from './api'
import { act, day, h, toast } from './dom'
import type { Ctx, Panel } from './panels'
import { score, spent } from './score'

export const NAME: Record<Insight['kind'], string> = { link: '远隔的联系', clash: '前后矛盾', change: '你变了', view: '对你的理解', question: '想问你' }

export const found: Panel = async (c, box, alive) => {
  const base = `/p/${c.pid}/evolve`, list = h('div', { class: 'findings' }), seals = h('div', { class: 'findings' }), tally = h('p', { class: 'hint' }), use = h('p', { class: 'hint' })
  const paint = (e: Evolve) => {
    if (!alive()) return
    use.textContent = spent(e)
    list.replaceChildren(...e.insights.length ? e.insights.map(i => insight(c, i, paint)) : [h('div', { class: 'empty' },
      e.on ? '还没有发现。你不用它、又有新记忆的时候，它会自己整理。' : '打开后，它会在你不用的时候重读新记忆，找出你可能没注意到的联系和矛盾。',
      !e.on && !DEMO && h('button', { type: 'button', onclick: () => c.show('settings') }, '去设置里打开'))])
    tally.textContent = score(e.score)
    seals.replaceChildren(...e.seals.map(s => seal(c, s, paint)))
  }
  const choice = h('textarea', { rows: 2, maxlength: 500, 'aria-label': '你要做的选择', placeholder: '例如：周末要不要答应老同学去爬山' })
  const lock = h('button', { type: 'button', onclick: act(async () => {
    if (choice.value.trim().length < 4) return toast('先写下你要做的选择', true)
    await post<Seal>(`${base}/seals`, { text: choice.value.trim() })
    choice.value = ''; toast('预测已封存')
    paint(await get<Evolve>(base))
  }) }, '封存一个预测')
  box.append(use, list, h('h3', {}, '封存预测'),
    h('p', { class: 'hint' }, '写下一个还没做的选择，它先猜你会怎么选，锁起来。等你记下实际的选择，才能揭晓。每封存一个会调用一次模型，算在每天的次数里。'),
    ...DEMO ? [] : [choice, h('div', { class: 'row' }, lock)], tally, seals)
  paint(await get<Evolve>(base))
}

function insight(c: Ctx, i: Insight, paint: (e: Evolve) => void) {
  const say = (agreed: boolean) => act(async () => paint(await post<Evolve>(`/p/${c.pid}/evolve/insights/${i.id}`, { agreed: !!i.agreed === agreed && i.agreed != null ? null : agreed })))
  const ask = i.kind === 'question', a = h('textarea', { rows: 2, 'aria-label': '你的回答' })
  return h('article', { class: i.agreed === 0 ? 'finding no' : 'finding' },
    h('small', {}, `${NAME[i.kind]} · ${day(i.ts)}${i.private ? ' · 只留本机' : ''}`),
    i.before && h('p', { class: 'was' }, h('span', {}, '以前以为：'), i.before),
    h('p', { class: 'guess' }, i.text),
    i.sources.map(s => h('button', { type: 'button', class: 'ghost proof', title: '打开这段记忆', onclick: () => c.open(s.id) },
      h('small', {}, `${KIND[s.kind] ?? s.kind} · ${day(s.ts)} · ${s.title}`), `「${s.quote}」`)),
    ask && i.agreed !== 0 && a,
    h('div', { class: 'row' },
      ask && i.agreed !== 0 && h('button', { type: 'button', onclick: act(async () => {
      if (!a.value.trim()) return toast('先写下你的回答', true)
      const e = await post<Evolve>(`/p/${c.pid}/evolve/insights/${i.id}/answer`, { text: a.value.trim() })
      toast(i.private ? '已记住，只留本机' : '已记住'); paint(e); await c.refresh()
    }) }, '回答并记住'),
      !ask && h('button', { type: 'button', class: 'ghost', 'aria-pressed': String(i.agreed === 1), onclick: say(true) }, '是这样'),
      h('button', { type: 'button', class: 'ghost', 'aria-pressed': String(i.agreed === 0), onclick: say(false) }, ask ? '别问这个' : '不是'),
      i.agreed != null && h('small', {}, i.agreed ? ask ? '你回答过了' : '以后回答时会参考，再点一次撤销' : '不会再提，再点一次撤销')))
}

function seal(c: Ctx, s: Seal, paint: (e: Evolve) => void) {
  const base = `/p/${c.pid}/evolve`, real = h('textarea', { rows: 2, maxlength: 500, 'aria-label': '你实际的选择', placeholder: '你最后怎么选的' })
  const drop = h('button', { type: 'button', class: 'ghost', onclick: act(async () => { if (confirm('删掉这个预测？')) paint(await del<Evolve>(`${base}/seals/${s.id}`)) }) }, '删除')
  const judge = (hit: boolean) => act(async () => paint(await post<Evolve>(`${base}/seals/${s.id}/hit`, { hit: s.hit != null && !!s.hit === hit ? null : hit })))
  return h('article', { class: 'finding' },
    h('small', {}, `${s.opened ? '已揭晓' : '封存中'} · ${day(s.ts)}${s.private ? ' · 只留本机' : ''}`), h('p', { class: 'guess' }, s.choice),
    ...s.opened ? [
      h('p', {}, h('span', { class: 'was' }, '它猜：'), s.pick), s.why && h('p', { class: 'hint' }, s.why), h('p', {}, h('span', { class: 'was' }, '你选了：'), s.actual),
      h('p', { class: s.intact ? 'hint' : 'warn' }, s.intact ? '指纹一致，封存后没有改过。' : '指纹对不上，这个预测被改动过，不要当真。'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', 'aria-pressed': String(s.hit === 1), onclick: judge(true) }, '猜中了'),
        h('button', { type: 'button', class: 'ghost', 'aria-pressed': String(s.hit === 0), onclick: judge(false) }, '没猜中'), drop),
    ] : [
      h('p', { class: 'hint', title: s.hash }, `指纹 ${s.hash.slice(0, 16)}…，揭晓时用它核对有没有改过。`), real,
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: act(async () => {
        if (!real.value.trim()) return toast('先写下你实际的选择', true)
        await post(`${base}/seals/${s.id}/open`, { text: real.value.trim() }); paint(await get<Evolve>(base))
      }) }, '记下并揭晓'), drop)])
}
