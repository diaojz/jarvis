/** What the figure is called. A name of one's own goes into `web/.env.local` as `VITE_FIGURE=…`: it stays on this computer, and never gets into the public showcase. */
const own = import.meta.env.PROD && import.meta.env.MODE === 'demo' ? '' : import.meta.env.VITE_FIGURE as string | undefined
export const FIGURE = own?.trim() || '守汐'
