// Wrangler 標準の Data モジュール。中身は WebP のバイト列。
declare module '*.webp.bin' {
  const image: ArrayBuffer
  export default image
}
