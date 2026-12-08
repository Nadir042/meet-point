const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { openStore } = require('../../shared-store');
const { createServer } = require('../../server');
const { buildDemoActivities, DEMO_MARKER } = require('../../demo-data');
const M = require('../../core');

(async () => {
  const store = openStore(':memory:');
  const entry = buildDemoActivities().find(item => item.activity.status === 'collecting' && item.activity.members.length > 1);
  const other = buildDemoActivities().find(item => item.activity.status === 'collecting' && item.activity.members.length === 1);
  const oldDate = M.dateKey();
  const newDate = M.dateKey(Date.now()+M.DAY);
  entry.activity.date = oldDate;
  other.activity.date = oldDate;
  store.replaceDemoAccount({marker:DEMO_MARKER,username:'calendar_qa',password:'password123',entries:[entry,other]});
  const peer = store.login({username:'calendar_qa',password:'password123'}).token;
  const server = createServer(store, {});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({channel:'msedge'});
  try {
    const pages = [];
    for (const width of [390,1440]) {
      const page = await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
      await page.goto(base+'/index.html',{waitUntil:'networkidle'});
      await page.locator('[data-action="account-login"]').first().evaluate(el=>el.click());
      await page.locator('[name="username"]').fill('calendar_qa');
      await page.locator('[name="password"]').fill('password123');
      await page.locator('#account-login-form button[type="submit"]').click();
      await page.locator(`[data-action="open-activity"][data-value="${other.activity.id}"]`).click();
      await page.locator('.members-page').waitFor();
      await page.locator('[data-action="view"][data-value="calendar"]').evaluate(el=>el.click());
      await page.locator('[data-action="month-today"]').click();
      assert.equal(await page.locator(':focus').getAttribute('data-action'),'month-today');
      assert.ok((await page.locator(`.calendar-day[data-value="${oldDate}"]`).textContent()).includes(entry.activity.title));
      pages.push(page);
    }
    async function post(route,data) {
      const response = await fetch(base+route,{method:'POST',headers:{Authorization:`Bearer ${peer}`,'Content-Type':'application/json'},body:JSON.stringify(data)});
      const body = await response.text();assert.ok(response.ok,body);return JSON.parse(body);
    }
    await post(`/api/activities/${entry.activity.id}/actions`,{action:'schedule',data:{date:newDate,time:'20:45'}});
    assert.equal(store.get(entry.activity.id,peer).activity.date,newDate);
    const photoId = M.uid();
    await post(`/api/activities/${entry.activity.id}/photos`,{id:photoId,name:'日历数据库预览.png',mime:'image/png',base64:fs.readFileSync('assets/members-meeting.png').toString('base64')});
    for (const page of pages) {
      await page.waitForFunction(({oldDate,title})=>!document.querySelector(`.calendar-day[data-value="${oldDate}"]`)?.textContent.includes(title),{oldDate,title:entry.activity.title},{timeout:12000});
      await page.locator('#calendar-month').fill(newDate.slice(0,7));
      await page.locator('#calendar-month').dispatchEvent('change');
      assert.equal(await page.locator(':focus').getAttribute('id'),'calendar-month');
      const day = page.locator(`.calendar-day[data-value="${newDate}"]`);
      assert.ok((await day.textContent()).includes(entry.activity.title));
      await page.locator(`[data-photo="${photoId}"]`).first().waitFor();
      await page.waitForFunction(id=>[...document.querySelectorAll(`img[data-photo="${id}"]`)].some(img=>img.naturalWidth>0),photoId);
      assert.equal(await page.locator(`img[data-photo="${photoId}"]`).first().evaluate(el=>getComputedStyle(el).filter),'none');
      await page.reload({waitUntil:'networkidle'});
      await page.locator('.workspace-main').waitFor();
      await page.locator('[data-action="view"][data-value="calendar"]').evaluate(el=>el.click());
      await page.locator('#calendar-month').fill(newDate.slice(0,7));
      await page.locator('#calendar-month').dispatchEvent('change');
      assert.ok((await page.locator(`.calendar-day[data-value="${newDate}"]`).textContent()).includes(entry.activity.title));
      await page.locator(`.calendar-day[data-value="${newDate}"]`).click();
      assert.match(await page.locator('.calendar-selected-day').textContent(),/20:45/);
      await page.screenshot({path:`docs/qa/calendar-database-${page.viewportSize().width}.png`});
    }
    const newTitle = '另一台设备新建的相聚';
    await post('/api/activities',{title:newTitle,nickname:'新活动里的我',date:newDate,time:'21:00'});
    for(const page of pages) {
      await page.locator('#calendar-month').focus();
      const before = await page.evaluate(()=>scrollY);
      await page.waitForFunction(title=>[...document.querySelectorAll('.calendar-activity h4')].some(el=>el.textContent===title),newTitle,{timeout:12000});
      assert.equal(await page.locator(':focus').getAttribute('id'),'calendar-month');
      assert.ok(Math.abs(await page.evaluate(()=>scrollY)-before)<2);
    }
    await post(`/api/activities/${entry.activity.id}/actions`,{action:'cancel'});
    for (const page of pages) {
      await page.locator(`.calendar-day[data-value="${newDate}"] .event-cancelled`).waitFor({state:'attached',timeout:12000});
      assert.match(await page.locator('.calendar-selected-day').textContent(),/活动已取消/);
    }
    const page=pages[0];
    let release, captured;
    const ready=new Promise(resolve=>{captured=resolve;});
    const gate=new Promise(resolve=>{release=resolve;});
    await page.route('**/api/account/activities',async route=>{
      const response=await route.fetch();captured();await gate;await route.fulfill({response});
    },{times:1});
    await ready;
    await page.locator('.hero-actions [data-action="create"]').click();
    await page.locator('#create-form [name="title"]').fill('慢请求期间新建的活动');
    await page.locator('#create-form [name="nickname"]').fill('新活动发起者');
    await page.locator('#create-form button[type="submit"]').click();
    await page.locator('.invite-code').waitFor();
    release();await page.waitForTimeout(100);
    await page.locator('#modal>.modal-header [data-action="close-modal"]').click();
    await page.locator('[data-action="view"][data-value="calendar"]').evaluate(el=>el.click());
    await page.locator('#calendar-month').fill(M.dateKey().slice(0,7));
    await page.locator('#calendar-month').dispatchEvent('change');
    assert.ok((await page.locator('.calendar-grid').textContent()).includes('慢请求期间新建的活动'));
    console.log('PASS calendar database: inactive activity changes, new activity discovery, date/time/photo/status, reload and keyboard focus/scroll preservation');
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));store.close();}
})().catch(error=>{console.error(error);process.exit(1);});
