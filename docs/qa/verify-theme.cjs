const { chromium } = require('playwright');
const assert = require('node:assert/strict');

function contrast(a, b) {
  const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }).reduce((sum, value, i) => sum + value * [.2126,.7152,.0722][i], 0);
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    for (const width of [320,390,1440]) {
      const context = await browser.newContext({ viewport: { width, height: width === 320 ? 700 : width === 390 ? 844 : 900 }, colorScheme: 'dark', reducedMotion: 'reduce' });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', error => errors.push(error.message));
      await page.goto('http://127.0.0.1:3100/index.html', { waitUntil: 'networkidle' });
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'), '#1e1b1a');
      await page.locator('.theme-toggle').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
      assert.equal(await page.locator('.theme-toggle').getAttribute('aria-pressed'), 'false');
      await page.locator('.theme-toggle').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      assert.match(await page.locator('.landing-people img').evaluate(el => getComputedStyle(el).filter), /invert/);
      const nav = await page.locator('.landing-nav-link').first().evaluate(el => getComputedStyle(el).color);
      assert.ok(contrast(nav, 'rgb(41,36,34)') >= 4.5);
      await page.screenshot({ path: `docs/qa/theme-landing-dark-${width}.png` });
      await page.locator('[data-action="theme-settings"]').evaluate(el => el.click());
      const radioSize = await page.locator('.theme-choices input').first().evaluate(el => ({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height}));
      assert.equal(radioSize.w, radioSize.h);
      assert.ok(radioSize.w <= 20);
      await page.locator('.theme-choices input:checked').focus();
      await page.keyboard.press('ArrowRight');
      assert.ok(await page.locator('.theme-choices label:has(input:focus-visible)').evaluate(el => parseFloat(getComputedStyle(el).outlineWidth)) >= 2);
      await page.locator('input[name="meetpoint-theme"][value="light"]').check();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
      await page.reload({ waitUntil: 'networkidle' });
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
      await page.evaluate(() => MeetPointTheme.setMode('system'));
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      await page.locator('[data-action="browse"]').evaluate(el => el.click());
      await page.locator('.site-header').waitFor();
      const lines = await page.locator('.overview-hero,.overview-flow,.overview-flow li,.overview-tools').evaluateAll(els => els.map(el => [getComputedStyle(el).borderTopWidth,getComputedStyle(el).borderBottomWidth,getComputedStyle(el).borderLeftWidth]));
      assert.ok(lines.flat().every(width=>width==='0px'));
      await page.locator('.theme-toggle').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
      await page.locator('.theme-toggle').click();
      const headerBoxes = await page.locator('.site-header>.header-brand-group,.site-header>.workspace-nav-cluster,.site-header>.header-account,.site-header>.menu-toggle').evaluateAll(els => els.map(el => ({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right})).sort((a,b) => a.left-b.left));
      assert.ok(headerBoxes.every((box,i) => i===0 || box.left >= headerBoxes[i-1].right), JSON.stringify(headerBoxes));
      const secondary = await page.locator('.overview-hero-copy>p').evaluate(el => getComputedStyle(el).color);
      assert.ok(contrast(secondary, 'rgb(36,32,30)') >= 4.5);
      await page.screenshot({ path: `docs/qa/theme-workspace-dark-${width}.png` });
      await page.locator('[data-action="identity-info"]').first().click();
      await page.locator('.theme-settings').waitFor();
      assert.equal(await page.locator('.theme-choices input').count(), 3);
      await page.screenshot({ path: `docs/qa/theme-settings-dark-${width}.png` });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      const other = await context.newPage();
      await other.goto('http://127.0.0.1:3100/index.html', { waitUntil: 'networkidle' });
      await other.evaluate(() => MeetPointTheme.setMode('light'));
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}: initial system theme, illustrations, nav/body contrast, settings, reload, system changes, cross-tab sync`);
      await context.close();
    }
    // Normal animation is essential: reduced-motion alone missed the hidden hero title.
    for (const width of [390,1024,1440,1920]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: 'dark', reducedMotion: 'no-preference', ...(width===1440 ? {recordVideo:{dir:'docs/qa/theme-videos',size:{width:1440,height:900}}}: {}) });
      await page.goto('http://127.0.0.1:3100/index.html', { waitUntil: 'networkidle' });
      await page.waitForTimeout(1800);
      assert.ok(await page.locator('#landing-title').evaluate(el => Number(getComputedStyle(el).opacity)) > .95);
      const titleColor = await page.locator('#landing-title').evaluate(el => getComputedStyle(el).color);
      assert.ok(contrast(titleColor, 'rgb(30,27,26)') >= 7);
      for (const selector of ['.landing-section-title h2','.guide-heading h2','.landing-principles dt','.landing-principles dd']) {
        const colors = await page.locator(selector).evaluateAll(els => els.map(el => getComputedStyle(el).color));
        assert.ok(colors.every(color => contrast(color, 'rgb(30,27,26)') >= 4.5), selector);
      }
      const headers = [];
      for (const y of [0,600]) {
        await page.evaluate(y => scrollTo(0,y), y);
        await page.waitForTimeout(800);
        const header = await page.locator('.landing-header-inner').evaluate(el => ({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,radius:getComputedStyle(el).borderRadius,bg:getComputedStyle(el).backgroundColor}));
        headers.push(header);
        const brand = await page.locator('.landing-header .landing-brand').evaluate(el => getComputedStyle(el).backgroundColor);
        assert.equal(brand, 'rgba(0, 0, 0, 0)');
        if (width > 1040) {
          const boxes = await page.locator('.landing-header .header-brand-group,.landing-header .landing-nav-link').evaluateAll(els => els.map(el => ({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right})));
          assert.ok(boxes[1].left >= boxes[0].right, JSON.stringify(boxes));
        }
        if (y === 600) await page.locator('.landing-header').screenshot({ path:`docs/qa/theme-header-collapsed-${width}.png` });
      }
      assert.equal(headers[0].width, width);
      assert.equal(headers[0].radius, '0px');
      assert.ok(headers[1].height < headers[0].height);
      assert.ok(headers[1].width < headers[0].width);
      assert.equal(headers[1].radius, '999px');
      await page.evaluate(() => scrollTo(0,0));
      await page.waitForTimeout(300);
      await page.screenshot({ path: `docs/qa/theme-motion-dark-${width}.png` });
      await page.locator('#about-title').scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      await page.screenshot({ path: `docs/qa/theme-about-dark-${width}.png` });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      console.log(`PASS ${width}: animated title visible, headings and principles contrast, header morphs to centered floating bar`);
      await page.close();
      if(width===1440) await page.video().saveAs('docs/qa/header-morph-dark.webm');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
