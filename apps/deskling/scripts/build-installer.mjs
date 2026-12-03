/**
 * 构建当前平台的安装包：
 *   1. 安装语音 sidecar 依赖（voice/bun.lock）
 *   2. 准备便携素材管线（不包含 Node/Bun/ffmpeg，也不再内置宠物素材）
 *   3. Windows 用 tauri build --no-bundle + NSIS；macOS/Linux 用 Tauri bundler
 *      （.app/.dmg、.deb/.AppImage）
 *   4. Node/Bun/ffmpeg 和宠物素材由应用首次启动下载
 *
 * Windows 可以用 MAKENSIS 环境变量指定 makensis.exe。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const APP_ROOT = resolve(import.meta.dir, '..');
const ASSETS = join(APP_ROOT, 'installer-assets');
const OUT = join(APP_ROOT, 'dist-installer');
const SCRIPT = join(APP_ROOT, 'src-tauri', 'windows', 'deskling-installer.nsi');
const WEBVIEW_URL = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';

function run(command, args, label, cwd = APP_ROOT) {
  console.log(`\n== ${label} ==`);
  execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell: false,
    // 安装包不内置宠物素材和运行时；vite/prepare-runtime 都读这个开关。
    env: { ...process.env, DESKLING_SLIM: '1' },
  });
}

function findMakensis() {
  if (process.env.MAKENSIS && existsSync(process.env.MAKENSIS)) return process.env.MAKENSIS;
  const roots = [
    process.env.LOCALAPPDATA ?? '',
    process.env.PROGRAMFILES ?? '',
    process.env['PROGRAMFILES(X86)'] ?? '',
  ];
  const direct = [
    join(roots[0], 'tauri', 'NSIS', 'makensis.exe'),
    join(roots[0], 'tauri', 'NSIS', 'Bin', 'makensis.exe'),
    join(roots[1], 'NSIS', 'makensis.exe'),
    join(roots[2], 'NSIS', 'makensis.exe'),
  ];
  for (const path of direct) {
    if (path && existsSync(path)) return path;
  }
  const cache = join(roots[0], 'electron-builder', 'Cache');
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache)) {
      if (!dir.startsWith('nsis-')) continue;
      const nsisRoot = join(cache, dir);
      if (!statSync(nsisRoot).isDirectory()) continue;
      for (const sub of readdirSync(nsisRoot)) {
        const candidate = join(nsisRoot, sub, 'makensis.exe');
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return 'makensis';
}

async function ensureWebView2() {
  mkdirSync(ASSETS, { recursive: true });
  const target = join(ASSETS, 'MicrosoftEdgeWebview2Setup.exe');
  if (existsSync(target) && statSync(target).size > 1_000_000) return;
  console.log('\n== 下载 WebView2 bootstrapper ==');
  const response = await fetch(WEBVIEW_URL);
  if (!response.ok) throw new Error(`WebView2 下载失败：HTTP ${response.status}`);
  writeFileSync(target, Buffer.from(await response.arrayBuffer()));
  console.log('WebView2 bootstrapper ->', target);
}

// 语音 sidecar 是独立的小包，不在根 workspace 里；干净 checkout（CI / 新机器）
// 没有 voice/node_modules，Tauri 打包资源时会直接报 GlobPathNotFound。
run(process.execPath, ['install', '--frozen-lockfile'], '安装语音依赖', join(APP_ROOT, 'voice'));
run(process.execPath, ['run', 'prepare:runtime'], '准备素材管线');
if (process.platform === 'win32') {
  await ensureWebView2();
  run(process.execPath, ['x', 'tauri', 'build', '--no-bundle'], '编译 release 版本');
} else {
  // macOS / Linux 用 Tauri 自带 bundler；Linux 只出 deb/AppImage，不强制 rpmbuild。
  const bundles = process.platform === 'darwin' ? 'app,dmg' : 'deb,appimage';
  run(process.execPath, ['x', 'tauri', 'build', '--bundles', bundles], '编译并打包 release 版本');
}

const slimPets = join(APP_ROOT, 'dist', 'pets');
if (existsSync(slimPets)) {
  throw new Error('构建产物 dist/pets 仍然存在：DESKLING_SLIM 没有生效');
}
const slimRuntime = ['node', 'bun', 'ffmpeg'].filter((dir) =>
  existsSync(join(APP_ROOT, 'runtime', dir)),
);
if (slimRuntime.length > 0) {
  throw new Error(`runtime 里仍然有 ${slimRuntime.join(', ')}：安装包不应内置运行时`);
}

if (process.platform === 'win32') {
  mkdirSync(OUT, { recursive: true });
  const makensis = findMakensis();
  console.log(`\n== NSIS 安装包（${makensis}）==`);
  run(makensis, [SCRIPT], '打包安装包');
  console.log('\n安装包：', join(OUT, 'Deskling_0.1.0_x64-setup.exe'));
} else {
  const bundleDir = join(APP_ROOT, 'src-tauri', 'target', 'release', 'bundle');
  console.log('\n平台安装包目录：', bundleDir);
  if (process.platform === 'darwin') {
    console.log('  macOS: bundle/macos/Deskling.app, bundle/dmg/*.dmg');
  } else {
    console.log('  Linux: bundle/deb/*.deb, bundle/appimage/*.AppImage');
  }
}
