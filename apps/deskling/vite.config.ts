import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * 安装包构建（DESKLING_SLIM=1）时把宠物素材从 dist 里去掉：
 * 素材改由首次启动从 GitHub Releases 下载，安装包只保留应用本身。
 * 仓库不再提交素材；这个兜底保证本地临时放回 public/pets 时也不会打进安装包。
 */
function slimPublic(): Plugin {
  let outDir = resolve(process.cwd(), 'dist');
  return {
    name: 'deskling-slim-public',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (process.env.DESKLING_SLIM !== '1') return;
      rmSync(join(outDir, 'pets'), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  clearScreen: false,
  plugins: [react(), tailwindcss(), slimPublic()],
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
});
