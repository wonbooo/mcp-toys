/**
 * 从任意文件夹导入一整只宠物：复制视频到管线工作区，跑抠像/归一化/转码，
 * 最后把 640×360 播放变体复制到目标目录。
 * @module import
 */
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
import { runChroma } from './chroma';
import { CRF, PACK_PATTERN, stepDirs, WORK_ROOT } from './config';
import { runEncode } from './encode';
import { runNormalize } from './normalize';
import { runPr } from './pr';

export interface ImportOptions {
  /** 宠物包 id，用于隔离 pipeline/work 下的中间目录。 */
  pack: string;
  /** 用户选择的视频文件夹。 */
  input: string;
  /** 输出播放资源目录（通常是应用数据目录的 anim/）。 */
  output: string;
  /** 忽略已有中间产物。 */
  force?: boolean;
}

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);

/** 扫描文件夹顶层的视频文件。 */
export function listImportVideos(input: string): string[] {
  if (!existsSync(input)) throw new Error(`文件夹不存在：${input}`);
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

/** 已有文件先备份，整批复制验证成功后再逐项切换，失败时撤回本次改动。 */
export function publishImport(source: string, output: string, expected: number) {
  const files = readdirSync(source, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.toLowerCase().endsWith('.webm'))
    .map((f) => f.name)
    .sort();
  if (files.length !== expected || !files.length) throw new Error('导入产物不完整，已保留原有素材');
  mkdirSync(output, { recursive: true });
  const stage = mkdtempSync(join(output, '.import-'));
  let cleanup = true;
  const installed: string[] = [];
  const previous: string[] = [];
  try {
    for (const file of files) {
      const src = join(source, file);
      if (!statSync(src).size) throw new Error(`存在空文件 ${file}`);
      copyFileSync(src, join(stage, file));
    }
    for (const file of files) {
      const target = join(output, file);
      if (existsSync(target)) {
        if (!lstatSync(target).isFile()) throw new Error(`输出文件被占用 ${file}`);
        renameSync(target, join(stage, `${file}.bak`));
        previous.push(file);
      }
      renameSync(join(stage, file), target);
      installed.push(file);
    }
    return files;
  } catch (e) {
    cleanup = false;
    for (const file of installed.reverse()) renameSync(join(output, file), join(stage, file));
    for (const file of previous.reverse())
      renameSync(join(stage, `${file}.bak`), join(output, file));
    cleanup = true;
    throw e;
  } finally {
    if (cleanup) rmSync(stage, { recursive: true, force: true });
  }
}

/**
 * 导入一个文件夹：mp4 走自动抠像，mov 走手工抠像，webm 直接进入归一化。
 * 中间产物使用独立目录，最终播放变体复制到 output。
 */
export async function runImport(options: ImportOptions): Promise<string[]> {
  if (!PACK_PATTERN.test(options.pack)) throw new Error('无效的宠物包 ID');
  checkImportPaths(options.input, options.output);
  const videos = listImportVideos(options.input);
  if (videos.length === 0) {
    throw new Error('文件夹里没有找到 mp4 / mov / webm 视频');
  }
  const stems = new Set<string>();
  for (const video of videos) {
    const stem = basename(video, extname(video));
    if (stems.has(stem.toLowerCase())) throw new Error(`文件名重复（去掉扩展名后相同）：${stem}`);
    stems.add(stem.toLowerCase());
  }

  mkdirSync(WORK_ROOT, { recursive: true });
  const work = mkdtempSync(join(WORK_ROOT, 'job-'));
  try {
    const pack = basename(work);
    const dirs = stepDirs(pack);
    mkdirSync(dirs.source, { recursive: true });
    mkdirSync(dirs.pr, { recursive: true });
    mkdirSync(dirs.step02, { recursive: true });

    let mp4 = 0;
    let mov = 0;
    let webm = 0;
    for (const video of videos) {
      const ext = extname(video).toLowerCase();
      const stem = basename(video, extname(video));
      const file = `${stem}${ext}`;
      if (ext === '.mp4') {
        copyFileSync(video, join(dirs.source, file));
        mp4 += 1;
      } else if (ext === '.mov') {
        copyFileSync(video, join(dirs.pr, file));
        mov += 1;
      } else {
        copyFileSync(video, join(dirs.step02, file));
        webm += 1;
      }
    }
    console.log(`import: ${videos.length} 个视频（mp4 ${mp4} / mov ${mov} / webm ${webm}）`);

    if (mp4 > 0) {
      console.log('import: 绿幕抠像…');
      await runChroma(pack, options.force ?? true);
    }
    if (mov > 0) {
      console.log('import: 导入透明 mov…');
      await runPr(pack, options.force ?? true);
    }
    console.log('import: 归一化画布…');
    await runNormalize(pack, options.force ?? true);
    console.log('import: 转码 640×360…');
    await runEncode(pack, { force: options.force ?? true, install: false });

    const outputs = publishImport(dirs.step04, options.output, videos.length);
    console.log(`import: 完成，${outputs.length} 个播放资源，质量 CRF ${CRF.play}`);
    return outputs;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** 供 CLI 用的进度摘要（只读文件大小）。 */
export function importSummary(output: string): { files: number; bytes: number } {
  if (!existsSync(output)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(output, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.webm')) continue;
    files += 1;
    bytes += statSync(join(output, entry.name)).size;
  }
  return { files, bytes };
}
