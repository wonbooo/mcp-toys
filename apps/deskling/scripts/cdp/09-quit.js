(async () => {
  if (!document.getElementById('chat').hidden) {
    document.getElementById('chat-close').click();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const hit = document.getElementById('hit');
  const r = hit.getBoundingClientRect();
  hit.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  const items = [...document.querySelectorAll('[data-desk-menu] button')];
  const quit = items.find((b) => b.textContent.includes('退出'));
  if (!quit)
    return JSON.stringify({ error: 'no quit item', items: items.map((b) => b.textContent) });
  quit.click();
  return JSON.stringify({ clicked: 'quit' });
})();
