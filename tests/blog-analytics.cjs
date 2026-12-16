const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '../flpawnsite');
const source = fs.readFileSync(path.join(root, 'event-tracking.js'), 'utf8');

function fixture(page = '/blog-future-post.html?private=omit#secret', markup = '<main><article><h1>Future post</h1></article></main>') {
  const dom = new JSDOM(markup, { url: `https://blog.test${page}`, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, events = [];
  w.va = (...args) => events.push(JSON.parse(JSON.stringify(args)));
  w.requestAnimationFrame = callback => callback();
  w.eval(source);
  return { w, events, close: () => w.close() };
}

for (const file of fs.readdirSync(root).filter(file => /^blog-.+\.html$/.test(file))) {
  test(`${file} queues one identified blog view using its existing shared script`, () => {
    const f = fixture(`/${file}`, fs.readFileSync(path.join(root, file), 'utf8'));
    try {
      assert.equal(f.w.document.querySelectorAll('script[src="/event-tracking.js"]').length, 1);
      assert.ok(f.w.document.querySelector('main article'));
      assert.deepEqual(f.events, [['event', { name: 'Blog Post View', data: { blog: file.slice(5, -5) } }]]);
    } finally { f.close(); }
  });
}

for (const page of ['/blog-future-post.html', '/blog-future-post', '/es/blog-future-post.html', '/ht/blog-future-post.html']) {
  test(`future post ${page} needs no hard-coded registration`, () => {
    const f = fixture(`${page}?private=omit#secret`);
    try { assert.deepEqual(f.events, [['event', { name: 'Blog Post View', data: { blog: 'future-post' } }]]); }
    finally { f.close(); }
  });
}

for (const page of ['/blog.html', '/blog', '/services.html', '/not-blog-post.html']) {
  test(`${page} does not produce blog events`, () => {
    const f = fixture(page);
    try { assert.deepEqual(f.events, []); } finally { f.close(); }
  });
}

test('article milestones fire once each, including a jump to the end, never on load or a hidden tab', () => {
  const f = fixture();
  try {
    const { w, events } = f;
    let progress = 0;
    w.document.querySelector('article').getBoundingClientRect = () => ({ height: 2000, top: w.innerHeight - progress * 20 });
    const scroll = value => { progress = value; w.document.dispatchEvent(new w.Event('scroll')); };
    assert.equal(events.length, 1);
    scroll(24); assert.equal(events.length, 1);
    scroll(25); scroll(26); scroll(25); scroll(50); scroll(10);
    Object.defineProperty(w.document, 'visibilityState', { configurable: true, value: 'hidden' });
    scroll(100); assert.equal(events.length, 3);
    Object.defineProperty(w.document, 'visibilityState', { configurable: true, value: 'visible' });
    scroll(100); scroll(110); scroll(20); scroll(100);
    assert.deepEqual(events.slice(1), [25, 50, 75, 100].map(percent => ['event', {
      name: 'Blog Read Progress', data: { blog: 'future-post', percent }
    }]));
  } finally { f.close(); }
});

test('blog links and existing conversions identify the post without sending contact details or URL queries', () => {
  const f = fixture(undefined, `<nav><a href="/services.html">Navigation</a></nav><main><article>
    <a href="/pawn-loans.html?private=omit#secret"><span>Learn more</span></a>
    <a href="https://reference.test/private?secret=omit">Reference</a>
    <a href="#section">Jump</a><a href="mailto:private@example.test">Email</a>
    <a href="tel:+15555555555">Call</a>
    <a href="https://maps.google.com/?cid=123" data-directions-location="Hollywood">Directions</a>
    <a href="/location-margate.html" data-cta-label="Visit Margate">Visit</a>
  </article></main>`);
  try {
    for (const link of f.w.document.querySelectorAll('a')) {
      const click = new f.w.MouseEvent('click', { bubbles: true, cancelable: true });
      assert.equal((link.querySelector('span') || link).dispatchEvent(click), true);
    }
    assert.deepEqual(f.events.slice(1), [
      ['event', { name: 'Blog Link Click', data: { blog: 'future-post', destination: '/pawn-loans.html' } }],
      ['event', { name: 'Blog Link Click', data: { blog: 'future-post', destination: 'reference.test' } }],
      ['event', { name: 'Phone Click', data: { blog: 'future-post' } }],
      ['event', { name: 'Directions Click', data: { location: 'Hollywood', blog: 'future-post' } }],
      ['event', { name: 'CTA Click', data: { label: 'Visit Margate', page: '/blog-future-post.html' } }]
    ]);
  } finally { f.close(); }
});

test('missing and throwing analytics do not break a blog, and cancelled article links are ignored', () => {
  for (const va of [undefined, () => { throw new Error('Blocked'); }]) {
    const f = fixture();
    try {
      const errors = [];
      f.w.addEventListener('error', event => errors.push(event.error));
      f.w.va = va;
      f.w.eval(source);
      f.w.document.querySelector('article').innerHTML = '<a href="/services.html">Services</a>';
      assert.equal(f.w.document.querySelector('a').dispatchEvent(new f.w.MouseEvent('click', { bubbles: true, cancelable: true })), true);
      f.w.document.dispatchEvent(new f.w.Event('scroll'));
      assert.deepEqual(errors, []);
    } finally { f.close(); }
  }
  const f = fixture(undefined, '<main><article><a href="/services.html">Services</a></article></main>');
  try {
    const link = f.w.document.querySelector('a');
    link.addEventListener('click', event => event.preventDefault());
    link.click();
    assert.equal(f.events.length, 1);
  } finally { f.close(); }
});

test('real desktop and mobile article visits, scrolls and calls queue the expected events', async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    for (const width of [375, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'blog.test' || url.pathname.startsWith('/_vercel/')) return route.abort();
        const file = path.join(root, url.pathname);
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.abort();
        const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)];
        return route.fulfill({ body: fs.readFileSync(file), contentType: type || 'application/octet-stream' });
      });
      await page.addInitScript(() => localStorage.setItem('fp_cookie_consent_v1', 'rejected'));
      await page.goto('http://blog.test/blog-pawn-vs-payday-loan.html?private=omit#top');
      const events = () => page.evaluate(() => (window.vaq || []).map(args => [...args]).filter(args => args[0] === 'event'));
      assert.deepEqual(await events(), [['event', { name: 'Blog Post View', data: { blog: 'pawn-vs-payday-loan' } }]]);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForFunction(() => (window.vaq || []).some(args => args[1]?.data?.percent === 100));
      const phone = page.locator('article a[href^="tel:"]').first();
      const href = await phone.getAttribute('href');
      await phone.click();
      const recorded = await events();
      assert.deepEqual(recorded.filter(args => args[1].name === 'Blog Read Progress').map(args => args[1].data.percent), [25, 50, 75, 100]);
      assert.deepEqual(recorded.at(-1), ['event', { name: 'Phone Click', data: { blog: 'pawn-vs-payday-loan' } }]);
      assert.equal(await phone.getAttribute('href'), href);
      await page.close();
    }
  } finally { await browser.close(); }
});

for (const page of ['/blog.html', '/blog', '/es/blog.html', '/ht/blog.html']) {
  test(`${page} tracks every current article card, including nested titles`, () => {
    const f = fixture(page, fs.readFileSync(path.join(root, 'blog.html'), 'utf8'));
    try {
      const links = [...f.w.document.querySelectorAll('.blog-grid a[href]')];
      const posts = fs.readdirSync(root).filter(file => /^blog-.+\.html$/.test(file));
      assert.equal(links.length, posts.length);
      for (const link of links) {
        const click = new f.w.MouseEvent('click', { bubbles: true, cancelable: true });
        assert.equal(link.querySelector('h3').dispatchEvent(click), true);
      }
      assert.deepEqual(f.events, links.map(link => ['event', {
        name: 'Blog Post Click', data: { blog: link.getAttribute('href').slice(5, -5) }
      }]));
    } finally { f.close(); }
  });
}

test('new cards are tracked automatically without queries, fragments, or unrelated links', () => {
  const f = fixture('/blog.html?private=omit#secret', '<nav><a href="/blog-nav-post.html">Nav</a></nav><main></main>');
  try {
    f.w.document.querySelector('main').innerHTML = `<a href="/blog-brand-new.html?private=omit#secret"><span>New article</span></a>
      <a href="/es/blog-future-spanish">Spanish</a><a href="/ht/blog-future-creole.html">Creole</a>
      <a href="https://external.test/blog-other.html">External</a><a href="/services.html">Services</a>
      <a href="tel:5550100">Call</a><a href="#top">Top</a><a href="mailto:test@example.test">Email</a>`;
    for (const link of f.w.document.querySelectorAll('a')) {
      assert.equal((link.querySelector('span') || link).dispatchEvent(new f.w.MouseEvent('click', { bubbles: true, cancelable: true })), true);
    }
    assert.deepEqual(f.events, [
      ...['brand-new', 'future-spanish', 'future-creole'].map(blog => ['event', { name: 'Blog Post Click', data: { blog } }]),
      ['event', { name: 'Phone Click' }]
    ]);
    const link = f.w.document.querySelector('main a');
    link.addEventListener('click', event => event.preventDefault());
    link.click();
    assert.equal(f.events.length, 4);
  } finally { f.close(); }
});

for (const va of [undefined, () => { throw new Error('Blocked'); }]) {
  test(`listing navigation survives ${va ? 'throwing' : 'missing'} analytics`, () => {
    const f = fixture('/blog.html', '<main><a href="/blog-future.html">Future</a></main>');
    try {
      const errors = [];
      f.w.addEventListener('error', event => errors.push(event.error));
      f.w.va = va;
      assert.equal(f.w.document.querySelector('a').dispatchEvent(new f.w.MouseEvent('click', { bubbles: true, cancelable: true })), true);
      assert.deepEqual(errors, []);
    } finally { f.close(); }
  });
}

test('real blog card clicks record the selected post before navigating at mobile and desktop widths', async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    for (const width of [375, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'blog.test' || url.pathname.startsWith('/_vercel/')) return route.abort();
        const file = path.join(root, url.pathname);
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.abort();
        const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)];
        return route.fulfill({ body: fs.readFileSync(file), contentType: type || 'application/octet-stream' });
      });
      await page.addInitScript(() => {
        localStorage.setItem('fp_cookie_consent_v1', 'rejected');
        window.va = (...args) => {
          const events = JSON.parse(sessionStorage.getItem('test-blog-events') || '[]');
          events.push(args);
          sessionStorage.setItem('test-blog-events', JSON.stringify(events));
        };
      });
      await page.goto('http://blog.test/blog.html');
      await page.locator('.blog-grid a').first().locator('h3').click();
      await page.waitForURL('**/blog-pawn-vs-payday-loan.html');
      const events = await page.evaluate(() => JSON.parse(sessionStorage.getItem('test-blog-events')));
      assert.deepEqual(events, [
        ['event', { name: 'Blog Post Click', data: { blog: 'pawn-vs-payday-loan' } }],
        ['event', { name: 'Blog Post View', data: { blog: 'pawn-vs-payday-loan' } }]
      ]);
      await page.close();
    }
  } finally { await browser.close(); }
});
