import { defineConfig } from 'vite';

// Tauri 的 devUrl 指向 1420；strictPort 保证端口被占用时直接失败，
// 而不是悄悄换一个端口让 Tauri 打开空白页。
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
});
