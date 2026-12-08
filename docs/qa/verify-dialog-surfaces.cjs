const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { openStore } = require('../../shared-store');
const { createServer } = require('../../server');
const { buildDemoActivities, DEMO_MARKER } = require('../../demo-data');

(async()=>{
  const store=openStore(':memory:');
  const entry=buildDemoActivities().find(item=>item.activity.status==='collecting' && item.activity.members.length>1);
  entry.activity.title='和许久未见的伙伴一起探索城市街角，留下值得反复翻阅的相聚回忆，'.repeat(2).slice(0,40);
  entry.activity.members[1].name='这是最长十六个汉字昵称的伙伴甲乙'.slice(0,16);
  entry.activity.members[2].name='abcdefghijklmnop';
  store.replaceDemoAccount({marker:DEMO_MARKER,username:'surface_qa',password:'password123',entries:[entry]});
  const server=createServer(store,{});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({channel:'msedge'});
  const actions=['create','join','invite','requirements','manage','identity-info','about','sample-journal','edit-avatar','request','leave','cancel-confirm','reject-request','theme-settings','account-login','account-register'];
  try {
    for(const mode of ['light','dark']) for(const width of [320,390,1440]) {
      const page=await browser.newPage({viewport:{width,height:900},colorScheme:mode,reducedMotion:'reduce'});
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/index.html`,{waitUntil:'networkidle'});
      await page.locator('[data-action="account-login"]').first().evaluate(el=>el.click());
      await page.locator('[name="username"]').fill('surface_qa');await page.locator('[name="password"]').fill('password123');
      await page.locator('#account-login-form button[type="submit"]').click();
      await page.locator(`[data-action="open-activity"][data-value="${entry.activity.id}"]`).click();
      await page.locator('.members-page').waitFor();
      for(const action of actions) {
        await page.evaluate(({action,id})=>{const button=document.createElement('button');button.dataset.action=action;button.dataset.value=id;document.body.append(button);button.click();button.remove();},{action,id:entry.activity.members[1].id});
        const modal=page.locator('#modal[open]');await modal.waitFor().catch(error=>{throw new Error(`${mode} ${width} ${action}: ${error.message}`);});
        assert.ok(await modal.evaluate(el=>el.getBoundingClientRect().width<=innerWidth));
        assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1),`${mode} ${width} ${action} horizontal overflow`);
        if(action==='manage') {
          const lines=await page.locator('.manage-members>.inline,.danger-zone,#schedule-form,.modal-body form+form').evaluateAll(els=>els.map(el=>[getComputedStyle(el).borderTopWidth,getComputedStyle(el).borderBottomWidth]));
          assert.ok(lines.flat().every(value=>value==='0px'));
        }
        if(['manage','requirements','sample-journal'].includes(action)&&width!==320) await modal.screenshot({path:`docs/qa/dialog-${action}-${mode}-${width}.png`});
        await page.locator('#modal>.modal-header [data-action="close-modal"]').click();
      }
      assert.deepEqual(errors,[]);console.log(`PASS dialogs ${mode} ${width}: ${actions.length} read-only surfaces, no horizontal overflow, consistent member/danger sections`);
      await page.close();
    }
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));store.close();}
})().catch(error=>{console.error(error);process.exit(1);});
