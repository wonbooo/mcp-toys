(async () => {
  // 在设置窗口执行：CDP_PICK=settings bun scripts/cdp-eval.mjs --file scripts/cdp/07-test-connection.js
  const tab = [...document.querySelectorAll('button')].find((b) =>
    b.textContent.includes('模型服务'),
  );
  tab?.click();
  await new Promise((resolve) => setTimeout(resolve, 400));
  const test = [...document.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === '测试连接',
  );
  if (!test) return JSON.stringify({ error: 'no 测试连接 button' });
  test.click();
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const line = document.body.textContent
      .split('\n')
      .map((s) => s.trim())
      .find((s) => /连接(成功|失败)/.test(s));
    if (line) return JSON.stringify({ status: line });
  }
  return JSON.stringify({ status: 'timeout' });
})();
