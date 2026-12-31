(async () => {
  const setReactValue = (el, value) => {
    const key = Object.keys(el).find((name) => name.startsWith('__reactProps'));
    if (key) {
      el[key].onChange({ target: { value } });
      return;
    }
    const setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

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
  const todoItem = [...document.querySelectorAll('[data-desk-menu] button')].find((b) =>
    b.textContent.includes('待办'),
  );
  if (!todoItem) return JSON.stringify({ error: 'no todo item', menuItems });
  todoItem.click();
  await new Promise((resolve) => setTimeout(resolve, 350));

  const input = document.getElementById('todo-input');
  setReactValue(input, '买牛奶');
  await new Promise((resolve) => setTimeout(resolve, 120));
  document.getElementById('todo-add').click();
  await new Promise((resolve) => setTimeout(resolve, 250));

  setReactValue(input, '写周报');
  await new Promise((resolve) => setTimeout(resolve, 120));
  document.getElementById('todo-add').click();
  await new Promise((resolve) => setTimeout(resolve, 400));

  return JSON.stringify({
    menuItems,
    panelOpen: !document.getElementById('todo-panel').hidden,
    todoInputVisible: Boolean(input.offsetParent),
    list: document.getElementById('todo-list').textContent,
    panelText: document.getElementById('todo-panel').textContent.slice(0, 500),
  });
})();
