# 项目知识库

全文检索项目文档并定位章节、页码和行号。

从仓库根目录运行 `bun run --cwd servers/repo-knowledge-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

设置 `KNOWLEDGE_ROOT` 指向允许检索的文档目录。支持 UTF-8 的 Markdown、MDX、RST、TXT，以及 DOCX 和有文字层的 PDF。检索时检查文件变更，在服务进程内复用未变化文档的提取结果，无需外部嵌入服务。

- `knowledge_list` 接收 `{"directory":""}`，列出可打开的文档和子目录。
- `knowledge_search` 接收 `{"query":"订单 自动提交"}`。最多 10 个空格分隔的词，同时匹配同一行、所属标题或文件名，给出命中片段、来源和相关性分数。
- `knowledge_read` 接收 `{"file":"order-v2.md","from":2,"count":3}`。行号从 1 开始，长行可用 `offset` 继续，每行一次显示 2500 个字符。

搜索默认 `cache: "auto"`。传 `{"query":"订单","cache":"refresh"}` 强制重建，传 `{"cache":"status"}` 查看索引状态，传 `{"cache":"clear"}` 清空本进程索引。后两项无需搜索词。文件名、标题和正文分别参与评分。关闭服务进程会释放索引。

每次最多读取 200 个文档、24 MB 文件和约 400 万正文字符，最多保留 3000 个命中。遇到跳过、提取失败或超过预算时检查 `partial`、`skipped`、`failed`，可以缩小 `directory` 重查。
