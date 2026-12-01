// Run with: node --test tests/homepage-promo.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../flpawnsite');

function publishedPages(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? publishedPages(file) : entry.name.endsWith('.html') ? [file] : [];
  });
}

test('no published page embeds or loads the expired promotion', () => {
  for (const file of publishedPages(root)) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /homepage-promo|black-friday-popup\.png/, file);
  }
});

for (const lang of ['', 'es/', 'ht/']) {
  for (const viewport of [{ width: 375, height: 844 }, { width: 1280, height: 800 }]) {
    test(`${lang || 'en/'}homepage stays unobstructed for a new visitor at ${viewport.width}px`, async () => {
      const browser = await chromium.launch({ headless: true, channel: 'chromium' });
      try {
        const context = await browser.newContext({ viewport });
        const page = await context.newPage();
        const promotionRequests = [];
        await context.route('**/*', route => {
          const url = new URL(route.request().url());
          if (/homepage-promo|black-friday-popup/.test(url.pathname)) promotionRequests.push(url.pathname);
          if (url.hostname !== 'promo.test') return route.abort();
          const file = path.join(root, url.pathname, url.pathname.endsWith('/') ? 'index.html' : '');
          if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: '' });
          const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
          return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
        });
        for (let visit = 0; visit < 2; visit++) {
          await page.goto(`http://promo.test/${lang}`);
          assert.equal(await page.locator('#homepage-promo, dialog[open]').count(), 0);
          assert.equal(await page.evaluate(() => document.documentElement.classList.contains('homepage-promo-open')), false);
          assert.equal(await page.evaluate(() => sessionStorage.getItem('fp_black_friday_promo_seen_v1')), null);
          assert.equal(await page.locator('nav.nav').isVisible(), true);
          await page.locator('footer').scrollIntoViewIfNeeded();
          assert.equal(await page.locator('footer').isVisible(), true);
        }
        assert.deepEqual(promotionRequests, []);
      } finally { await browser.close(); }
    });
  }
}
