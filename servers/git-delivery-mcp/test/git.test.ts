import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Repository, repositories } from "../src/git.ts";

test("只读查询按编号过滤，识别等价补丁，保留未知分支与分页", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "git-delivery-"));
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(
      [
        "git",
        "-c",
        "user.name=Tester",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        `core.hooksPath=${join(cwd, "no-hooks")}`,
        ...args,
      ],
      {
        cwd,
        env: {
          ...process.env,
          GIT_DIR: undefined,
          GIT_WORK_TREE: undefined,
          GIT_INDEX_FILE: undefined,
        },
      },
    );
    if (result.exitCode) throw new Error(result.stderr.toString());
    return result.stdout.toString().trim();
  };
  try {
    git("init", "--initial-branch=main");
    const commit = async (file: string, message: string) => {
      await Bun.write(join(cwd, file), `${message}\n`);
      git("add", "--", file);
      git("commit", "-m", message);
      return git("rev-parse", "HEAD");
    };
    await commit("start.txt", "init");
    git("switch", "-c", "dev");
    const fix = await commit("修复.txt", "BUG 123 修复");
    await commit("other", "BUG 1234");
    git("switch", "-c", "release", "main");
    await commit("different", "another change");
    git("cherry-pick", fix);
    const repo = await Repository.open({ test: cwd });
    const options = { ticket: "123", page: 1, limit: 10, includeMerges: false, ref: "dev" };
    expect((await repo.history(options)).items.map((row) => row.id)).toEqual([fix]);
    expect(
      await repo.issue({ ...options, refs: ["dev", "main"], checkPatch: false }),
    ).toMatchObject({
      ticket: "123",
      items: [{ id: fix, branches: [{ status: "contained" }, { status: "not_contained" }] }],
    });
    expect((await repo.history({ ...options, ticket: undefined, limit: 1 })).nextPage).toBe(2);
    expect(
      (
        await repo.verify([fix], ["dev", "release", "main", "missing"], true)
      ).items[0]?.branches.map((b) => b.status),
    ).toEqual(["contained", "equivalent_patch", "not_contained", "unknown"]);
    expect(await repo.compare("main", "dev", 1, 1)).toMatchObject({
      total: 2,
      ahead: 2,
      behind: 0,
      nextPage: 2,
    });
    expect((await repo.references("heads/d", 1, 10)).total).toBe(1);
    expect((await repo.overview()).branch).toBe("release");
    for (const ref of ["HEAD~1", "HEAD:other", "--help", "main..dev"])
      await expect(repo.resolve(ref)).rejects.toThrow();
    git("tag", "dev", "main");
    await expect(repo.resolve("dev")).rejects.toThrow();
    expect(await repo.resolve("refs/heads/dev")).toBe(git("rev-parse", "refs/heads/dev"));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}, 30000);
test("仓库由宿主指定，调用者只能选择已配置别名", async () => {
  expect(repositories({ GIT_DELIVERY_REPOS: "bad" })).toEqual({});
  await expect(Repository.open({ a: process.cwd() }, "constructor")).rejects.toThrow();
  await expect(Repository.open({ a: process.cwd(), b: process.cwd() })).rejects.toThrow();
});
