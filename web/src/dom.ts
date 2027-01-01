type Child = Node | string | number | null | undefined | false
type Props = Record<string, unknown>

/** Build an element. Text always becomes a text node, so imported memories can never inject markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'style') el.style.cssText = String(v)
    else if (k === 'value') (el as unknown as HTMLInputElement).value = String(v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c))
  return el
}

/** Put a popover above everything that is in the browser's top layer by now. */
export function raise(el: HTMLElement) { if (!el.showPopover) return; if (el.matches(':popover-open')) el.hidePopover(); el.showPopover() }

/** Out of the page, but only after its way out has been shown. */
const gone = (el: HTMLElement) => Promise.allSettled(el.getAnimations().map(a => a.finished)).then(() => el.remove())

/** An open dialog lies above every z-index and silences the page behind it. The messages live in the topmost one, or an error in it would be neither seen nor read out. */
function follow() {
  const box = document.getElementById('toasts')!, home = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body
  if (box.parentNode !== home) { if (home.moveBefore) home.moveBefore(box, null); else home.append(box) }   // moved alive where possible: a message on show does not start over
  raise(box)
}

export function toast(text: string, bad = false) {
  const t = h('div', { class: bad ? 'toast bad' : 'toast' }, text)
  document.getElementById('toasts')!.append(t)
  setTimeout(() => { t.style.marginBottom = `${-t.offsetHeight - 8}px`; t.hidden = true; void gone(t) }, bad ? 7000 : 3200)   // those below move up meanwhile
}

/** Run an async action from a button: disabled while running, errors become toasts. */
export function act(fn: (b: HTMLButtonElement) => Promise<unknown>) {
  return async (e: Event) => {
    const b = e.currentTarget as HTMLButtonElement
    if (b.disabled) return
    b.disabled = true
    try { await fn(b) } catch (x) { toast((x as Error).message, true) } finally { b.disabled = false }
  }
}

/** Does this point lie beside the box of this element? */
export const outside = (el: Element, x: number, y: number) => { const b = el.getBoundingClientRect(); return x < b.left || x > b.right || y < b.top || y > b.bottom }

export function modal(title: string, ...body: Child[]): HTMLDialogElement {
  const d = h('dialog', { 'aria-label': title },
    h('header', {}, h('h2', {}, title), h('button', { class: 'ghost', type: 'button', onclick: () => d.close() }, '关闭')), body) as HTMLDialogElement
  d.addEventListener('close', () => { follow(); d.inert = true; void gone(d); dispatchEvent(new CustomEvent('jarvis:modal', { detail: !!document.querySelector('dialog[open]') })) })
  // A click beside it closes it. Its own padding is not beside it, and neither is selecting text and letting go past the edge.
  let out = false
  const beside = (e: MouseEvent) => e.target === d && outside(d, e.clientX, e.clientY)
  d.addEventListener('pointerdown', e => { out = beside(e) })
  d.addEventListener('click', e => { if (out && beside(e)) d.close() })
  document.body.append(d)
  d.showModal(); follow()
  dispatchEvent(new CustomEvent('jarvis:modal', { detail: true }))
  return d
}

export const num = (n: number) => n.toLocaleString('zh-CN')
export const day = (t: number | null) => t ? new Date(t * 1000).toLocaleDateString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' }) : '时间未知'
export const clock = (t: number | null) => t ? new Date(t * 1000).toLocaleString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '时间未知'
export const size = (b: number) => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.ceil(b / 1e3) + ' KB'
