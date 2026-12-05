import { FeishuClient, FeishuError, loadClientConfig } from "../src/index.ts";

interface Check {
  name: string;
  run: () => Promise<string>;
}

const client = createClient();
const checks: Check[] = [];

checks.push({
  name: "身份",
  run: async () => {
    const me = await client.identity.whoami();
    if (me.mode === "user") {
      return `user ${me.user?.name ?? me.user?.openId ?? "(未知)"}`;
    }
    return `tenant ${me.tenant?.name ?? "(未知)"}`;
  },
});

checks.push({
  name: "群列表",
  run: async () => {
    const result = await client.im.listChats({ limit: 1 });
    const first = result.items[0]?.name;
    return `${result.items.length} 个群${first ? `，首个：${first}` : ""}`;
  },
});

checks.push({
  name: "云空间根目录",
  run: async () => {
    const result = await client.drive.listFiles({ limit: 1 });
    return `${result.items.length} 个文件${result.nextPageToken ? "（有下一页）" : ""}`;
  },
});

const hasUserToken = await client.api.tokens.hasUserToken();
console.log(`tokenMode=${client.config.tokenMode}，userToken=${hasUserToken ? "有" : "无"}`);

if (hasUserToken) {
  checks.push({
    name: "我的任务",
    run: async () => {
      const result = await client.task.listMyTasks({ limit: 1 });
      return `${result.items.length} 个任务${result.nextPageToken ? "（有下一页）" : ""}`;
    },
  });

  checks.push({
    name: "主日历日程",
    run: async () => {
      const result = await client.calendar.listEvents({ limit: 1 });
      return `日历 ${result.calendarId}，${result.items.length} 个日程`;
    },
  });
} else {
  console.log("SKIP 我的任务 / 主日历：没有 user token，先运行 `bun run login`。");
}

const docToken = process.env.FEISHU_SMOKE_DOC?.trim();
if (docToken) {
  checks.push({
    name: "读取文档",
    run: async () => {
      const result = await client.docs.readDocument(docToken);
      return `${result.title ?? result.documentId}，${result.content.length} 字符`;
    },
  });
}

const sheetToken = process.env.FEISHU_SMOKE_SHEET?.trim();
if (sheetToken) {
  checks.push({
    name: "读取表格",
    run: async () => {
      const sheets = await client.sheets.listSheets({ spreadsheet: sheetToken });
      const first = sheets.items[0];
      if (!first) throw new Error("没有工作表");
      const values = await client.sheets.readValues({
        spreadsheet: sheetToken,
        range: `${first.sheetId}!A1:E5`,
      });
      return `${sheets.items.length} 个工作表，首个 ${first.title}，读到 ${values.values.length} 行`;
    },
  });
}

const baseToken = process.env.FEISHU_SMOKE_BASE?.trim();
if (baseToken) {
  checks.push({
    name: "读取多维表格",
    run: async () => {
      const tables = await client.bitable.listTables(baseToken, 10);
      const tableId = process.env.FEISHU_SMOKE_BASE_TABLE?.trim() ?? tables.items[0]?.tableId;
      if (!tableId) throw new Error("没有数据表");
      const records = await client.bitable.searchRecords({
        appToken: baseToken,
        tableId,
        limit: 1,
      });
      return `${tables.items.length} 个表，${records.total ?? records.items.length} 条记录`;
    },
  });
}

let failures = 0;
for (const check of checks) {
  try {
    const detail = await check.run();
    console.log(`PASS ${check.name}：${detail}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${check.name}：${messageOf(error)}`);
  }
}

if (failures > 0) {
  console.error(`\n${failures}/${checks.length} 项失败。`);
  process.exitCode = 1;
} else {
  console.log(`\n全部 ${checks.length} 项通过。`);
}

function createClient(): FeishuClient {
  try {
    return new FeishuClient(loadClientConfig());
  } catch (error) {
    console.error(`配置错误：${messageOf(error)}`);
    process.exit(1);
  }
}

function messageOf(error: unknown): string {
  if (error instanceof FeishuError) {
    const parts = [error.message];
    if (error.code !== undefined) parts.push(`code=${error.code}`);
    if (error.logId) parts.push(`log_id=${error.logId}`);
    return parts.join("；");
  }
  return error instanceof Error ? error.message : String(error);
}
