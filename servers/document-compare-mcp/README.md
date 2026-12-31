# 文件与文档对比

比较 DOCX、PDF 和 Markdown 等文档的正文变化。

从仓库根目录运行 `bun run --cwd servers/document-compare-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

设置 `DOCUMENT_ROOT` 为文档目录的绝对路径。支持 UTF-8 的 TXT、Markdown、MDX、RST，以及 DOCX 和文本 PDF。单文件上限 8 MB，正文上限 150 万字符，PDF 最多 150 页。

- `document_list` 列出授权目录中的文档，可传相对子目录 `directory`。
- `document_compare` 接收 `{"before":"order-v1.md","after":"order-v2.md","ignoreSpace":false}`。结果含增删行数、片段、来源和正文行号，PDF 含页码。若 `ignoreSpace=true`，会忽略行首尾空白并合并连续空白。
- `document_read` 用 `{"file":"order-v2.md","from":3,"count":3}` 查看上下文。长行支持 `offset` 从指定字符继续查看。

比较以提取到的文字为准。排版、批注、图像、页眉和页脚变化未纳入 DOCX 主体比较。PDF 提取的断行可能随页面布局改变。扫描件需先 OCR，旧版 .doc 请先转换。差异块过长会标记截断，过大的比较任务会提示拆分。
