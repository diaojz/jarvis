/** What the figure and the self of 2030 are called. Names of one's own go into `web/.env.local` as `VITE_FIGURE=…` and `VITE_FUTURE=…`: they stay on this computer, and never get into the public showcase.
 *  The condition is written out each time, so that the bundler drops the name itself and not only its use. */
const figure = import.meta.env.PROD && import.meta.env.MODE === 'demo' ? '' : import.meta.env.VITE_FIGURE as string | undefined
const future = import.meta.env.PROD && import.meta.env.MODE === 'demo' ? '' : import.meta.env.VITE_FUTURE as string | undefined
export const FIGURE = figure?.trim() || '守汐'
export const FUTURE = future?.trim() || '2030'
