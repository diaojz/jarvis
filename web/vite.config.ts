import { defineConfig } from 'vite'

// The public showcase has no server of ours to send headers, so the page itself says that it talks to nobody else.
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'"
const showcase = {
  name: 'showcase',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' as const },
    { tag: 'meta', attrs: { name: 'description', content: '把聊天、日记和照片长成一棵可以对话的记忆树。体验版，人物与内容均为虚构。' }, injectTo: 'head' as const },
  ],
}

export default defineConfig(({ mode }) => ({
  plugins: mode === 'demo' ? [showcase] : [],
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:8787' } },
  worker: { format: 'es' },
  build: {
    target: 'es2022', chunkSizeWarningLimit: 900,
    // three rarely changes: on its own it stays in the browser's cache from one release to the next
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three/ }] } } },
  },
}))
