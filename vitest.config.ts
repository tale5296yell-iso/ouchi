import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

/*
 * 単体テストは2つに分ける:
 * - web: 画面（jsdom）。src/**\/*.test.{ts,tsx}
 * - server: Worker の API（node）。server/**\/*.test.ts
 */
export default mergeConfig(
  viteConfig({ mode: 'test', command: 'serve' }),
  defineConfig({
    test: {
      globals: true,
      css: false,
      projects: [
        {
          extends: true,
          test: {
            name: 'web',
            environment: 'jsdom',
            setupFiles: ['./src/test/setup.ts'],
            include: ['src/**/*.test.{ts,tsx}'],
          },
        },
        {
          extends: true,
          // Wrangler が .bin を読み込むときと同じ ArrayBuffer をサーバーのテストで使う。
          plugins: [
            {
              name: 'worker-webp',
              load(id) {
                if (id.endsWith('.webp.bin')) {
                  return `import { readFileSync } from 'node:fs'; export default Uint8Array.from(readFileSync(${JSON.stringify(id)})).buffer`
                }
              },
            },
          ],
          test: {
            name: 'server',
            environment: 'node',
            include: ['server/**/*.test.ts'],
          },
        },
      ],
    },
  }),
)
