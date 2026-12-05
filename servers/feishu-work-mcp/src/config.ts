import { type FeishuClientConfig, loadClientConfig } from "feishu-client";

export interface FeishuServerConfig extends FeishuClientConfig {
  enableWrite: boolean;
}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): FeishuServerConfig {
  return {
    ...loadClientConfig(env),
    enableWrite: isEnabled(env.FEISHU_ENABLE_WRITE),
  };
}

function isEnabled(value: string | undefined): boolean {
  if (!value) return false;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}
