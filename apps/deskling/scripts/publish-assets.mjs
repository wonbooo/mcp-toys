/**
 * 打包宠物素材并生成 GitHub Releases 用的 manifest。
 *
 * 用法：
 *   bun scripts/publish-assets.mjs <版本号> [宠物包 id]
 *
 * 产物（dist-assets/，已 gitignore）：
 *   lulu-<版本>.zip
 *   manifest.json
 *
 * 发布步骤：
 *   1. 在 https://github.com/wonbooo/mcp-toys/releases/new 新建 release，
 *      tag 用 `pets-v<版本号>`；
 *   2. 上传 dist-assets 里的 zip 和 manifest.json；
 *   3. 应用首次启动读取 `releases/download/pets-v<版本号>/manifest.json`。
 *
 * 清单里的 url 写相对文件名，应用会按清单所在目录解析，素材和清单放在
 * 哪个仓库、哪个 Release 下都能对上。
 *
 * 发布新版本时如果 tag 变了，需要同步修改
 * src-tauri/src/bootstrap.rs 里的 MANIFEST_URL。
 * 可用 DESKLING_ASSETS_REPO 指定仓库（默认 wonbooo/mcp-toys）。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const APP_ROOT = resolve(import.meta.dir, '..');
const version = process.argv[2];
const pack = process.argv[3] || 'lulu';

if (!version) {
  console.error('用法：bun scripts/publish-assets.mjs <版本号> [宠物包 id]');
  process.exit(1);
}

const repo = process.env.DESKLING_ASSETS_REPO || 'wonbooo/mcp-toys';
const tag = `pets-v${version}`;
const asset = `${pack}-${version}.zip`;
const source = join(APP_ROOT, 'public', 'pets', pack);
const outDir = join(APP_ROOT, 'dist-assets');
const zipPath = join(outDir, asset);

if (!existsSync(join(source, 'pet.jsonc'))) {
  console.error(`找不到素材目录：${source}`);
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// 用 PowerShell 的 Compress-Archive 生成 zip：它会给中文文件名写入 UTF-8 标志位，
// 应用里的 zip 解析器才能还原 anim/<中文名>.webm。bsdtar 在这台机器上不写这个标志。
const powershell = join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
);
if (!existsSync(powershell)) {
  console.error(`找不到 ${powershell}`);
  process.exit(1);
}
const quote = (value) => `'${value.replace(/'/g, "''")}'`;
execFileSync(
  powershell,
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `Compress-Archive -Path ${quote(join(source, '*'))} -DestinationPath ${quote(zipPath)} -Force`,
  ],
  { stdio: 'inherit' },
);

const size = statSync(zipPath).size;
const sha256 = await new Promise((resolveHash, reject) => {
  const hash = createHash('sha256');
  createReadStream(zipPath)
    .on('data', (chunk) => hash.update(chunk))
    .on('end', () => resolveHash(hash.digest('hex')))
    .on('error', reject);
});

const manifest = {
  schema: 1,
  packs: [
    {
      id: pack,
      name: pack === 'lulu' ? 'Lulu' : pack,
      version,
      url: asset,
      sha256,
      size,
    },
  ],
};
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`\n素材包：${zipPath}`);
console.log(`大小：${(size / 1024 / 1024).toFixed(1)} MB`);
console.log(`sha256：${sha256}`);
console.log(`\n下一步：在 https://github.com/${repo}/releases/new 新建 release`);
console.log(`  tag: ${tag}`);
console.log(`  上传：${asset} 和 manifest.json（都在 ${outDir}）`);
