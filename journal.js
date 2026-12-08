/* Calendar and memory book UI. Activity decisions and journal contributions use separate rules. */
window.createMeetPointJournal = function (ctx) {
  'use strict';
  const { M, esc, icon, avatar, getState, visibleActivities, active, viewer, activate, replace, perform, isShared, uploadSharedPhoto, sharedPhotoUrl, forgetSharedPhoto, render, openModal, toast, create, statusText } = ctx;
  const media = window.MeetPointMedia;
  let selectedDate = getState().activities.filter(a => a.status === 'completed').sort((a, b) => b.date.localeCompare(a.date))[0]?.date || M.dateKey();
  let month = selectedDate.slice(0, 7);
  let focusedDate = selectedDate;
  function calendarMove(value, key) {
    const [year, mon, day] = value.split('-').map(Number);
    const date = new Date(year, mon - 1, day, 12);
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (key in steps) date.setDate(day + steps[key]);
    else if (key === 'Home') date.setDate(day - (date.getDay() + 6) % 7);
    else if (key === 'End') date.setDate(day + 6 - (date.getDay() + 6) % 7);
    else if (key === 'PageUp' || key === 'PageDown') {
      const target = mon - 1 + (key === 'PageUp' ? -1 : 1);
      date.setFullYear(year, target, Math.min(day, new Date(year, target + 1, 0).getDate()));
    } else return null;
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  let busy = false;
  let pendingPhotos = [];
  let slideshowTimer;
  let session = null;
  const journalTabs = ['photo', 'comment', 'diary'];
  function rememberJournal() {
    if (!session) return;
    session.scroll[session.tab] = document.getElementById('modal').scrollTop;
    for (const type of ['diary', 'comment']) {
      const input = document.querySelector(`#${type}-form textarea`);
      if (input) session.drafts[type] = input.value;
    }
  }
  function hasJournalChanges() {
    rememberJournal();
    if (!session) return false;
    const original = session.diary?.text || '';
    return pendingPhotos.length > 0 || (session.drafts.diary !== undefined && session.drafts.diary !== original) || !!session.drafts.comment?.trim();
  }
  function beforeClose() {
    if (!session) return true;
    if (busy) { toast('正在保存，请稍候再关闭'); return false; }
    return !hasJournalChanges() || confirm('还有未保存的内容。确定放弃这些修改并关闭手账吗？');
  }
  function refreshJournal() {
    rememberJournal();
    open(session.id, true);
  }
  function setJournalBusy(saving) {
    const dialog = document.getElementById('modal');
    if (!dialog.classList.contains('journal-modal')) return;
    dialog.setAttribute('aria-busy', String(saving));
    for (const form of dialog.querySelectorAll('.journal-section form')) for (const control of form.elements) {
      if (saving) {
        if (!('journalDisabled' in control.dataset)) control.dataset.journalDisabled = String(control.disabled);
        control.disabled = true;
      } else if ('journalDisabled' in control.dataset) {
        control.disabled = control.dataset.journalDisabled === 'true';
        delete control.dataset.journalDisabled;
      }
    }
  }
  function decorateJournal(locked) {
    const dialog = document.getElementById('modal');
    const detail = dialog.querySelector('.journal-detail');
    if (isShared(active())) {
      const identity = document.createElement('span');
      identity.className = 'journal-current-author';
      identity.textContent = `我的身份：${name(active(), viewer())}`;
      detail.querySelector('.journal-identity-row label').replaceWith(identity);
    }
    const tabs = document.createElement('nav');
    tabs.className = 'journal-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', '手账内容');
    const labels = ['照片', '留言', '私密日记'];
    tabs.innerHTML = journalTabs.map((type, i) => `<button type="button" id="journal-tab-${type}" role="tab" aria-controls="journal-panel-${type}" aria-selected="${session.tab === type}" tabindex="${session.tab === type ? 0 : -1}" data-action="journal-tab" data-value="${type}">${labels[i]}</button>`).join('');
    detail.querySelector('.journal-section').before(tabs);
    detail.querySelectorAll('.journal-section').forEach((section, i) => {
      const type = journalTabs[i];
      section.id = `journal-panel-${type}`;
      section.setAttribute('role', 'tabpanel');
      section.setAttribute('aria-labelledby', `journal-tab-${type}`);
      section.hidden = session.tab !== type;
      section.querySelector('h3').textContent = labels[i];
      const form = section.querySelector('form');
      if (!form || locked) return;
      form.hidden = !session.editing[type];
      const input = form.querySelector('textarea');
      if (input && session.drafts[type] !== undefined) input.value = session.drafts[type];
      const edit = document.createElement('button');
      edit.className = 'button light journal-edit';
      edit.dataset.action = session.editing[type] ? 'journal-edit-cancel' : 'journal-edit';
      edit.dataset.value = type;
      edit.textContent = session.editing[type] ? '收起编辑（保留草稿）' : ['添加照片', '写留言', '编辑我的日记'][i];
      form.before(edit);
    });
    tabs.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const index = journalTabs.indexOf(session.tab);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (index + (event.key === 'ArrowRight' ? 1 : -1) + 3) % 3;
      actions['journal-tab'](journalTabs[next]);
    };
    renderPendingPhotos();
    setJournalBusy(busy);
    requestAnimationFrame(() => {
      dialog.scrollTop = session?.scroll[session.tab] || 0;
      dialog.querySelector(`#journal-tab-${session?.tab}`)?.focus({ preventScroll: true });
    });
  }
  const months = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  const name = (a, id) => a.members.find(m => m.id === id)?.name || a.formerMembers?.[id] || '原活动成员';
  const ownId = a => getState().identities[a.id] || a.hostId;
  const allowed = a => M.access(a, ownId(a)).allowed;
  const photoKey = file => `${file.name}|${file.size}|${file.lastModified}`;
  function clearPendingPhotos() {
    pendingPhotos.forEach(photo => URL.revokeObjectURL(photo.url));
    pendingPhotos = [];
  }
  function renderPendingPhotos(message = null) {
    const form = document.getElementById('photo-form');
    if (!form) return;
    const grid = form.querySelector('[data-photo-preview]');
    const count = form.querySelector('[data-photo-preview-count]');
    const slots = form.querySelector('[data-photo-preview-slots]');
    const button = form.querySelector('button[type="submit"]');
    const activityId = form.closest('[data-journal-id]')?.dataset.journalId;
    const activity = getState().activities.find(item => item.id === activityId);
    grid.hidden = pendingPhotos.length === 0;
    grid.innerHTML = pendingPhotos.map(photo => `<figure class="pending-photo"><img src="${esc(photo.url)}" alt="待保存：${esc(photo.file.name)}"><button type="button" class="pending-photo-remove" data-action="photo-pending-remove" data-value="${photo.id}" aria-label="移除待保存照片：${esc(photo.file.name)}">${icon('close')}</button><figcaption title="${esc(photo.file.name)}">${esc(photo.file.name)}</figcaption></figure>`).join('');
    count.textContent = pendingPhotos.length ? `已选择 ${pendingPhotos.length} 张，保存前可继续添加` : '尚未选择照片';
    if (activity) slots.textContent = `本场还可继续选择 ${Math.max(0, 12 - activity.journal.photos.length - pendingPhotos.length)} 张`;
    button.disabled = busy || pendingPhotos.length === 0;
    if (message !== null) form.querySelector('#photo-progress').textContent = message;
  }
  function appendPendingPhotos(files, activity) {
    const types = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const keys = new Set(pendingPhotos.map(photo => photo.key));
    const skipped = { duplicate: 0, type: 0, size: 0, limit: 0 };
    let added = 0;
    for (const file of files) {
      const key = photoKey(file);
      if (!types.has(file.type)) { skipped.type++; continue; }
      if (file.size > 8 * 1024 * 1024) { skipped.size++; continue; }
      if (keys.has(key)) { skipped.duplicate++; continue; }
      if (activity.journal.photos.length + pendingPhotos.length >= 12) { skipped.limit++; continue; }
      pendingPhotos.push({ id: M.uid(), file, key, url: URL.createObjectURL(file) });
      keys.add(key);
      added++;
    }
    const notes = [];
    if (added) notes.push(`已添加 ${added} 张`);
    if (skipped.duplicate) notes.push(`跳过 ${skipped.duplicate} 张重复照片`);
    if (skipped.type) notes.push(`${skipped.type} 张格式不支持`);
    if (skipped.size) notes.push(`${skipped.size} 张超过 8 MB`);
    if (skipped.limit) notes.push(`${skipped.limit} 张超过剩余名额`);
    renderPendingPhotos(notes.length ? `${notes.join('；')}。` : '没有可添加的照片。');
  }
  async function hydrate() {
    media.hydrate();
    const grid = document.querySelector('.calendar-grid');
    if (grid) grid.onkeydown = event => {
      const cell = event.target.closest('.calendar-day');
      if (!cell) return;
      const next = calendarMove(cell.dataset.value, event.key);
      if (!next || !M.validDate(next)) return;
      event.preventDefault();
      focusedDate = next;
      month = next.slice(0, 7);
      const scroll = window.scrollY;
      render();
      window.scrollTo(0, scroll);
      const target = document.querySelector(`.calendar-day[data-value="${next}"]`);
      target?.focus({ preventScroll: true });
      const rect = target?.getBoundingClientRect();
      const headerBottom = document.querySelector('.site-header')?.getBoundingClientRect().bottom || 0;
      if (rect && (rect.top < headerBottom || rect.bottom > innerHeight)) target.scrollIntoView({ block: 'nearest' });
    };
    clearInterval(slideshowTimer);
    const slideshows = [...document.querySelectorAll('[data-journal-slideshow]')];
    const advance = (holder, step) => {
      const images = [...holder.querySelectorAll('.journal-slide')];
      const index = (Number(holder.dataset.index || 0) + step + images.length) % images.length;
      holder.dataset.index = index;
      holder.dataset.lastChange = Date.now();
      images.forEach((image, i) => { image.hidden = i !== index; image.classList.remove('slide-initially-hidden'); });
      holder.querySelector('.journal-slide-count').textContent = `${index + 1} / ${images.length}`;
    };
    slideshows.forEach(holder => {
      holder.querySelector('[data-slide-prev]').onclick = () => advance(holder, -1);
      holder.querySelector('[data-slide-next]').onclick = () => advance(holder, 1);
      let start = null;
      holder.onpointerdown = event => {
        if (event.pointerType !== 'touch' || event.target.closest('button')) return;
        start = { x: event.clientX, y: event.clientY, id: event.pointerId };
        holder.setPointerCapture(event.pointerId);
      };
      holder.onpointerup = event => {
        if (!start || event.pointerId !== start.id) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        start = null;
        if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) advance(holder, dx < 0 ? 1 : -1);
      };
      holder.onpointercancel = () => { start = null; };
    });
    if (slideshows.length) slideshowTimer = setInterval(() => {
      if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      for (const holder of slideshows) if (holder.isConnected && !holder.matches(':focus-within') && !(matchMedia('(hover: hover)').matches && holder.matches(':hover')) && Date.now() - Number(holder.dataset.lastChange || 0) >= 4000) advance(holder, 1);
    }, 4000);
    const remoteImages = [...document.querySelectorAll('img[data-remote-photo]')];
    let nextImage = 0;
    const loadRemote = async () => { while (nextImage < remoteImages.length) {
      const img = remoteImages[nextImage++];
      img.loading = 'lazy'; img.decoding = 'async';
      try {
        const source = await sharedPhotoUrl(img.dataset.remotePhoto, img.dataset.photo);
        if (img.isConnected) { img.src = source; img.classList.remove('photo-loading'); }
      } catch { if (img.isConnected) { img.alt = '照片暂时无法读取'; img.classList.add('photo-missing'); } }
    } };
    await Promise.all(Array.from({ length: Math.min(3, remoteImages.length) }, loadRemote));
  }
  const dateLabel = value => `${Number(value.slice(5, 7))} 月 ${Number(value.slice(8))} 日`;
  const timeLabel = value => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
  const onDate = value => visibleActivities().filter(a => a.date === value).sort((a, b) => a.time.localeCompare(b.time));
  function cover(a, className = '', first = a.journal.photos[0]) {
    return first ? `<img class="photo-loading ${className}" data-photo="${esc(first.id)}" ${isShared(a) ? `data-remote-photo="${a.id}"` : ''} alt="${esc(a.title)}的聚会照片">` : `<img class="${className}" src="./assets/${['autumn', 'cafe', 'lake'].includes(a.journal.cover) ? a.journal.cover : 'autumn'}.svg" alt="${esc(a.title)}的手绘封面（示例插画）">`;
  }
  function preview(a) {
    if (a.journal.photos.length < 2) return cover(a);
    return `<div class="journal-slideshow" data-journal-slideshow data-index="0" aria-label="聚会照片轮播"><div class="journal-slide-stage">${a.journal.photos.map((photo, i) => cover(a, `journal-slide${i ? ' slide-initially-hidden' : ''}`, photo)).join('')}</div><button type="button" class="journal-slide-arrow" data-slide-prev aria-label="上一张照片">${icon('arrow')}</button><span class="journal-slide-count">1 / ${a.journal.photos.length}</span><button type="button" class="journal-slide-arrow" data-slide-next aria-label="下一张照片">${icon('arrow')}</button></div>`;
  }
  function page() {
    const [year, mon] = month.split('-').map(Number);
    const firstWeekday = (new Date(year, mon - 1, 1).getDay() + 6) % 7;
    const dayCount = new Date(year, mon, 0).getDate();
    const totalCells = Math.ceil((firstWeekday + dayCount) / 7) * 7;
    const all = visibleActivities();
    const monthly = all.filter(a => a.date.startsWith(month) && a.status !== 'cancelled');
    const completed = all.filter(a => a.status === 'completed');
    const selected = onDate(selectedDate);
    const tabDate = focusedDate.startsWith(month) ? focusedDate : month + '-01';
    const dayList = `<section class="calendar-selected-day" aria-labelledby="calendar-selected-title"><div class="section-heading"><h3 id="calendar-selected-title" tabindex="-1">${dateLabel(selectedDate)}的相聚</h3><span>${selected.length} 场</span></div>${selected.length ? `<div class="calendar-day-activities">${selected.map(a => `<article class="calendar-activity"><div><time>${esc(a.time)}</time><h4>${esc(a.title)}</h4><p>${esc(statusText(a))} · ${a.members.length} 人同行</p></div><button class="button light" data-action="open-journal" data-value="${a.id}" ${allowed(a) ? '' : 'disabled'} aria-label="查看${esc(a.title)}的手账">查看手账 ${icon('arrow')}</button></article>`).join('')}</div>` : '<p class="journal-empty-text">这一天还没有聚会安排。</p><button class="button light" data-action="create-on-date">在这天约一次</button>'}</section>`;
    const selectedDay = `<div class="day-heading"><span class="day-kicker">这一天</span><h2>${dateLabel(selectedDate)}</h2><span class="small-postmark">${selected.length} 场相聚</span></div>${selected.length ? selected.map((a, i) => `<article class="day-entry"><div class="inline"><span class="entry-time">${esc(a.time)}</span><span class="status">${allowed(a) ? statusText(a) : '当前身份已过恢复期'}</span></div><h3>${esc(a.title)}</h3>${allowed(a) ? `${i === 0 ? `<div class="mini-polaroid">${preview(a)}<small>${a.journal.photos.length ? '这一刻，被好好留下了。' : '手绘封面 · 期待你的真实照片'}</small></div>` : ''}<div class="day-members">${a.members.map((m, n) => avatar(m, n, true)).join('')}<span>${a.members.length} 人同行</span></div><p>${esc(a.journal.feelings[0]?.text || '还没有写下这一天。拍一张照片，或者留下一句感受吧。')}</p>` : '<p>只限制该身份访问未完成活动，不会删除其他伙伴的记录。</p>'}<button class="button light full" data-action="open-journal" data-value="${a.id}" ${allowed(a) ? '' : 'disabled'}>翻开这一天 ${icon('arrow')}</button></article>`).join('') : `<div class="blank-day"><span class="handwritten">空白的一页，<br>留给下一次见面。</span><p>这一天还没有聚会安排。</p><button class="button light" data-action="create-on-date">${icon('plus')} 在这天约一次</button></div>`}`;
    return `<section class="journal-hero"><div class="hero-copy"><span class="journal-label">相聚日历</span><h1>把相聚，<span class="journal-title-line">留在日历里<i>。</i></span></h1><p>把一起走过的路、吃过的饭、说过的话，慢慢收进只属于我们的相聚手账。</p><div class="hero-actions"><button class="button primary" data-action="create">${icon('plus')} 约一次见面</button><span class="handwritten">好久不见，不如见面。</span></div></div><aside class="journal-hero-day">${selectedDay}</aside></section>
      <section class="journal-summary"><span><b>${completed.length.toString().padStart(2, '0')}</b> 场已确定的相聚</span><i></i><span><b>${all.reduce((n, a) => n + a.journal.photos.length, 0).toString().padStart(2, '0')}</b> 张珍藏照片</span><i></i><span><b>${all.reduce((n, a) => n + a.journal.feelings.length, 0).toString().padStart(2, '0')}</b> 段心情记录</span><span class="summary-note">每一次见面，都值得被记住。</span></section>
      <div class="calendar-layout"><section class="calendar-paper"><div class="calendar-heading"><div><span class="calendar-year">${months[mon - 1]} / ${year}</span><h2>${String(mon).padStart(2, '0')}<span>月 · 相聚日历</span></h2></div><div class="month-actions"><button class="icon-button" data-action="month-prev" aria-label="上个月">←</button><button class="text-button" data-action="month-today">今天</button><button class="icon-button" data-action="month-next" aria-label="下个月">→</button><label class="sr-only" for="calendar-month">跳转月份</label><input id="calendar-month" type="month" value="${month}" aria-label="跳转月份"></div></div>
      <div class="calendar-week" aria-hidden="true">${['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((d, i) => `<span>${d}<small>${['一', '二', '三', '四', '五', '六', '日'][i]}</small></span>`).join('')}</div><p id="calendar-keyboard-help" class="sr-only">方向键移动日期，Home 和 End 移动到周首周末，PageUp 和 PageDown 切换月份，回车或空格选择日期。</p><div class="calendar-grid" role="grid" aria-colcount="7" aria-rowcount="${totalCells / 7}" aria-describedby="calendar-keyboard-help" aria-label="${year}年${mon}月聚会日历">${Array.from({ length: totalCells }, (_, index) => {
        const day = index - firstWeekday + 1;
        const rowStart = index % 7 === 0 ? '<div class="calendar-row" role="row">' : '';
        const rowEnd = index % 7 === 6 ? '</div>' : '';
        if (day < 1 || day > dayCount) return `${rowStart}<div class="calendar-blank" role="gridcell" aria-disabled="true"></div>${rowEnd}`;
        const value = `${month}-${String(day).padStart(2, '0')}`, entries = onDate(value), first = entries.find(a => a.status !== 'cancelled') || entries[0];
        const eventTags = entries.slice(0, 2).map((entry, tagIndex) => `<span class="calendar-event event-${entry.status} ${tagIndex % 2 ? 'tilt-right' : 'tilt-left'}">${esc(entry.title)}</span>`).join('');
        return `${rowStart}<button class="calendar-day ${selectedDate === value ? 'selected' : ''} ${value === M.dateKey() ? 'today' : ''} ${entries.length ? 'has-event' : ''}" role="gridcell" tabindex="${tabDate === value ? 0 : -1}" aria-rowindex="${Math.floor(index / 7) + 1}" aria-colindex="${index % 7 + 1}" aria-selected="${selectedDate === value}" ${value === M.dateKey() ? 'aria-current="date"' : ''} data-action="calendar-date" data-value="${value}" aria-label="${year}年${dateLabel(value)}，星期${['一','二','三','四','五','六','日'][index % 7]}，${entries.length}场聚会"><span class="day-number">${day}</span>${value === M.dateKey() ? '<small class="today-word">今</small>' : ''}${first ? `${allowed(first) ? `<span class="calendar-cover">${cover(first)}${first.journal.photos.length ? '<small>照片</small>' : '<small>插画</small>'}</span>` : ''}${eventTags}<span class="day-detail">${first.status === 'completed' ? '留下了回忆' : statusText(first)}${entries.length > 2 ? ` · +${entries.length - 2}` : ''}</span>${allowed(first) && first.journal.photos.length ? '<span class="day-photo-mark">▧</span>' : ''}` : ''}</button>${rowEnd}`;
      }).join('')}</div><div class="calendar-legend"><span><i></i> 有约的日子</span><span><i></i> 正在翻阅</span><span>本月 ${monthly.length} 场相聚 · 点击日期翻开回忆</span></div>${dayList}</section>
      <aside class="day-paper day-paper-illustration"><img src="./assets/calendar-companion.png" alt="手绘人物陪伴日历中的相聚时刻"><p>把下一次见面，留在日历里。</p></aside></div>
      <section class="memory-shelf"><div class="section-heading"><div><span class="eyebrow">LITTLE MOMENTS, LONG MEMORIES</span><h2>那些想再翻一遍的日子</h2></div><button class="text-button" data-action="view" data-value="overview">所有活动 ${icon('arrow')}</button></div><div class="memory-strip">${completed.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3).map(a => `<button class="memory-card" data-action="open-journal" data-value="${a.id}"><span class="paper-tape"></span>${cover(a)}<span class="memory-date">${esc(a.date.replaceAll('-', '.'))} ${a.isExample ? ' / 示例手账' : ''}</span><strong>${esc(a.title)}</strong><span>${a.members.length} 位伙伴 · ${a.journal.photos.length} 张照片 · ${a.journal.comments.length} 条留言</span></button>`).join('') || '<p class="empty-memories">确定集合点后，这场相聚就会出现在这里。</p>'}</div></section><p class="journal-storage-note">多人活动的照片与手账保存在服务器；标为本机示例的历史记录仍保存在当前浏览器。</p>`;
  }
  function publicMessages(a, locked, current) {
    const messages = [...a.journal.feelings.map(item => ({ ...item, createdAt: item.updatedAt, legacy: true })), ...a.journal.comments].sort((a,b) => a.createdAt-b.createdAt);
    return `<section class="journal-section"><div class="section-heading"><h3>留言</h3><span>${messages.length} 条 · 活动成员可见</span></div><div class="journal-comments">${messages.map(c => `<article class="journal-comment">${avatar({ name: name(a, c.memberId) }, Math.max(0, a.members.findIndex(m => m.id === c.memberId)), true)}<div><header><strong>${esc(name(a, c.memberId))}</strong><time>${timeLabel(c.createdAt)}</time></header>${c.legacy ? '<small class="journal-legacy-label">原公开感受</small>' : ''}<p>${esc(c.text)}</p>${!c.legacy && c.memberId === current && !locked ? `<button class="text-button muted" data-action="comment-delete" data-value="${c.id}">删除我的留言</button>` : ''}</div></article>`).join('') || '<p class="journal-empty-text">给一起见面的伙伴留句话吧。</p>'}</div>${!locked ? '<form id="comment-form"><label>公开留言<textarea name="text" rows="3" maxlength="1000" required placeholder="写下这次相聚的感受，或对伙伴说的话……"></textarea></label><button type="submit" class="button primary">发布留言</button></form>' : ''}</section>`;
  }
  function privateDiary(a, locked) {
    let content;
    if (!isShared(a)) content = '<p class="journal-empty-text">本机示例不保存私密日记。创建或加入共享活动后，可以写下仅自己可见的记录。</p>';
    else if (session.diaryLoading) content = '<p class="journal-empty-text" role="status">正在读取你的日记…</p>';
    else if (session.diaryError) content = `<p class="journal-empty-text" role="alert">${esc(session.diaryError)}</p><button class="button light" data-action="journal-diary-retry">重新读取</button>`;
    else content = `<div class="private-diary-text">${session.diary?.text ? `<p>${esc(session.diary.text)}</p><small>更新于 ${timeLabel(session.diary.updatedAt)}</small>` : '<p class="journal-empty-text">这一页留给自己，记下不必分享的心情。</p>'}</div>${!locked ? `<form id="diary-form"><label>我的私密日记<textarea name="text" rows="6" maxlength="2000" placeholder="只写给自己看……">${esc(session.diary?.text || '')}</textarea></label><p class="panel-tip">最多 2000 字。清空后保存可删除正文。</p><button type="submit" class="button primary">保存日记</button></form>` : ''}`;
    return `<section class="journal-section"><div class="section-heading"><h3>私密日记</h3><span class="journal-private-label">${icon('lock')} 仅自己可见</span></div>${content}</section>`;
  }
  async function loadPrivateDiary() {
    const target = session;
    if (!target || target.diaryLoading || !isShared(active())) return;
    target.diaryLoading = true; target.diaryError = null;
    if (target.tab === 'diary') refreshJournal();
    try { const diary = await ctx.getPrivateDiary(target.id); if (checkJournalIdentity() && session === target) target.diary = diary; }
    catch (error) { if (checkJournalIdentity() && session === target) target.diaryError = error.message; }
    finally { if (session === target) { target.diaryLoading = false; if (target.tab === 'diary') refreshJournal(); } }
  }
  function open(id = active().id, preserve = false) {
    const a = visibleActivities().find(a => a.id === id);
    if (!a || !allowed(a)) return toast('该身份已超过未完成活动的恢复期限');
    if (!preserve) {
      if (session && !beforeClose()) return;
      clearPendingPhotos();
      session = { id, identity: ctx.getJournalIdentity?.(id), tab: 'photo', editing: {}, drafts: {}, scroll: {}, origin: ctx.captureLocation?.() };
      activate(a.id, ctx.currentView?.() || 'calendar');
    }
    const current = viewer();
    const locked = a.status === 'cancelled' || !ctx.canWrite(a), location = a.candidates.find(p => p.id === a.winningCandidateId)?.name || '地点还在商量中';
    openModal('这一页，属于我们', `<article class="journal-detail" data-journal-id="${a.id}"><div class="journal-detail-head"><span class="eyebrow">${esc(a.date.replaceAll('-', '.'))} / ${esc(a.time)} ${a.isExample ? '· 示例活动' : ''}</span><h2>${esc(a.title)}</h2><p>${icon('pin')} ${esc(location)} <span class="status">${statusText(a)}</span></p></div>
      <div class="journal-participants"><span>这天的伙伴</span><div>${a.members.map((m, i) => `<span>${avatar(m, i, true)}${esc(m.name)}</span>`).join('')}</div></div>
      <div class="journal-identity-row"><label>以谁的身份记录<select id="journal-identity" aria-label="切换手账成员" ${isShared(a) ? 'disabled' : ''}>${(isShared(a) ? a.members.filter(m => m.id === current) : a.members).map(m => `<option value="${m.id}" ${m.id === current ? 'selected' : ''}>${esc(m.name)}${m.id === a.hostId ? ' · 发起者' : ''}</option>`).join('')}</select></label><button class="text-button" data-action="journal-planning" data-value="${a.id}">查看活动与推荐 ${icon('arrow')}</button></div>
      ${a.status === 'cancelled' ? '<div class="notice">已取消的活动只保留记录，不能新增照片或留言。</div>' : !ctx.canWrite(a) ? '<div class="notice">此手账仅供查看。</div>' : ''}
      <section class="journal-section"><div class="section-heading"><h3>01 / 把这一刻留下</h3><span>${a.journal.photos.length} / 12 张</span></div>${a.journal.photos.length ? `<div class="journal-gallery">${a.journal.photos.map(p => `<figure class="journal-photo"><button class="photo-open" data-action="photo-open" data-value="${p.id}" aria-label="放大查看${esc(p.name)}"><img data-photo="${p.id}" ${isShared(a) ? `data-remote-photo="${a.id}"` : ''} alt="${esc(p.name)}" class="photo-loading"></button><figcaption>${esc(name(a, p.memberId))}<span>${esc(p.name)}</span></figcaption>${p.memberId === current && !locked ? `<button class="text-button danger" data-action="photo-delete" data-value="${p.id}">删除照片</button>` : ''}</figure>`).join('')}</div>` : '<div class="photo-empty"><span>▧</span><p>还没有照片。把今天的光线、笑脸和小确幸，贴在这里。</p></div>'}
      ${!locked ? `<form id="photo-form" class="photo-upload"><label>添加聚会照片<input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple></label><div class="pending-photo-summary"><span data-photo-preview-count>尚未选择照片</span><small data-photo-preview-slots>本场还可继续选择 ${12 - a.journal.photos.length} 张</small></div><div class="pending-photo-grid" data-photo-preview hidden></div><p class="panel-tip">JPG / PNG / WebP，每张不超过 8 MB。保存时自动压缩，每场最多 12 张；${isShared(a) ? '上传后供活动成员查看。' : '本机示例仅存于当前浏览器。'}</p><button type="submit" class="button light" disabled>＋ 保存选中的照片</button><span id="photo-progress" role="status" aria-live="polite"></span></form>` : ''}</section>
      ${publicMessages(a, locked, current)}${privateDiary(a, locked)}</article>`, true);
    document.getElementById('modal').classList.add('journal-modal');
    decorateJournal(locked);
    hydrate();
  }
  async function submit(form) {
    if (!['photo-form', 'diary-form', 'comment-form'].includes(form.getAttribute('id'))) return false;
    const activityId = form.closest('[data-journal-id]').dataset.journalId, actorId = viewer();
    const data = new FormData(form);
    if (busy) return true;
    rememberJournal();
    let stored = [];
    try {
      busy = true;
      setJournalBusy(true);
      const getLatest = () => getState().activities.find(a => a.id === activityId);
      if (form.getAttribute('id') === 'photo-form') {
        const files = pendingPhotos.map(photo => photo.file);
        if (!files.length) throw new Error('请选择至少一张照片');
        if (getLatest().journal.photos.length + files.length > 12) throw new Error('每场聚会最多保留 12 张照片');
        form.querySelector('button[type="submit"]').disabled = true;
        const prepared = [];
        for (let i = 0; i < files.length; i++) {
          const progress = document.getElementById('photo-progress'); if (progress) progress.textContent = `正在处理 ${i + 1} / ${files.length} 张…`;
          try { prepared.push(await media.prepare(files[i])); }
          catch (error) { throw new Error(`${files[i].name}：${error.message}`); }
        }
        if (isShared(getLatest())) {
          for (let i = 0; i < prepared.length; i++) {
            await uploadSharedPhoto(prepared[i]);
            const saved = pendingPhotos.find(photo => photo.key === photoKey(files[i]));
            if (saved) { URL.revokeObjectURL(saved.url); pendingPhotos = pendingPhotos.filter(photo => photo.id !== saved.id); }
          }
        } else {
          M.act(getLatest(), actorId, 'photos', { photos: prepared });
          for (const p of prepared) { await media.put(p); stored.push(p.id); }
          replace(M.act(getLatest(), actorId, 'photos', { photos: prepared }));
          stored = [];
        }
      } else if (form.id === 'diary-form') {
        const diary = await ctx.savePrivateDiary(activityId, data.get('text'));
        if (!checkJournalIdentity()) return true;
        session.diary = diary;
      }
      else await perform('comment', { text: data.get('text') });
      const type = form.id.replace('-form', '');
      session.editing[type] = false;
      delete session.drafts[type];
      if (type === 'photo') clearPendingPhotos();
      render(); open(activityId, true); toast(type === 'photo' ? '照片已保存' : type === 'diary' ? '私密日记已保存' : '留言已发布');
    } catch (error) {
      await Promise.allSettled(stored.map(id => media.remove(id)));
      if (!checkJournalIdentity()) return true;
      toast(error.message);
      const button = form.querySelector('button[type="submit"]'); if (button) button.disabled = false;
      const progress = document.getElementById('photo-progress'); if (progress) progress.textContent = '未保存，请检查后重试。';
      if (form.getAttribute('id') === 'photo-form') renderPendingPhotos('未保存，请检查后重试。');
    } finally {
      busy = false;
      setJournalBusy(false);
      if (form.getAttribute('id') === 'photo-form') renderPendingPhotos();
    }
    return true;
  }
  function shift(delta) {
    const [y, m] = month.split('-').map(Number), d = new Date(y, m - 1 + delta, 1);
    month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    selectedDate = focusedDate = month + '-01'; render();
    document.querySelector(`[data-action="month-${delta < 0 ? 'prev' : 'next'}"]`)?.focus({ preventScroll: true });
  }
  function setDate(value) { if (M.validDate(value)) { selectedDate = focusedDate = value; month = value.slice(0, 7); } }
  function revealSelectedDay() {
    requestAnimationFrame(() => {
      document.getElementById('calendar-selected-title')?.focus({ preventScroll: true });
      document.querySelector('.calendar-selected-day')?.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center'
      });
    });
  }
  const actions = {
    'journal-tab': value => { if (!session || !journalTabs.includes(value) || value === session.tab) return; rememberJournal(); session.tab = value; if (value === 'diary' && session.diary === undefined && !session.diaryError && isShared(active())) { loadPrivateDiary(); return; } open(session.id, true); },
    'journal-diary-retry': loadPrivateDiary,
    'journal-edit': value => { if (!session || !journalTabs.includes(value)) return; session.editing[value] = true; refreshJournal(); requestAnimationFrame(() => document.querySelector(`#${value}-form textarea,#${value}-form input`)?.focus()); },
    'journal-edit-cancel': value => { if (!session) return; session.editing[value] = false; refreshJournal(); },
    'journal-photo-close': () => document.getElementById('journal-photo-dialog')?.close(),
    'calendar-date': value => { setDate(value); render(); revealSelectedDay(); },
    'month-prev': () => shift(-1), 'month-next': () => shift(1),
    'month-today': () => { setDate(M.dateKey()); render(); document.querySelector('[data-action="month-today"]')?.focus({ preventScroll: true }); },
    'create-on-date': () => create(selectedDate),
    'open-journal': id => open(id),
    'journal-planning': id => { if (!beforeClose()) return; session.origin = null; document.getElementById('modal').close(); afterClose(); document.body.classList.remove('modal-open'); activate(id, 'recommend'); render(); },
    'photo-pending-remove': id => {
      const photo = pendingPhotos.find(item => item.id === id);
      if (!photo) return;
      URL.revokeObjectURL(photo.url);
      pendingPhotos = pendingPhotos.filter(item => item.id !== id);
      renderPendingPhotos(`已移除“${photo.file.name}”。`);
    },
    'comment-delete': async id => { await perform('delete-comment', { id }); refreshJournal(); render(); },
    'photo-delete': async id => {
      if (!confirm('删除这张自己上传的照片？此操作无法撤销。')) return;
      const shared = isShared(active());
      await perform('delete-photo', { id });
      if (!shared) await media.remove(id);
      else forgetSharedPhoto(id);
      refreshJournal(); render();
    },
    'photo-open': async id => {
      const p = active().journal.photos.find(p => p.id === id);
      if (!p || !allowed(active())) return;
      const openingSession = session;
      rememberJournal();
      const source = isShared(active()) ? await sharedPhotoUrl(active().id, id) : await media.url(id);
      if (!session || session !== openingSession) return;
      if (!source) return toast('这张照片的文件已不存在');
      if (!session || !document.getElementById('modal').open || document.getElementById('journal-photo-dialog')) return;
      const trigger = document.activeElement, lightbox = document.createElement('dialog');
      lightbox.id = 'journal-photo-dialog'; lightbox.className = 'journal-photo-dialog';
      lightbox.setAttribute('aria-label', '照片大图');
      lightbox.innerHTML = `<button class="icon-button" data-action="journal-photo-close" aria-label="关闭大图">${icon('close')}</button><img src="${esc(source)}" alt="${esc(p.name)}"><p>${esc(p.name)} · ${esc(name(active(), p.memberId))}</p>`;
      lightbox.addEventListener('close', () => { lightbox.remove(); if (trigger?.isConnected) trigger.focus({ preventScroll: true }); });
      document.body.append(lightbox); lightbox.showModal();
    }
  };
  async function change(target) {
    if (target.matches('#photo-form input[name="photos"]')) {
      const activityId = target.closest('[data-journal-id]')?.dataset.journalId;
      const activity = getState().activities.find(item => item.id === activityId);
      if (activity) appendPendingPhotos([...target.files], activity);
      target.value = '';
    }
    if (target.id === 'calendar-month' && /^\d{4}-\d{2}$/.test(target.value)) { setDate(target.value + '-01'); render(); document.getElementById('calendar-month')?.focus({ preventScroll: true }); }
    if (target.id === 'journal-identity' && !isShared(active())) {
      if (!beforeClose()) { target.value = viewer(); return; }
      getState().identities[active().id] = target.value; ctx.save(); open();
    }
  }
  function afterClose() {
    if (!session) return;
    const origin = session.origin;
    session = null; clearPendingPhotos();
    document.getElementById('journal-photo-dialog')?.close();
    if (origin) ctx.restoreLocation?.(origin);
  }
  function checkJournalIdentity() {
    if (!session || session.identity === ctx.getJournalIdentity?.(session.id)) return !!session;
    session.origin = null;
    document.getElementById('modal').close(); afterClose();
    document.body.classList.remove('modal-open');
    return false;
  }
  window.addEventListener('storage', () => queueMicrotask(checkJournalIdentity));
  document.getElementById('modal').addEventListener('close', () => { if (!document.getElementById('modal').open) afterClose(); });
  window.addEventListener('beforeunload', event => { if (checkJournalIdentity() && hasJournalChanges()) { event.preventDefault(); event.returnValue = ''; } });
  return { page, open, submit, actions, change, setDate, hydrate, beforeClose, afterClose, checkIdentity: checkJournalIdentity };
};
