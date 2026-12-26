/** What the interface says about automatic backups. No DOM in here, so that it can be tested. */
export interface Kept { id: string; name: string; at: number | null; error: string; /** null: the folder cannot be reached. */ copies: number | null; running: boolean }
export interface Backup { on: boolean; dir?: string; /** On the same disk as the data, which a broken disk takes along. */ beside?: boolean; people: Kept[]; error: string }

export function ago(at: number, now: number): string {
  const m = Math.max(0, Math.floor((now - at) / 60))
  return m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : `${Math.floor(m / 1440)} 天前`
}

/** A failure comes before everything else, and never hides how old the last good copy is. */
export function told(k: Kept, now: number): string {
  const last = k.at ? `上次成功：${ago(k.at, now)}${k.copies === null ? '' : `，留有 ${k.copies} 份`}` : '还没有成功过'
  return k.running ? '正在备份' : k.error ? `没有成功：${k.error}。${last}` : last
}
