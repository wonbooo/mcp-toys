(async () => {
  if (!document.getElementById('chat').hidden) {
    document.getElementById('chat-close').click();
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (!document.getElementById('todo-panel').hidden) {
    document.getElementById('todo-close').click();
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (document.getElementById('weather-panel').hidden) {
    const hit = document.getElementById('hit');
    const rect = hit.getBoundingClientRect();
    hit.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 250));
    [...document.querySelectorAll('[data-desk-menu] button')]
      .find((b) => b.textContent.includes('查询天气'))
      ?.click();
  }
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const panel = document.getElementById('weather-panel');
    const body = panel.textContent;
    if (!panel.hidden && (body.includes('风速') || body.includes('暂时查不到'))) {
      return JSON.stringify({
        body: body.slice(0, 600),
        rect: panel.getBoundingClientRect().toJSON(),
      });
    }
  }
  return JSON.stringify({ error: 'weather float did not load' });
})();
