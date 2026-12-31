(async () => {
  const items = [...document.querySelectorAll('[data-desk-menu] button')];
  const chat = items.find((b) => b.textContent.includes('对话'));
  if (!chat)
    return JSON.stringify({ error: 'no chat item', items: items.map((b) => b.textContent) });
  chat.click();
  await new Promise((resolve) => setTimeout(resolve, 600));
  const config = document.getElementById('chat-config');
  return JSON.stringify({
    chatHidden: document.getElementById('chat').hidden,
    configHidden: config ? config.hidden : null,
    log: document.getElementById('chat-log').textContent.slice(0, 300),
  });
})();
