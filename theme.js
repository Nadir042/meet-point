/* Apply the chosen appearance before styles and the first page render. */
(() => {
  'use strict';
  const key = 'meetpoint-theme-v1';
  const modes = ['system', 'light', 'dark'];
  const system = matchMedia('(prefers-color-scheme: dark)');
  let mode = 'system';
  try { const saved = localStorage.getItem(key); if (modes.includes(saved)) mode = saved; } catch { /* Use the system theme when storage is unavailable. */ }
  function apply() {
    const resolved = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.style.colorScheme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#1e1b1a' : '#FAF9F4');
    document.querySelectorAll('input[name="meetpoint-theme"]').forEach(input => { input.checked = input.value === mode; });
    document.querySelectorAll('[data-action="toggle-theme"]').forEach(button => {
      button.setAttribute('aria-pressed', String(resolved === 'dark'));
      button.setAttribute('aria-label', resolved === 'dark' ? '关闭夜间模式，切换为浅色' : '开启夜间模式');
      button.title = resolved === 'dark' ? '切换为浅色' : '开启夜间模式';
    });
  }
  function setMode(value) {
    if (!modes.includes(value)) return;
    mode = value;
    try { localStorage.setItem(key, mode); } catch { /* The selection still applies for this visit. */ }
    apply();
  }
  if (system.addEventListener) system.addEventListener('change', apply);
  else system.addListener(apply);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) { mode = modes.includes(event.newValue) ? event.newValue : 'system'; apply(); }
  });
  document.addEventListener('change', event => { if (event.target.matches('input[name="meetpoint-theme"]')) setMode(event.target.value); });
  window.MeetPointTheme = { setMode, getMode: () => mode,
    toggle: () => setMode(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
    toggleButton: () => `<button type="button" class="theme-toggle" data-action="toggle-theme" aria-pressed="${document.documentElement.dataset.theme === 'dark'}" aria-label="${document.documentElement.dataset.theme === 'dark' ? '关闭夜间模式，切换为浅色' : '开启夜间模式'}" title="切换深浅模式"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" stroke="none"/></svg></button>`,
    controls: () => `<fieldset class="theme-settings"><legend>外观</legend><div class="theme-choices">${modes.map((value, i) => `<label><input type="radio" name="meetpoint-theme" value="${value}" ${mode === value ? 'checked' : ''}><span>${['跟随系统', '浅色', '深色'][i]}</span></label>`).join('')}</div><p>仅更改界面与插画配色，照片和地图保持原色。</p></fieldset>` };
  apply();
})();
