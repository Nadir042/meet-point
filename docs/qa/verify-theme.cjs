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
      assert.match(await page.locator('.landing-people img').evaluate(el => getComputedStyle(el).filter), /invert/);
      const nav = await page.locator('.landing-nav-link').first().evaluate(el => getComputedStyle(el).color);
      assert.ok(contrast(nav, 'rgb(41,36,34)') >= 4.5);
      await page.screenshot({ path: `docs/qa/theme-landing-dark-${width}.png` });
      await page.locator('[data-action="theme-settings"]').evaluate(el => el.click());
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
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
