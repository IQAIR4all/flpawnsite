// Run with: node --test tests/gold-prices.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '../flpawnsite');

test('Gold prices article is reachable, fits small screens, and keeps its comparison scrollable', async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'article.test') return route.abort();
      const file = path.join(root, url.pathname);
      if (!fs.existsSync(file)) return route.abort();
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
      return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
    });
    await page.goto('http://article.test/blog.html');
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    await page.locator('a[href="blog-gold-prices-2026.html"]').click();
    assert.match(page.url(), /\/blog-gold-prices-2026.html$/);
    assert.equal(await page.locator('h1').count(), 1);
    assert.equal(await page.locator('main article').count(), 1);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      for (const width of [320, 375, 768, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${colorScheme} ${width}px overflow`);
        for (const link of await page.locator('.site-header a').all()) assert.ok(await link.isVisible());
        const comparison = page.getByRole('region', { name: 'Gold purity and illustrative loan amounts' });
        await comparison.scrollIntoViewIfNeeded();
        assert.equal(await comparison.locator('tbody tr').count(), 6);
        if (width < 580) {
          await comparison.focus();
          await comparison.evaluate(el => el.scrollLeft = 0);
          await page.keyboard.press('ArrowRight');
          await page.waitForFunction(() => document.querySelector('.table-scroll').scrollLeft > 0);
          assert.ok(await comparison.evaluate(el => el.scrollLeft > 0), 'comparison scrolls by keyboard');
        }
      }
    }
    for (const number of ['+19543537296', '+17549995626']) {
      assert.equal(await page.locator(`a[href="tel:${number}"]`).count(), 1);
    }
    await page.locator('.site-header a[href="blog.html"]').click();
    assert.match(page.url(), /\/blog.html$/);
  } finally {
    await browser.close();
  }
});

test('gold post is discoverable with valid links, consent controls and current contact details', () => {
  const name = 'blog-gold-prices-2026.html';
  const html = fs.readFileSync(path.join(root, name), 'utf8');
  const blog = fs.readFileSync(path.join(root, 'blog.html'), 'utf8');
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  assert.equal(blog.split(`href="${name}"`).length - 1, 1);
  assert.equal(sitemap.split(`<loc>https://flpawn.com/${name}</loc>`).length - 1, 1);
  assert.ok(blog.indexOf(`href="${name}"`) < blog.indexOf('href="blog-black-friday-pawn.html"'));
  assert.ok(html.includes(`rel="canonical" href="https://flpawn.com/${name}"`));
  for (const [, href] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(https?:|tel:|mailto:|#|\/_vercel\/)/.test(href)) continue;
    assert.ok(fs.existsSync(path.join(root, href.split('#')[0])), href);
  }
  for (const asset of ['cookie-consent.js', '/_vercel/insights/script.js']) {
    assert.equal(html.split(`src="${asset}"`).length - 1, 1);
  }
  assert.match(html, /type="text\/plain" data-cookie-consent="analytics" data-gtm-container=/);
  assert.doesNotMatch(html, /<noscript><iframe|href="style.css"|nav__toggle/);
  for (const section of ['gold-hero', 'stat-row', 'karat-table', 'item-chips', 'sell-banner', 'faq', 'loc-grid']) {
    assert.ok(html.includes(`class="${section}"`), section);
  }
  for (const oldNumber of ['+19549222015', '+19549742055']) assert.ok(!html.includes(oldNumber));
  assert.equal(html.split('Mon–Fri 10AM–6PM · Sat 10AM–5PM · Sun closed').length - 1, 2);
});

test('the revised pricing table clearly describes illustrative loans, not purchase offers', () => {
  const { JSDOM } = require('jsdom');
  const html = fs.readFileSync(path.join(root, 'blog-gold-prices-2026.html'), 'utf8');
  const d = new JSDOM(html).window.document;
  assert.match(d.querySelector('meta[name="description"]').content, /\$3,681/);
  assert.equal(d.querySelector('.gold-hero__price__num').textContent, '~$3,681');
  assert.equal(d.querySelector('.karat-table th.value').textContent, 'Illustrative loan per gram (70% of melt value)');
  assert.deepEqual([...d.querySelectorAll('.karat-table td.value')].slice(0, 5).map(el => el.textContent), ['~$82.84', '~$75.94', '~$62.13', '~$48.32', '~$34.52']);
  const intro = d.querySelector('.table-scroll').previousElementSibling.textContent;
  assert.match(intro, /illustrative loan amount per gram/);
  assert.doesNotMatch(intro, /typical|you keep the gold/);
  const clarification = d.querySelector('.table-scroll').nextElementSibling.textContent;
  assert.match(clarification, /not offers to buy your gold/);
  assert.match(clarification, /Actual loan amounts depend on appraisal/);
  assert.match(clarification, /interest and fees within the agreed term/);
  assert.match(clarification, /Selling your gold outright is a separate option/);
  assert.doesNotMatch(html, /\$3,700/);
});
