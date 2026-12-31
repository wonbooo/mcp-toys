import { expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { extract } from "../src";

test("DOCX 段落、实体和修订删除内容", async () => {
  const doc = (s: string) => zipSync({ "word/document.xml": strToU8(s) });
  const rows = await extract(
    "a.docx",
    doc(
      "<w:document><w:p><w:t>库存 &amp; </w:t><w:del><w:t>旧规则</w:t></w:del><w:t>新规则</w:t></w:p><w:p><w:t>禁止超卖</w:t></w:p></w:document>",
    ),
  );
  expect(rows[0]?.text).toBe("库存 & 新规则");
  expect(rows[1]?.line).toBe(2);
  await expect(extract("bad.docx", doc("<!DOCTYPE test><test/>"))).rejects.toThrow();
});
function pdf(content: string) {
  let body = "%PDF-1.4\n";
  const parts = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  parts.forEach((part, i) => {
    xref += `${String(body.length).padStart(10, "0")} 00000 n \n`;
    body += `${i + 1} 0 obj\n${part}\nendobj\n`;
  });
  return Buffer.from(
    `${body + xref}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`,
  );
}
test("实际加载单页文本 PDF 并拒绝空白页", async () => {
  const rows = await extract("one.pdf", pdf("BT /F1 12 Tf 12 700 Td (Order qty 12) Tj ET"));
  expect(rows[0]).toMatchObject({ page: 1, text: "Order qty 12" });
  await expect(extract("empty.pdf", pdf(" "))).rejects.toThrow("未提取到文字");
});
