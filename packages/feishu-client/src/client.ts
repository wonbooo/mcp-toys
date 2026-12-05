import type { FeishuClientConfig } from "./config.ts";
import { ApprovalApi } from "./domains/approval.ts";
import { BitableApi } from "./domains/bitable.ts";
import { CalendarApi } from "./domains/calendar.ts";
import { CommentsApi } from "./domains/comments.ts";
import { DocsApi } from "./domains/docs.ts";
import { DriveApi } from "./domains/drive.ts";
import { IdentityApi } from "./domains/identity.ts";
import { ImApi } from "./domains/im.ts";
import { SheetsApi } from "./domains/sheets.ts";
import { TaskApi } from "./domains/task.ts";
import { FeishuHttpClient } from "./http.ts";

export class FeishuClient {
  readonly api: FeishuHttpClient;
  readonly identity: IdentityApi;
  readonly im: ImApi;
  readonly docs: DocsApi;
  readonly bitable: BitableApi;
  readonly task: TaskApi;
  readonly calendar: CalendarApi;
  readonly sheets: SheetsApi;
  readonly drive: DriveApi;
  readonly comments: CommentsApi;
  readonly approval: ApprovalApi;

  constructor(config: FeishuClientConfig) {
    this.api = new FeishuHttpClient(config);
    this.identity = new IdentityApi(this.api);
    this.im = new ImApi(this.api);
    this.docs = new DocsApi(this.api);
    this.bitable = new BitableApi(this.api);
    this.task = new TaskApi(this.api);
    this.calendar = new CalendarApi(this.api);
    this.sheets = new SheetsApi(this.api);
    this.drive = new DriveApi(this.api);
    this.comments = new CommentsApi(this.api);
    this.approval = new ApprovalApi(this.api);
  }

  get config(): FeishuClientConfig {
    return this.api.config;
  }
}
