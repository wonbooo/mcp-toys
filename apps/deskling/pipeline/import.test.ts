import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkImportPaths, publishImport } from './import';

test('导入源和目标隔离，发布中途遇到占用保留旧文件', () => {
  const root = mkdtempSync(join(tmpdir(), 'desk-import-'));
  try {
    const input = join(root, 'source'),
      out = join(root, 'out');
    mkdirSync(input);
    mkdirSync(out);
    writeFileSync(join(input, 'a.webm'), 'new');
    writeFileSync(join(input, 'b.webm'), 'file');
    writeFileSync(join(out, 'a.webm'), 'old');
    mkdirSync(join(out, 'b.webm'));
    expect(() => checkImportPaths(input, input)).toThrow();
    expect(() => checkImportPaths(input, join(input, 'out'))).toThrow();
    expect(() => publishImport(input, out, 3)).toThrow();
    expect(() => publishImport(input, out, 2)).toThrow();
    expect(readFileSync(join(out, 'a.webm'), 'utf8')).toBe('old');
    expect(readFileSync(join(input, 'a.webm'), 'utf8')).toBe('new');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
