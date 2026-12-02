/* Keep native selects as the form value source; enhance supported browsers. */
(() => {
  'use strict';
  if (typeof HTMLElement.prototype.showPopover !== 'function') return;
  let sequence = 0;
  const enhanced = new WeakMap();
  function enhance(select) {
    if (select.multiple || select.size > 1 || enhanced.has(select)) return;
    const wrapper = document.createElement('span');
    wrapper.className = 'select-control';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'select-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    const label = select.getAttribute('aria-label') || [...(select.labels || [])].map(l => [...l.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('')).join(' ').trim() || '请选择';
    trigger.setAttribute('aria-label', label);
    const value = document.createElement('span');
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    arrow.setAttribute('viewBox', '0 0 24 24');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.innerHTML = '<path d="m6 9 6 6 6-6"/>';
    trigger.append(value, arrow);
    const list = document.createElement('div');
    list.className = 'select-options';
    list.id = `select-options-${++sequence}`;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', label);
    list.setAttribute('popover', 'auto');
    trigger.setAttribute('aria-controls', list.id);
    let highlighted = 0;
    let query = '', queryTime = 0;
    const enabled = () => [...select.options].map((o, i) => !o.disabled && !o.hidden ? i : -1).filter(i => i >= 0);
    const close = () => { if (list.matches(':popover-open')) list.hidePopover(); trigger.setAttribute('aria-expanded', 'false'); trigger.removeAttribute('aria-activedescendant'); };
    const highlight = index => {
      highlighted = index;
      [...list.children].forEach((item, i) => item.classList.toggle('is-highlighted', i === index));
      const item = list.children[index];
      if (item) { trigger.setAttribute('aria-activedescendant', item.id); item.scrollIntoView({ block: 'nearest' }); }
    };
    const sync = () => {
      const text = select.selectedOptions[0]?.textContent || '请选择';
      if (value.textContent !== text) value.textContent = text;
      if (trigger.disabled !== select.disabled) trigger.disabled = select.disabled;
      trigger.setAttribute('aria-required', String(select.required));
      const invalid = select.getAttribute('aria-invalid') || 'false';
      if (trigger.getAttribute('aria-invalid') !== invalid) trigger.setAttribute('aria-invalid', invalid);
    };
    const choose = index => {
      if (!enabled().includes(index)) return;
      select.selectedIndex = index;
      close(); sync(); trigger.focus();
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const open = () => {
      if (select.disabled) return;
      list.replaceChildren(...[...select.options].map((option, index) => {
        const item = document.createElement('div');
        item.id = `${list.id}-${index}`;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(index === select.selectedIndex));
        item.setAttribute('aria-disabled', String(option.disabled));
        item.hidden = option.hidden;
        item.textContent = option.textContent;
        item.addEventListener('click', event => { event.preventDefault(); choose(index); });
        return item;
      }));
      list.showPopover();
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 180), innerWidth - 24);
      list.style.width = `${width}px`;
      list.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - width - 12))}px`;
      const below = innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const down = below >= Math.min(220, above);
      list.style.maxHeight = `${Math.min(280, Math.max(44, down ? below - 6 : above - 6))}px`;
      list.style.top = down ? `${rect.bottom + 6}px` : 'auto';
      list.style.bottom = down ? 'auto' : `${innerHeight - rect.top + 6}px`;
      trigger.setAttribute('aria-expanded', 'true');
      highlight(enabled().includes(select.selectedIndex) ? select.selectedIndex : enabled()[0]);
    };
    trigger.addEventListener('click', event => { event.preventDefault(); list.matches(':popover-open') ? close() : open(); });
    trigger.addEventListener('keydown', event => {
      const indices = enabled();
      if (!indices.length) return;
      if (event.key === 'Escape') { if (list.matches(':popover-open')) { event.preventDefault(); event.stopPropagation(); close(); } return; }
      if (event.key === 'Tab') { close(); return; }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        if (!list.matches(':popover-open')) { open(); return; }
        if (event.key === 'Enter' || event.key === ' ') return choose(highlighted);
        const current = indices.indexOf(highlighted);
        highlight(event.key === 'Home' ? indices[0] : event.key === 'End' ? indices.at(-1) : indices[Math.max(0, Math.min(indices.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))]);
      } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
        query = Date.now() - queryTime > 700 ? event.key : query + event.key;
        queryTime = Date.now();
        if (!list.matches(':popover-open')) open();
        const index = indices.find(i => select.options[i].textContent.trim().toLowerCase().startsWith(query.toLowerCase()));
        if (index !== undefined) highlight(index);
      }
    });
    list.addEventListener('toggle', () => { if (!list.matches(':popover-open')) { trigger.setAttribute('aria-expanded', 'false'); trigger.removeAttribute('aria-activedescendant'); } });
    select.addEventListener('invalid', event => { event.preventDefault(); select.setAttribute('aria-invalid', 'true'); trigger.focus(); sync(); open(); });
    select.addEventListener('change', () => { if (select.validity.valid) select.removeAttribute('aria-invalid'); sync(); });
    select.addEventListener('focus', () => trigger.focus());
    select.before(wrapper);
    wrapper.append(select, trigger, list);
    select.hidden = true;
    select.tabIndex = -1;
    enhanced.set(select, { sync, close });
    sync();
  }
  const scan = () => document.querySelectorAll('select').forEach(select => { enhance(select); enhanced.get(select)?.sync(); });
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'aria-invalid'] });
  // Close anchored lists on page or modal scroll so they never drift from the field.
  document.addEventListener('scroll', event => { if (event.target instanceof Element && event.target.closest('.select-options')) return; document.querySelectorAll('select').forEach(s => enhanced.get(s)?.close()); }, true);
  window.addEventListener('resize', () => document.querySelectorAll('select').forEach(s => enhanced.get(s)?.close()));
  document.addEventListener('reset', event => queueMicrotask(() => { event.target.querySelectorAll('select').forEach(s => s.removeAttribute('aria-invalid')); scan(); }));
  scan();
})();
