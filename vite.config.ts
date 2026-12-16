import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/*
 * 画面のビルド。入力は src/ と public/ だけ（docs/ は読まない）。
 * 家と車の絵などの素材は、ログインの後に API から配る（静的なファイルに入れない）。
 * ビルドの後に scripts/check-assets.mjs が、dist/ に docs/design/ のファイルが混ざっていないかを確かめる。
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: 'public',
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // pnpm dev のとき、/api を wrangler dev（pnpm dev:api）へ中継する
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
})
