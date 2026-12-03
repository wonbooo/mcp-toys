(async () => {
  if (!document.getElementById('chat').hidden) {
    document.getElementById('chat-close').click();
  }
  await new Promise((resolve) => setTimeout(resolve, 250));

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
  const menuItems = [...document.querySelectorAll('[data-desk-menu] button')].map(
    (b) => b.textContent,
  );
  const item = [...document.querySelectorAll('[data-desk-menu] button')].find((b) =>
    b.textContent.includes('碎碎念'),
  );
  if (!item) return JSON.stringify({ error: 'no mutter item', menuItems });
  item.click();
  await new Promise((resolve) => setTimeout(resolve, 500));

  const bubble = document.getElementById('bubble');
  return JSON.stringify({
    menuItems,
    text: bubble.textContent,
    on: bubble.classList.contains('is-on'),
    opacity: getComputedStyle(bubble).opacity,
    panelHidden: document.getElementById('chat').hidden,
  });
})();
