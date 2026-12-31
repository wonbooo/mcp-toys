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
  const byLabel = (label) =>
    [...document.querySelectorAll('#todo-due-picker button')].find(
      (b) => b.getAttribute('aria-label') === label,
    );

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 500));
  setReactValue(document.getElementById('todo-input'), '交周报');
  await new Promise((resolve) => setTimeout(resolve, 120));
  document.getElementById('todo-due').click();
  await new Promise((resolve) => setTimeout(resolve, 300));

  const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
  const label = `${tomorrow.getMonth() + 1}月${tomorrow.getDate()}日`;
  let day = byLabel(label);
  if (!day) {
    // 明天在下个月：翻一页再找
    [...document.querySelectorAll('#todo-due-picker button')]
      .find((b) => b.getAttribute('aria-label') === '下个月')
      ?.click();
    await new Promise((resolve) => setTimeout(resolve, 250));
    day = byLabel(label);
  }
  day?.click();
  await new Promise((resolve) => setTimeout(resolve, 200));
  byLabel('选择小时')?.click();
  await new Promise((resolve) => setTimeout(resolve, 200));
  byLabel('10 时')?.click();
  await new Promise((resolve) => setTimeout(resolve, 200));
  byLabel('选择分钟')?.click();
  await new Promise((resolve) => setTimeout(resolve, 200));
  byLabel('30 分')?.click();
  await new Promise((resolve) => setTimeout(resolve, 200));
  [...document.querySelectorAll('#todo-due-picker button')]
    .find((b) => b.textContent === '完成')
    ?.click();
  await new Promise((resolve) => setTimeout(resolve, 250));
  document.getElementById('todo-add').click();
  await new Promise((resolve) => setTimeout(resolve, 700));
  return JSON.stringify({
    list: document.getElementById('todo-list').textContent,
    panelText: document.getElementById('todo-panel').textContent.slice(0, 450),
    dueButton: document.getElementById('todo-due').textContent,
  });
})();
