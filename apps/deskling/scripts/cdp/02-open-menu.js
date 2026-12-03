(async () => {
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
  return JSON.stringify({
    menuHidden: document.getElementById('menu').hidden,
    items: [...document.querySelectorAll('[data-desk-menu] button')].map((b) => b.textContent),
  });
})();
