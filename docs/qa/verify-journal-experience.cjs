// Run with Playwright available in NODE_PATH and the local server on port 3100.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const M = require('../../core');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    for (const width of [320, 390, 1440]) for (const scenario of ['empty', 'long-title', 'multiple']) {
      const activity = M.seedMemories()[0];
      activity.date = M.dateKey();
      activity.title = '周末一起探访城市里那些想再去一次的小店与街角';
      if (scenario === 'empty') activity.date = '2020-01-01';
      const activities = [activity];
      if (scenario === 'multiple') for (let i = 1; i < 3; i++) activities.push({ ...structuredClone(activity), id: M.uid(), title: `当天第 ${i + 1} 场活动` });
      const state = { version: 2, activities, activeId: activity.id, identities: Object.fromEntries(activities.map(a => [a.id, a.hostId])), feedback: [] };
      const context = await browser.newContext({ viewport: { width, height: width === 320 ? 700 : width === 390 ? 844 : 900 }, reducedMotion: 'reduce', colorScheme: process.env.UI_THEME === 'dark' ? 'dark' : 'light' });
      const page = await context.newPage();
      await page.goto('http://127.0.0.1:3100/index.html', { waitUntil: 'networkidle' });
      await page.locator('[data-action="browse"]').evaluate(el => el.click());
      await page.locator('.workspace-main').waitFor();
      await page.evaluate(state => {
        const esc = value => { const el = document.createElement('span'); el.textContent = String(value); return el.innerHTML; };
        let journal;
        const render = () => { document.querySelector('.workspace-main').innerHTML = journal.page(); journal.hydrate(); };
        journal = window.createMeetPointJournal({ M: window.MeetPoint, esc,
          icon: () => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>',
          avatar: member => `<span class="avatar small">${esc(member.name.slice(0, 1))}</span>`,
          getState: () => state, visibleActivities: () => state.activities, active: () => state.activities[0],
          viewer: () => state.activities[0].hostId, isShared: () => false, render,
          statusText: activity => activity.status === 'completed' ? '已留下回忆' : '正在收集需求' });
        journal.setDate(window.MeetPoint.dateKey());
        render();
        window.journalQA = journal;
        window.renderJournalQA = render;
        document.querySelector('.workspace-main').addEventListener('click', event => {
          const button = event.target.closest('[data-action]');
          if (!button || !journal.actions[button.dataset.action]) return;
          event.stopPropagation();
          journal.actions[button.dataset.action](button.dataset.value);
        });
      }, state);
      await page.evaluate(() => scrollTo(0, 0));
      const result = await page.evaluate(() => {
        const card = document.querySelector('.journal-hero-day'), calendar = document.querySelector('.calendar-heading');
        const action = card.querySelector('.day-entry>.button,.blank-day>.button');
        const a = action.getBoundingClientRect(), c = card.getBoundingClientRect();
        return { pageWidth: document.documentElement.scrollWidth, cardHeight: c.height, calendarTop: calendar.getBoundingClientRect().top,
          actionHeight: a.height, actionClipped: a.bottom > c.bottom + 1, cardOverflow: card.scrollHeight > card.clientHeight + 1 };
      });
      console.log(width, scenario, JSON.stringify(result));
      if (process.argv.includes('--assert')) {
        assert.equal(result.pageWidth, width);
        assert.ok(result.actionHeight >= 44);
        assert.equal(result.actionClipped, false);
        if (width <= 390) { assert.ok(result.cardHeight <= 260); assert.ok(result.calendarTop <= (width === 320 ? 700 : 900)); }
      }
      await page.screenshot({ path: `docs/qa/journal-home-${process.env.UI_THEME || 'light'}-${width}-${scenario}.png` });
      if (process.argv.includes('--assert')) {
        assert.equal(await page.locator('.calendar-day[tabindex="0"]').count(), 1);
        assert.equal(await page.locator('.calendar-selected-day .calendar-activity').count(), scenario === 'empty' ? 0 : scenario === 'multiple' ? 3 : 1);
        assert.equal(await page.locator('.calendar-grid').getAttribute('role'), 'grid');
        const dimensions = await page.locator('.calendar-day').first().evaluate(el => ({ w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height }));
        assert.ok(Math.abs(dimensions.w - dimensions.h) < 1);
        if (scenario === 'multiple') {
          await page.evaluate(() => { journalQA.setDate('2028-01-31'); renderJournalQA(); });
          await page.locator('.calendar-day[tabindex="0"]').focus();
          await page.keyboard.press('PageDown');
          assert.equal(await page.locator(':focus').getAttribute('data-value'), '2028-02-29');
          await page.keyboard.press('Enter');
          assert.equal(await page.locator('.calendar-day[aria-selected="true"]').getAttribute('data-value'), '2028-02-29');
        }
      }
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
