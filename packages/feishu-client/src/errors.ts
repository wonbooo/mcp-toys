export type FeishuErrorKind = "config" | "network" | "auth" | "http" | "api";

export interface FeishuErrorOptions {
  kind: FeishuErrorKind;
  status?: number;
  code?: number;
  logId?: string;
  detail?: unknown;
  cause?: unknown;
}

export class FeishuError extends Error {
  readonly kind: FeishuErrorKind;
  readonly status?: number;
  readonly code?: number;
  readonly logId?: string;
  readonly detail?: unknown;

  constructor(message: string, options: FeishuErrorOptions) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "FeishuError";
    this.kind = options.kind;
    this.status = options.status;
    this.code = options.code;
    this.logId = options.logId;
    this.detail = options.detail;
  }
}
