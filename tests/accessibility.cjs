// Run with: node --test tests/accessibility.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const root = path.join(__dirname, '../flpawnsite');
const files = fs.readdirSync(root).filter(f => f.endsWith('.html')).concat(
  ...['es', 'ht'].map(lang => fs.readdirSync(path.join(root, lang)).filter(f => f.endsWith('.html')).map(f => `${lang}/${f}`)));
async function setup(browser, returning = true) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(returning => {
    if (location.origin !== 'http://accessibility.test') return;
    sessionStorage.setItem('fp_black_friday_promo_seen_v1', '1');
    if (returning) localStorage.setItem('fp_cookie_consent_v1', 'rejected');
  }, returning);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'accessibility.test') return route.abort();
    const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: 'Not found' });
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
    return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
  });
  return { context, page: await context.newPage() };
}

test('all published page variants pass priority contrast and link-name rules in both themes', async () => {
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    let index = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      const { context, page } = await setup(browser);
      try {
        while (index < files.length) {
          const file = files[index++];
          for (const colorScheme of ['light', 'dark']) {
            await page.emulateMedia({ colorScheme });
            await page.goto(`http://accessibility.test/${file}`);
            await page.addScriptTag({ content: axe });
            const violations = await page.evaluate(async () => (await axe.run(document, {
              runOnly: { type: 'rule', values: ['color-contrast', 'link-name', 'link-in-text-block'] },
            })).violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target, summary: n.failureSummary })) })));
            assert.deepEqual(violations, [], `${file} ${colorScheme}: ${JSON.stringify(violations)}`);
          }
        }
      } finally { await context.close(); }
    }));
  } finally { await browser.close(); }
});

test('menus and FAQ panels expose state, support keyboard controls and reflow in every language', async () => {
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const { context, page } = await setup(browser);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const lang of ['', 'es/', 'ht/']) {
      for (const file of ['index.html', 'faq.html', 'how-it-works.html', 'location-hollywood.html', 'privacy-policy.html']) {
        await page.setViewportSize({ width: 375, height: 844 });
        await page.goto(`http://accessibility.test/${lang}${file}`);
        const menu = page.locator('.nav__menu-btn');
        const originalLabel = await menu.getAttribute('aria-label');
        assert.equal(await menu.getAttribute('aria-expanded'), 'false');
        await menu.focus();
        await page.keyboard.press('Enter');
        assert.equal(await menu.getAttribute('aria-expanded'), 'true', `${lang}${file}`);
        assert.notEqual(await menu.getAttribute('aria-label'), originalLabel);
        const panel = page.locator('#' + await menu.getAttribute('aria-controls'));
        assert.ok(await panel.isVisible());
        await page.keyboard.press('Tab');
        assert.ok(await panel.evaluate(el => el.contains(document.activeElement)));
        await page.keyboard.press('Escape');
        assert.equal(await menu.getAttribute('aria-expanded'), 'false');
        assert.equal(await menu.getAttribute('aria-label'), originalLabel);
        assert.ok(await menu.evaluate(el => el === document.activeElement));
        const faq = page.locator('.faq-btn');
        if (!await faq.count()) continue;
        await faq.first().focus();
        await page.keyboard.press('Enter');
        assert.equal(await faq.first().getAttribute('aria-expanded'), 'true');
        assert.ok(await page.locator('#' + await faq.first().getAttribute('aria-controls')).isVisible());
        await faq.nth(1).focus();
        await page.keyboard.press('Space');
        assert.equal(await faq.first().getAttribute('aria-expanded'), 'false');
        assert.equal(await faq.nth(1).getAttribute('aria-expanded'), 'true');
        assert.equal(await page.locator('#' + await faq.first().getAttribute('aria-controls')).isVisible(), false);
        await faq.nth(1).click();
        assert.equal(await faq.nth(1).getAttribute('aria-expanded'), 'false');
      }
      for (const file of ['index.html', 'how-it-works.html', 'business-loans.html', 'vehicle-pawn-loans.html']) {
        await page.goto(`http://accessibility.test/${lang}${file}`);
        for (const width of [320, 375, 768, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang}${file} at ${width}`);
          if (width <= 900) {
            if (file === 'how-it-works.html') assert.equal(await page.locator('.process-layout').count(), 1);
            for (const grid of await page.locator('.two-col, .process-layout').all()) {
              assert.equal(await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 1, `${lang}${file} columns at ${width}`);
            }
          }
        }
      }
    }
    await page.goto('http://accessibility.test/blog.html');
    await page.setViewportSize({ width: 320, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

test('initial cookie choice preserves scroll and reopened preferences restore focus to their trigger', async () => {
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    for (const lang of ['', 'es/', 'ht/']) {
      const { context, page } = await setup(browser, false);
      await page.setViewportSize({ width: 375, height: 844 });
      await page.goto(`http://accessibility.test/${lang}index.html`);
      await page.locator('[data-choice="rejected"]').click();
      assert.equal(await page.evaluate(() => window.scrollY), 0);
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
      assert.equal(await page.evaluate(() => localStorage.getItem('fp_cookie_consent_v1')), 'rejected');
      await page.locator('.cookie-settings').click();
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-choice')), 'accepted');
      await page.locator('[data-choice="rejected"]').click();
      assert.ok(await page.locator('.cookie-settings').evaluate(el => el === document.activeElement));
      assert.equal(await page.locator('script[src*="googletagmanager"]').count(), 0);
      await context.close();
    }
  } finally { await browser.close(); }
});
