/** 宠物包和单个动作共用同一入口。只有整批验证完成才发布本次生成的文件。 */
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { alphaStats, requireQuality } from './check';
import { chromaOne } from './chroma';
import { CANVAS_H, CANVAS_W, CRF, PACK_PATTERN, PLAY_H, PLAY_W, WORK_ROOT } from './config';
import { fitVideo } from './normalize';

export const IMPORT_MODES = ['auto', 'hd', 'compact'] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];
export interface ImportOptions {
  pack: string;
  input: string;
  output: string;
  force?: boolean;
  mode?: ImportMode;
  strict?: boolean;
}

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);
export function listImportVideos(input: string): string[] {
  if (!existsSync(input)) throw new Error(`文件夹不存在 ${input}`);
  return readdirSync(input, { withFileTypes: true })
    .filter((entry) => entry.isFile() && VIDEO_EXTENSIONS.has(extname(entry.name).toLowerCase()))
    .map((entry) => join(input, entry.name))
    .sort();
}

function absolute(path: string): string {
  const full = resolve(path);
  if (existsSync(full)) return realpathSync(full);
  if (full === dirname(full)) throw new Error('无效的路径');
  return join(absolute(dirname(full)), basename(full));
}
export function checkImportPaths(input: string, output: string) {
  const paths = [absolute(input), absolute(output)];
  const contains = (parent: string, child: string) => {
    const rel = relative(parent, child);
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`);
  };
  if (
    contains(paths[0], paths[1]) ||
    contains(paths[1], paths[0]) ||
    contains(paths[1], absolute(WORK_ROOT)) ||
    contains(paths[0], absolute(WORK_ROOT))
  )
    throw new Error('输入、输出目录不能相互包含或覆盖工作区');
  if (
    existsSync(output) &&
    (!lstatSync(output).isDirectory() || lstatSync(output).isSymbolicLink())
  )
    throw new Error('输出必须是普通目录');
}

/** 只接收同卷暂存目录中的成品。切换失败时恢复已有文件，回滚中断时保留备份。 */
export function publishImport(source: string, output: string, expected: number, force = false) {
  const files = readdirSync(source, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.toLowerCase().endsWith('.webm'))
    .map((f) => f.name)
    .sort();
  if (files.length !== expected || !files.length) throw new Error('导入产物不完整，已保留原有素材');
  mkdirSync(output, { recursive: true });
  const stage = mkdtempSync(join(output, '.import-backup-'));
  let cleanup = true;
  const installed: string[] = [];
  const previous: string[] = [];
  try {
    for (const file of files) {
      const src = join(source, file);
      if (!statSync(src).size) throw new Error(`存在空文件 ${file}`);
    }
    for (const file of files) {
      const target = join(output, file);
      const previousTarget = lstatSync(target, { throwIfNoEntry: false });
      if (previousTarget) {
        if (!force) throw new Error(`目标已存在 ${file}`);
        if (!previousTarget.isFile()) throw new Error(`输出文件被占用 ${file}`);
        renameSync(target, join(stage, `${file}.bak`));
        previous.push(file);
      }
      renameSync(join(source, file), target);
      installed.push(file);
    }
    return files;
  } catch (e) {
    cleanup = false;
    for (const file of installed.reverse()) renameSync(join(output, file), join(source, file));
    for (const file of previous.reverse())
      renameSync(join(stage, `${file}.bak`), join(output, file));
    cleanup = true;
    throw e;
  } finally {
    if (cleanup) rmSync(stage, { recursive: true, force: true });
  }
}

async function prepare(
  video: string,
  dst: string,
  stage: string,
  mode: ImportMode,
  strict: boolean,
) {
  const ext = extname(video).toLowerCase();
  if (mode === 'auto' && ext === '.webm') {
    // 校验复制出的真实文件。这里没有任何编码、缩放或重封装。
    copyFileSync(video, dst);
    const verified = await alphaStats(dst);
    requireQuality(verified, strict);
    return `原画直通 ${verified.frames} 帧`;
  }
  const compact = mode === 'compact';
  const width = compact ? PLAY_W : CANVAS_W,
    height = compact ? PLAY_H : CANVAS_H;
  const source = ext === '.mp4' ? join(stage, 'keyed.webm') : video;
  if (ext === '.mp4') await chromaOne(video, source, true);
  const stats = await alphaStats(source);
  if (
    mode === 'auto' &&
    ext === '.mp4' &&
    stats.safe &&
    stats.info.width === width &&
    stats.info.height === height
  ) {
    requireQuality(stats, strict);
    renameSync(source, dst);
    return `单次抠像编码 ${stats.frames} 帧`;
  }
  const result = await fitVideo(
    source,
    dst,
    stats,
    width,
    height,
    compact ? CRF.play : CRF.normalize,
  );
  requireQuality(result, strict);
  return `${width}×${height} ${result.frames} 帧`;
}

export async function runImport(options: ImportOptions): Promise<string[]> {
  if (!PACK_PATTERN.test(options.pack)) throw new Error('无效的宠物包 ID');
  checkImportPaths(options.input, options.output);
  const mode = options.mode ?? 'auto';
  if (!IMPORT_MODES.includes(mode)) throw new Error('导入模式无效');
  const videos = listImportVideos(options.input);
  if (!videos.length) throw new Error('文件夹里没有 mp4 / mov / webm 视频');
  const names = videos.map((video) => `${basename(video, extname(video))}.webm`);
  if (new Set(names.map((name) => name.toLowerCase())).size !== names.length)
    throw new Error('文件名重复（去掉扩展名后相同）');
  mkdirSync(options.output, { recursive: true });
  if (!options.force) {
    for (const name of names)
      if (existsSync(join(options.output, name))) throw new Error(`目标已存在 ${name}`);
  }
  // 在目标卷内原子改名，不清空共享工作区，也不会将命名相同的旧资源计入本次结果。
  const stage = mkdtempSync(join(options.output, '.import-'));
  try {
    const ready = join(stage, 'ready');
    mkdirSync(ready);
    for (const [i, video] of videos.entries()) {
      const file = basename(video);
      try {
        const action = await prepare(video, join(ready, names[i]), stage, mode, !!options.strict);
        console.log(`[${i + 1}/${videos.length}] ${file} → ${action}`);
      } catch (error) {
        throw new Error(`${file} 导入失败 ${(error as Error).message}`);
      }
    }
    publishImport(ready, options.output, names.length, options.force);
    console.log(`import: 完成 ${names.length} 个播放资源`);
    return names;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

export function importSummary(output: string): { files: number; bytes: number } {
  if (!existsSync(output)) return { files: 0, bytes: 0 };
  const names = readdirSync(output, { withFileTypes: true }).filter(
    (f) => f.isFile() && f.name.toLowerCase().endsWith('.webm'),
  );
  return {
    files: names.length,
    bytes: names.reduce((n, f) => n + statSync(join(output, f.name)).size, 0),
  };
}
