export interface ZentaoClientConfig {
  baseUrl: string;
  token?: string;
  account?: string;
  password?: string;
  timeoutMs: number;
  concurrency: number;
  webUrl?: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

type Env = Record<string, string | undefined>;

export function loadClientConfig(env: Env = process.env): ZentaoClientConfig {
  const baseUrl = (env.ZENTAO_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!baseUrl) {
    throw new ConfigError(
      "缺少 ZENTAO_BASE_URL，例如 https://your-zentao.example.com/api.php/v2 或 http://127.0.0.1:9099/api.php/v2",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new ConfigError(`ZENTAO_BASE_URL 不是合法的 URL：${baseUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigError("ZENTAO_BASE_URL 必须以 http:// 或 https:// 开头");
  }

  return {
    baseUrl,
    token: nonEmpty(env.ZENTAO_TOKEN),
    account: nonEmpty(env.ZENTAO_ACCOUNT),
    password: env.ZENTAO_PASSWORD ? env.ZENTAO_PASSWORD : undefined,
    timeoutMs: positiveInt(env.ZENTAO_TIMEOUT_MS, 60_000),
    concurrency: Math.min(Math.max(positiveInt(env.ZENTAO_CONCURRENCY, 4), 1), 16),
    webUrl: nonEmpty(env.ZENTAO_WEB_URL)?.replace(/\/+$/, ""),
  };
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function positiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
