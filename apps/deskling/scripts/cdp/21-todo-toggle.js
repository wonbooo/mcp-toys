(async () => {
  const toggles = [...document.querySelectorAll('#todo-list button[aria-label^="标记"]')];
  if (toggles.length === 0) return JSON.stringify({ error: 'no todo rows' });
  toggles[0].click();
  await new Promise((resolve) => setTimeout(resolve, 350));
  return JSON.stringify({
    list: document.getElementById('todo-list').textContent,
    panelText: document.getElementById('chat').textContent.slice(0, 500),
  });
})();
