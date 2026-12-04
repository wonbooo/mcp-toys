import type { ZentaoClientConfig } from "zentao-client";
import { loadClientConfig } from "zentao-client";

export interface ZentaoConfig extends ZentaoClientConfig {
  enableWrite: boolean;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ZentaoConfig {
  return {
    ...loadClientConfig(env),
    enableWrite: isEnabled(env.ZENTAO_ENABLE_WRITE),
  };
}

function isEnabled(value: string | undefined): boolean {
  if (!value) return false;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}
