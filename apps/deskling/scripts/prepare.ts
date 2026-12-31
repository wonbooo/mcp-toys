import { join } from 'node:path';

const root = join(import.meta.dir, '..');
if (Bun.version !== '1.4.2') throw new Error('Deskling 需要 Bun 1.4.2');
for (const [cwd, args] of [
  [join(root, 'voice'), ['install', '--frozen-lockfile', '--ignore-scripts']],
  [root, ['run', 'prepare:runtime', '--slim']],
] as const) {
  const code = await Bun.spawn([process.execPath, ...args], {
    cwd,
    stdout: 'inherit',
    stderr: 'inherit',
  }).exited;
  if (code) process.exit(code);
}
