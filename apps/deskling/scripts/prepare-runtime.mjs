/**
 * 准备安装包使用的便携运行时：
 *   runtime/node/node.exe
 *   runtime/bun/bun.exe
 *   runtime/ffmpeg/ffmpeg.exe + ffprobe.exe
 *   runtime/pipeline/*.ts
 *   runtime/hevc-alpha（macOS 的 HEVC-with-Alpha 编码器）
 *
 * 运行时目录不入库；构建安装包前跑 `bun run prepare:runtime`。
 * 可用 NODE_BINARY / BUN / FFMPEG_BIN / FFPROBE_BIN 覆盖来源。
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const APP_ROOT = resolve(import.meta.dir, '..');
const RUNTIME = join(APP_ROOT, 'runtime');
// 安装包只需要体积很小的素材管线源码；Node/Bun/ffmpeg 由应用首次启动下载。
const SLIM = process.env.DESKLING_SLIM === '1' || process.argv.includes('--slim');
const WINDOWS = process.platform === 'win32';
const EXE = WINDOWS ? '.exe' : '';

function firstExisting(candidates) {
  for (const path of candidates) {
    if (path && existsSync(path) && statSync(path).isFile()) return path;
  }
  return null;
}

function findOnPath(name) {
  const path = (process.env.PATH ?? '').split(WINDOWS ? ';' : ':');
  for (const dir of path) {
    const file = join(dir, name);
    if (existsSync(file)) return file;
  }
  return null;
}

function copy(source, target, label) {
  if (!source) throw new Error(`找不到 ${label}；请用环境变量指定路径`);
  mkdirSync(join(target, '..'), { recursive: true });
  copyFileSync(source, target);
  console.log(`${label}: ${source} -> ${target}`);
}

rmSync(RUNTIME, { recursive: true, force: true });
mkdirSync(join(RUNTIME, 'pipeline'), { recursive: true });

if (!SLIM) {
  mkdirSync(join(RUNTIME, 'node'), { recursive: true });
  mkdirSync(join(RUNTIME, 'bun'), { recursive: true });
  mkdirSync(join(RUNTIME, 'ffmpeg'), { recursive: true });

  const node =
    process.env.NODE_BINARY ||
    firstExisting([
      'C:\\Program Files\\nodejs\\node.exe',
      'C:\\Program Files (x86)\\nodejs\\node.exe',
      '/opt/homebrew/bin/node',
      '/usr/local/bin/node',
    ]) ||
    findOnPath(`node${EXE}`);
  copy(node, join(RUNTIME, 'node', `node${EXE}`), 'node');

  const bun =
    process.env.BUN ||
    firstExisting([
      join(process.env.APPDATA ?? '', 'npm/node_modules/bun/bin/bun.exe'),
      join(process.env.HOME ?? '', '.bun/bin/bun'),
    ]) ||
    findOnPath(`bun${EXE}`);
  copy(bun, join(RUNTIME, 'bun', `bun${EXE}`), 'bun');

  const ffmpeg =
    process.env.FFMPEG_BIN ||
    firstExisting([
      join(APP_ROOT, '.tools/ffmpeg-npm/bin/ffmpeg.exe'),
      '/opt/homebrew/bin/ffmpeg',
      '/usr/local/bin/ffmpeg',
    ]) ||
    findOnPath(`ffmpeg${EXE}`);
  const ffprobe =
    process.env.FFPROBE_BIN ||
    firstExisting([
      join(APP_ROOT, '.tools/ffmpeg-npm/bin/ffprobe.exe'),
      '/opt/homebrew/bin/ffprobe',
      '/usr/local/bin/ffprobe',
    ]) ||
    findOnPath(`ffprobe${EXE}`);
  copy(ffmpeg, join(RUNTIME, 'ffmpeg', `ffmpeg${EXE}`), 'ffmpeg');
  copy(ffprobe, join(RUNTIME, 'ffmpeg', `ffprobe${EXE}`), 'ffprobe');

  for (const [source, target] of [
    ['C:\\Program Files\\nodejs\\LICENSE', 'node/LICENSE.txt'],
    [join(process.env.APPDATA ?? '', 'npm/node_modules/bun/LICENSE.md'), 'bun/LICENSE.md'],
    [join(APP_ROOT, '.tools/ffmpeg-npm/LICENSE'), 'ffmpeg/LICENSE.txt'],
  ]) {
    if (existsSync(source)) copyFileSync(source, join(RUNTIME, target));
  }
} else {
  console.log('slim build: 跳过 Node / Bun / ffmpeg（由首次启动下载）');
}

for (const file of [
  'cli.ts',
  'config.ts',
  'ffmpeg.ts',
  'frames.ts',
  'matte.ts',
  'chroma.ts',
  'normalize.ts',
  'encode.ts',
  'check.ts',
  'pr.ts',
  'import.ts',
]) {
  cpSync(join(APP_ROOT, 'pipeline', file), join(RUNTIME, 'pipeline', file));
}
console.log('pipeline: copied TypeScript sources');

// macOS 的 WKWebView 不支持 VP9-alpha WebM，首启时会把下载的 WebM 转成
// HEVC-with-Alpha .mov；编码器用 AVFoundation，必须在 macOS 上编译。
const hevcHelper = join(RUNTIME, 'hevc-alpha');
if (process.platform === 'darwin') {
  // 跟 Tauri 的 minimumSystemVersion 对齐：Intel 10.15，Apple Silicon 11.0。
  const swiftTarget = `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx${
    process.arch === 'arm64' ? '11.0' : '10.15'
  }`;
  try {
    execFileSync(
      'xcrun',
      [
        'swiftc',
        '-O',
        '-suppress-warnings',
        '-target',
        swiftTarget,
        '-framework',
        'AVFoundation',
        '-framework',
        'CoreVideo',
        '-framework',
        'VideoToolbox',
        join(APP_ROOT, 'macos', 'hevc_alpha_encoder.swift'),
        '-o',
        hevcHelper,
      ],
      { stdio: 'inherit' },
    );
    // Apple Silicon 只允许带有效签名的可执行文件；本地编译默认是 ad-hoc。
    execFileSync('codesign', ['--force', '--sign', '-', hevcHelper], { stdio: 'inherit' });
    console.log('hevc-alpha: compiled');
  } catch (error) {
    throw new Error(
      `编译 macOS HEVC 编码器失败；需要安装 Xcode Command Line Tools（xcode-select --install）。\n${error}`,
    );
  }
} else {
  // 资源映射要求文件存在；其他平台不会执行它，放一个空文件即可。
  writeFileSync(hevcHelper, '');
  console.log('hevc-alpha: skipped (macOS only)');
}

console.log('\nruntime ready:', RUNTIME);
