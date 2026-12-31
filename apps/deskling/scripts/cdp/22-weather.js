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
    await new Promise((resolve) => setTimeout(resolve, 800));
  }

  setReactValue(document.getElementById('weather-city'), '杭州');
  await new Promise((resolve) => setTimeout(resolve, 120));
  document.getElementById('weather-search').click();
  let body = '';
  for (let i = 0; i < 30; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    body = document.getElementById('weather-panel').textContent;
    if (body.includes('已保存城市覆盖') || body.includes('保存失败')) break;
  }
  return JSON.stringify({
    body: body.slice(0, 600),
    cityValue: document.getElementById('weather-city').value,
    status: document.getElementById('weather-status')?.textContent ?? '',
  });
})();
