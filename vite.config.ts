import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/*
 * 画面のビルド。入力は src/ と public/ だけ（docs/ は読まない）。
 * 家と車の絵などの素材は、ログインの後に API から配る（静的なファイルに入れない）。
 * ビルドの後に scripts/check-assets.mjs が、dist/ に docs/design/ のファイルが混ざっていないかを確かめる。
 */
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 新しい版は「更新する」を押したときに切り替える（src/pwa/UpdateBanner.tsx）
      registerType: 'prompt',
      injectRegister: false,
      disable: mode === 'test',
      devOptions: { enabled: false },
      // 「朝の家」は公開用の完成アイコンのみ。旧版のキャッシュと区別するため別のパスに置く。
      includeAssets: ['favicon.svg', 'icons/morning/apple-touch-icon-180x180.png'],
      // manifest は CSS 変数を使えないので、色を HEX で書く（src/index.css と同じ値）
      manifest: {
        id: '/',
        name: 'おうち',
        short_name: 'おうち',
        description: '家族の予定・車・Todo をまとめて扱う',
        lang: 'ja',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#fcfaf5',
        background_color: '#fcfaf5',
        icons: [
          { src: 'icons/morning/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/morning/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/morning/maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        /*
         * 端末に保存するのはアプリの枠（HTML・JS・CSS・アイコン）だけ。
         * /api の答え（家族の予定・Todo・家と車の絵など）は保存しない（decisions.md の 7-A）。
         */
        clientsClaim: true,
        // 通知の受け取りと、通知を押したときの動き（public/push-handler.js）
        importScripts: ['push-handler.js'],
        globPatterns: ['**/*.{js,css,html,svg,png}', 'assets/avatar-*.webp'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // 見出しの書体は先に保存せず、使ったときに保存する（文字の範囲ごとにファイルが多い）
            urlPattern: ({ request }) => request.destination === 'font',
            handler: 'CacheFirst',
            options: {
              cacheName: 'ouchi-fonts',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  publicDir: 'public',
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // pnpm dev のとき、/api を wrangler dev（pnpm dev:api）へ中継する
  server: {
    proxy: { '/api': 'http://127.0.0.1:8787' },
    // 開発中も自宅の絵を直に配らない。deny は Vite の既定値を置き換えるのでその分も含める。
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        '**/docs/design/**',
        '**/server/assets/scenes/**',
      ],
    },
  },
}))
