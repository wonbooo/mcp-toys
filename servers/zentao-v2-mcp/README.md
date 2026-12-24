# zentao-v2-mcp

禅道 MCP server。用 Bun + TypeScript 编写，默认走 stdio。

默认只读；设置 `ZENTAO_ENABLE_WRITE=1` 后开放写操作，且每次写调用都要显式传 `confirm=true`。底层客户端在 [`packages/zentao-client`](../../packages/zentao-client/README.md)。

官方 v2 没有的详情或动作，会在实例支持时改走 REST v1。v1 也失败时，结果里会写明原因，不会编造数据。发评论会依次尝试多个入口，这些入口都未在真实禅道验证。

## 全部工具

### 连接与工作台

`zentao_whoami`、`zentao_list_my_tasks`、`zentao_list_my_bugs`、`zentao_list_my_stories`、`zentao_list_my_testcases`、`zentao_list_my_todos`、`zentao_list_my_projects`

### 列表与详情

`zentao_list_products`、`zentao_get_product`、`zentao_list_programs`、`zentao_get_program`、`zentao_list_projects`、`zentao_get_project`、`zentao_list_executions`、`zentao_get_execution`、`zentao_list_stories`、`zentao_get_story`、`zentao_list_epics`、`zentao_get_epic`、`zentao_list_requirements`、`zentao_get_requirement`、`zentao_list_plans`、`zentao_get_plan`、`zentao_list_releases`、`zentao_get_release`、`zentao_list_project_releases`、`zentao_list_builds`、`zentao_get_build`、`zentao_list_testcases`、`zentao_get_testcase`、`zentao_list_testtasks`、`zentao_get_testtask`、`zentao_list_users`、`zentao_get_user`、`zentao_list_feedbacks`、`zentao_get_feedback`、`zentao_list_tickets`、`zentao_get_ticket`、`zentao_list_systems`、`zentao_get_system`、`zentao_get_task`、`zentao_list_tasks`、`zentao_get_bug`、`zentao_list_product_bugs`、`zentao_list_project_bugs`、`zentao_list_execution_bugs`、`zentao_list_project_executions`、`zentao_list_program_products`、`zentao_list_program_projects`、`zentao_list_product_projects`、`zentao_list_issues`、`zentao_get_issue`、`zentao_list_risks`、`zentao_get_risk`、`zentao_list_testsuites`、`zentao_get_testsuite`、`zentao_get_department`、`zentao_list_meetings`、`zentao_get_meeting`、`zentao_get_todo`、`zentao_list_repos`、`zentao_list_repo_rules`、`zentao_list_jobs`、`zentao_list_stakeholders`、`zentao_list_testcase_results`、`zentao_list_product_issues`、`zentao_get_bug_options`、`zentao_list_configurations`、`zentao_get_configuration`、`zentao_get_required_fields`、`zentao_list_langs`、`zentao_list_story_grades`、`zentao_ping`、`zentao_list_tabs`、`zentao_story_reviewer_required`、`zentao_get_story_effort`、`zentao_get_bug_effort`

### 评论、附件、文档与检索

`zentao_list_comments`、`zentao_add_comment`、`zentao_read_file`、`zentao_upload_file`、`zentao_rename_file`、`zentao_delete_file`、`zentao_download_file`、`zentao_list_departments`、`zentao_list_modules`、`zentao_list_groups`、`zentao_list_doclibs`、`zentao_list_docs`、`zentao_get_doc`、`zentao_list_kanban_projects`、`zentao_search`、`zentao_effort_stats`

### 写操作

`zentao_create_task`、`zentao_update_task`、`zentao_start_task`、`zentao_finish_task`、`zentao_close_task`、`zentao_activate_task`、`zentao_pause_task`、`zentao_restart_task`、`zentao_create_bug`、`zentao_update_bug`、`zentao_resolve_bug`、`zentao_close_bug`、`zentao_activate_bug`、`zentao_confirm_bug`、`zentao_create_story`、`zentao_update_story`、`zentao_change_story`、`zentao_close_story`、`zentao_activate_story`、`zentao_create_program`、`zentao_update_program`、`zentao_create_epic`、`zentao_update_epic`、`zentao_change_epic`、`zentao_close_epic`、`zentao_activate_epic`、`zentao_create_requirement`、`zentao_update_requirement`、`zentao_change_requirement`、`zentao_close_requirement`、`zentao_activate_requirement`、`zentao_create_feedback`、`zentao_update_feedback`、`zentao_assign_feedback`、`zentao_close_feedback`、`zentao_create_ticket`、`zentao_update_ticket`、`zentao_close_ticket`、`zentao_create_system`、`zentao_update_system`、`zentao_create_product`、`zentao_update_product`、`zentao_create_project`、`zentao_update_project`、`zentao_create_execution`、`zentao_update_execution`、`zentao_create_plan`、`zentao_update_plan`、`zentao_link_plan_stories`、`zentao_unlink_plan_stories`、`zentao_link_plan_bugs`、`zentao_unlink_plan_bugs`、`zentao_create_release`、`zentao_create_project_release`、`zentao_update_release`、`zentao_create_build`、`zentao_update_build`、`zentao_create_testcase`、`zentao_update_testcase`、`zentao_create_testtask`、`zentao_update_testtask`、`zentao_run_testcase`、`zentao_add_task_effort`、`zentao_create_issue`、`zentao_update_issue`、`zentao_create_risk`、`zentao_update_risk`、`zentao_create_testsuite`、`zentao_update_department`、`zentao_create_todo`、`zentao_update_todo`、`zentao_finish_todo`、`zentao_activate_todo`、`zentao_create_user`、`zentao_update_user`、`zentao_activate_feedback`、`zentao_activate_ticket`、`zentao_assign_bug`、`zentao_assign_story`、`zentao_assign_task`、`zentao_review_story`、`zentao_submit_story_review`、`zentao_recall_story`、`zentao_create_mr`、`zentao_batch_create_tasks`、`zentao_link_execution_stories`、`zentao_unlink_execution_stories`、`zentao_add_story_effort`、`zentao_add_bug_effort`

### 删除

`zentao_delete_file`、`zentao_delete_product`、`zentao_delete_program`、`zentao_delete_project`、`zentao_delete_execution`、`zentao_delete_epic`、`zentao_delete_requirement`、`zentao_delete_story`、`zentao_delete_task`、`zentao_delete_bug`、`zentao_delete_plan`、`zentao_delete_release`、`zentao_delete_build`、`zentao_delete_testcase`、`zentao_delete_testtask`、`zentao_delete_feedback`、`zentao_delete_ticket`、`zentao_delete_user`、`zentao_delete_todo`、`zentao_delete_issue`、`zentao_delete_risk`、`zentao_delete_testsuite`、`zentao_delete_department`

删除与其它写操作一样，需要 `ZENTAO_ENABLE_WRITE=1` 和 `confirm=true`。官方 v2 删除走对应 `*.delete` 端点；待办删除走 v1 `DELETE /todos/{id}`。

### 通用 API

`zentao_list_endpoints`、`zentao_api_read`、`zentao_api_write`

### 当前 OpenAPI 专用工具

这些工具按当前官方 v2 OpenAPI 逐个接口注册。开源实例可能未开放其中部分模块，且未在真实禅道验证。写操作仍要 `ZENTAO_ENABLE_WRITE=1` 和 `confirm=true`。

`zentao_delete_auditplans_id`、`zentao_delete_baselines_id`、`zentao_delete_bug_modules_id`、`zentao_delete_changes_id`、`zentao_delete_deliverables_id`、`zentao_delete_doc_docs_id`、`zentao_delete_doc_libs_id`、`zentao_delete_doc_modules_id`、`zentao_delete_doc_spaces_id`、`zentao_delete_meetings_id`、`zentao_delete_ncs_id`、`zentao_delete_opportunities_id`、`zentao_delete_relations_id`、`zentao_delete_story_modules_id`、`zentao_delete_task_modules_id`、`zentao_delete_testcase_modules_id`、`zentao_delete_todos_id`、`zentao_delete_weeklies_id`、`zentao_delete_workflow_contract_id`、`zentao_delete_workflowactions_id`、`zentao_delete_workflowdatasources_id`、`zentao_delete_workflowfields_id`、`zentao_delete_workflowlabels_id`、`zentao_delete_workflowrules_id`、`zentao_delete_workflows_id`、`zentao_delete_workflowtables_id`、`zentao_get_ai_knowledgelibs`、`zentao_get_ai_knowledgelibs_id_knowledges`、`zentao_get_ai_knowledges_id`、`zentao_get_auditplans_id`、`zentao_get_baselines_id`、`zentao_get_builds_id`、`zentao_get_changes_id`、`zentao_get_db_tables`、`zentao_get_db_tables_id`、`zentao_get_deliverables_id`、`zentao_get_doc_docs_id`、`zentao_get_doc_libs_id`、`zentao_get_doc_my_spaces`、`zentao_get_doc_my_spaces_id_libs`、`zentao_get_doc_my_spaces_id_libs_id_docs`、`zentao_get_doc_my_spaces_id_libs_id_modules`、`zentao_get_doc_product_spaces`、`zentao_get_doc_product_spaces_id_libs`、`zentao_get_doc_product_spaces_id_libs_id_docs`、`zentao_get_doc_product_spaces_id_libs_id_modules`、`zentao_get_doc_project_spaces`、`zentao_get_doc_project_spaces_id_libs`、`zentao_get_doc_project_spaces_id_libs_id_docs`、`zentao_get_doc_project_spaces_id_libs_id_modules`、`zentao_get_doc_spaces_id`、`zentao_get_doc_team_spaces`、`zentao_get_doc_team_spaces_id_libs`、`zentao_get_doc_team_spaces_id_libs_id_docs`、`zentao_get_doc_team_spaces_id_libs_id_modules`、`zentao_get_executions_id_auditplans`、`zentao_get_executions_id_issues`、`zentao_get_executions_id_meetings`、`zentao_get_executions_id_members`、`zentao_get_executions_id_ncs`、`zentao_get_executions_id_opportunities`、`zentao_get_executions_id_processes`、`zentao_get_executions_id_risks`、`zentao_get_executions_id_task_modules`、`zentao_get_executions_team`、`zentao_get_issues`、`zentao_get_issues_id`、`zentao_get_meetings`、`zentao_get_meetings_id`、`zentao_get_my_activity_audits`、`zentao_get_my_activity_bugs`、`zentao_get_my_activity_docs`、`zentao_get_my_activity_epics`、`zentao_get_my_activity_feedbacks`、`zentao_get_my_activity_issues`、`zentao_get_my_activity_requirements`、`zentao_get_my_activity_reviewissues`、`zentao_get_my_activity_risks`、`zentao_get_my_activity_stories`、`zentao_get_my_activity_tasks`、`zentao_get_my_activity_testcases`、`zentao_get_my_activity_testtasks`、`zentao_get_my_auditplans`、`zentao_get_my_audits`、`zentao_get_my_bugs`、`zentao_get_my_epics`、`zentao_get_my_feedbacks`、`zentao_get_my_issues`、`zentao_get_my_meetings`、`zentao_get_my_ncs`、`zentao_get_my_projects`、`zentao_get_my_requirements`、`zentao_get_my_reviewissues`、`zentao_get_my_risks`、`zentao_get_my_stories`、`zentao_get_my_tasks`、`zentao_get_my_testcases`、`zentao_get_my_testtasks`、`zentao_get_my_tickets`、`zentao_get_my_todos`、`zentao_get_ncs_id`、`zentao_get_opportunities_id`、`zentao_get_products_id_bug_modules`、`zentao_get_products_id_story_modules`、`zentao_get_products_id_testcase_modules`、`zentao_get_projects_id`、`zentao_get_projects_id_auditplans`、`zentao_get_projects_id_baselines`、`zentao_get_projects_id_changes`、`zentao_get_projects_id_deliverable_options`、`zentao_get_projects_id_deliverables`、`zentao_get_projects_id_issues`、`zentao_get_projects_id_meetings`、`zentao_get_projects_id_members`、`zentao_get_projects_id_ncs`、`zentao_get_projects_id_opportunities`、`zentao_get_projects_id_processes`、`zentao_get_projects_id_risks`、`zentao_get_projects_team`、`zentao_get_relations_id_id`、`zentao_get_relations_id_id_candidates_id`、`zentao_get_releases_id`、`zentao_get_resourcecalendars`、`zentao_get_risks`、`zentao_get_risks_id`、`zentao_get_systems_id`、`zentao_get_testtasks_id`、`zentao_get_todos_id`、`zentao_get_weeklies`、`zentao_get_weeklies_id`、`zentao_get_workflow_contract`、`zentao_get_workflow_contract_1`、`zentao_get_workflowactions_id`、`zentao_get_workflowdatasources`、`zentao_get_workflowdatasources_id`、`zentao_get_workflowfields_id`、`zentao_get_workflowgroups`、`zentao_get_workflowgroups_product`、`zentao_get_workflowlabels_id`、`zentao_get_workflowrules`、`zentao_get_workflowrules_id`、`zentao_get_workflows`、`zentao_get_workflows_id`、`zentao_get_workflows_id_actions`、`zentao_get_workflows_id_fields`、`zentao_get_workflows_id_labels`、`zentao_get_workflows_id_tables`、`zentao_get_workflowtables_id`、`zentao_post_ai_knowledges_embeddingssearch`、`zentao_post_ai_knowledges_search`、`zentao_post_auditplans`、`zentao_post_auditplans_id_check`、`zentao_post_db_query`、`zentao_post_doc_my_spaces`、`zentao_post_doc_my_spaces_id_libs`、`zentao_post_doc_my_spaces_id_libs_id_docs`、`zentao_post_doc_my_spaces_id_libs_id_modules`、`zentao_post_doc_product_spaces_id_libs`、`zentao_post_doc_product_spaces_id_libs_id_docs`、`zentao_post_doc_product_spaces_id_libs_id_modules`、`zentao_post_doc_project_spaces_id_libs`、`zentao_post_doc_project_spaces_id_libs_id_docs`、`zentao_post_doc_project_spaces_id_libs_id_modules`、`zentao_post_doc_team_spaces`、`zentao_post_doc_team_spaces_id_libs`、`zentao_post_doc_team_spaces_id_libs_id_docs`、`zentao_post_doc_team_spaces_id_libs_id_modules`、`zentao_post_executions_id_close`、`zentao_post_executions_id_ncs`、`zentao_post_executions_id_processes`、`zentao_post_executions_id_stories_link`、`zentao_post_executions_id_task_modules`、`zentao_post_feedbacks_id_bugs`、`zentao_post_feedbacks_id_stories`、`zentao_post_feedbacks_id_tasks`、`zentao_post_feedbacks_id_tickets`、`zentao_post_feedbacks_id_todos`、`zentao_post_issues`、`zentao_post_meetings`、`zentao_post_products_id_bug_modules`、`zentao_post_products_id_close`、`zentao_post_products_id_story_modules`、`zentao_post_products_id_testcase_modules`、`zentao_post_projects_id_auditplans_batch`、`zentao_post_projects_id_baselines`、`zentao_post_projects_id_bugs`、`zentao_post_projects_id_changes`、`zentao_post_projects_id_close`、`zentao_post_projects_id_deliverables`、`zentao_post_projects_id_ncs`、`zentao_post_projects_id_opportunities`、`zentao_post_projects_id_opportunities_batch`、`zentao_post_projects_id_processes`、`zentao_post_projects_id_risks`、`zentao_post_projects_id_stories`、`zentao_post_projects_id_stories_link`、`zentao_post_projects_id_tasks`、`zentao_post_relations_id_id_id`、`zentao_post_risks`、`zentao_post_tickets_id_bugs`、`zentao_post_tickets_id_stories`、`zentao_post_todos`、`zentao_post_weeklies`、`zentao_post_workflow_contract`、`zentao_post_workflowdatasources`、`zentao_post_workflowrules`、`zentao_post_workflows`、`zentao_post_workflows_id_actions`、`zentao_post_workflows_id_copy`、`zentao_post_workflows_id_fields`、`zentao_post_workflows_id_labels`、`zentao_post_workflows_id_tables`、`zentao_put_auditplans_id`、`zentao_put_baselines_id`、`zentao_put_bug_modules_id`、`zentao_put_bugs_id_confirm`、`zentao_put_changes_id`、`zentao_put_doc_docs_id`、`zentao_put_doc_libs_id`、`zentao_put_doc_modules_id`、`zentao_put_doc_spaces_id`、`zentao_put_executions_id_members`、`zentao_put_meetings_id`、`zentao_put_meetings_id_minutes`、`zentao_put_ncs_id`、`zentao_put_opportunities_id`、`zentao_put_projects_id_members`、`zentao_put_risks_id`、`zentao_put_story_modules_id`、`zentao_put_task_modules_id`、`zentao_put_testcase_modules_id`、`zentao_put_todos_id`、`zentao_put_weeklies_id`、`zentao_put_workflow_contract_id`、`zentao_put_workflowactions_id`、`zentao_put_workflowactions_id_setCSS`、`zentao_put_workflowactions_id_setJS`、`zentao_put_workflowactions_id_setNotice`、`zentao_put_workflowactions_id_setVerification`、`zentao_put_workflowdatasources_id`、`zentao_put_workflowfields_id`、`zentao_put_workflowlabels_id`、`zentao_put_workflowrules_id`、`zentao_put_workflows_id`、`zentao_put_workflows_id_activate`、`zentao_put_workflows_id_deactivate`、`zentao_put_workflows_id_release`、`zentao_put_workflows_id_setApproval`、`zentao_put_workflows_id_setCSS`、`zentao_put_workflows_id_setExport`、`zentao_put_workflows_id_setFulltextSearch`、`zentao_put_workflows_id_setJS`、`zentao_put_workflows_id_setSearch`、`zentao_put_workflows_id_setValue`、`zentao_put_workflowtables_id`

当前共 462 个工具。`zentao_list_endpoints`、`zentao_api_read`、`zentao_api_write` 也能调用目录中的 v1/v2 端点，ID 形如 `v1.issues.get`、`get.projects.id`。

## Resources 与 prompts

静态资源：`zentao://whoami`、`zentao://products`、`zentao://projects`、`zentao://my/tasks`、`zentao://my/bugs`

模板：`zentao://task/{id}`、`zentao://bug/{id}`、`zentao://story/{id}`、`zentao://product/{id}`、`zentao://project/{id}`、`zentao://testcase/{id}`

Prompts：`zentao_my_bugs`、`zentao_daily_report`、`zentao_triage_bug`

## 配置

| 变量                  | 必填 | 说明                                                             |
| --------------------- | ---- | ---------------------------------------------------------------- |
| `ZENTAO_BASE_URL`     | 是   | v2 API 根地址，例如 `https://your-zentao.example.com/api.php/v2` |
| `ZENTAO_TOKEN`        | 否   | 直接使用已有 Token                                               |
| `ZENTAO_ACCOUNT`      | 否   | 禅道账号                                                         |
| `ZENTAO_PASSWORD`     | 否   | 和账号一起配置时自动登录                                         |
| `ZENTAO_WEB_URL`      | 否   | 用于生成对象链接                                                 |
| `ZENTAO_TIMEOUT_MS`   | 否   | 默认 `60000`                                                     |
| `ZENTAO_CONCURRENCY`  | 否   | 默认 `4`                                                         |
| `ZENTAO_ENABLE_WRITE` | 否   | 设为 `1` / `true` 才允许写操作                                   |

没有 Token 时，直接配 `ZENTAO_ACCOUNT` + `ZENTAO_PASSWORD` 即可，不必依赖外部 relay。

可选本机 relay：

```powershell
$env:ZENTAO_RELAY_TARGET = "https://your-zentao.example.com/api.php/v2"
$env:ZENTAO_ACCOUNT = "your-account"
$env:ZENTAO_PASSWORD = "your-password"
bun run relay
```

然后把 MCP 的 `ZENTAO_BASE_URL` 设为 `http://127.0.0.1:9099/api.php/v2`。relay 监听端口可用 `ZENTAO_RELAY_PORT` 修改。

## 接入 MCP 客户端

```json
{
  "mcpServers": {
    "zentao": {
      "command": "bun",
      "args": ["run", "C:\\WS\\mcp-toys\\servers\\zentao-v2-mcp\\src\\index.ts"],
      "env": {
        "ZENTAO_BASE_URL": "https://your-zentao.example.com/api.php/v2",
        "ZENTAO_ACCOUNT": "your-account",
        "ZENTAO_PASSWORD": "your-password",
        "ZENTAO_WEB_URL": "https://your-zentao.example.com"
      }
    }
  }
}
```

## 已知限制

- 发评论入口未在真实禅道验证。
- 没有独立看板列/卡片接口。`zentao_list_kanban_projects` 只过滤 `model=kanban` 的项目，结果里会写明这一点。
- 没有官方全局搜索。`zentao_search` 按产品扫描 Bug/需求、按执行扫描任务标题，每类最多 5 页，结果里会写明这一点。
- 用户列表在部分账号上会 403。
- v1 文档写入仍不能接：没有 `POST /docs`，`PUT/DELETE /docs/{id}` 实际调用 `story.edit` / `story.delete`。文档 v2 读写走当前 OpenAPI 的 `/doc/*` 工具，未在真实禅道验证。
- 套件没有官方 v1 修改接口；部门没有官方 v1 创建接口。
- v1 `POST /meetings` 实际调用 `risk.create`，v1 `/meetings/{id}` 没有实现。会议 v2 读写走当前 OpenAPI 工具，未在真实禅道验证。
- 产品线 entry 缺失。项目集干系人只能列，官方 POST 该路径实际调用 `project.create`。
- 需求/Bug 工时接口在开源版会返回不支持。
- `/z/folders`、`/z/files` 源码返回占位数据，`/z/files/{id}/content` 固定返回 `hello`，因此没有做成专用工具。
- `/branchrules`、`/pipelinetrigger`、`/repomemberspriv`、`/artifactmemberspriv`、`/syncexternalpipeline` 需要 GitFox Authorization，不是普通 Token 接口。
- `/host/heartbeat`、`/host/submitResult`、`/ztf/submitResult` 校验主机 Authorization / secret，不是普通 Token 接口。
- `/gitlab/webhook`、`/gitfox/webhook` 校验 webhook token，不是普通 Token 接口。
- `GET /views` 返回页面 HTML。
- 当前 OpenAPI 专用工具未在真实禅道验证；开源实例可能未开放工作流、审计、文档空间等模块。

## 开发

```powershell
bun install
bun run check
bun test
```

测试使用本地 mock API，不会访问真实禅道。
