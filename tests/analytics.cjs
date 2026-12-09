// Run with: NODE_PATH=<directory containing jsdom> node --test tests/analytics.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '../flpawnsite');

for (const file of fs.readdirSync(root).filter(file => file.endsWith('.html'))) {
  test(`${file} loads Vercel Web Analytics once without blocking rendering`, () => {
    const dom = new JSDOM(fs.readFileSync(path.join(root, file), 'utf8'), { runScripts: 'outside-only' });
    try {
      const w = dom.window;
      const trackers = w.document.querySelectorAll('script[src="/_vercel/insights/script.js"]');
      assert.equal(trackers.length, 1);
      assert.equal(trackers[0].defer, true);
      assert.equal(trackers[0].type, '');
      assert.equal(trackers[0].parentElement, w.document.head);
      const bootstrap = trackers[0].previousElementSibling;
      assert.equal(bootstrap.tagName, 'SCRIPT');
      w.eval(bootstrap.textContent);
      w.va('event', { name: 'test' });
      assert.equal(w.vaq.length, 1);
      assert.equal(w.vaq[0][0], 'event');
      const existing = w.va;
      w.eval(bootstrap.textContent);
      assert.equal(w.va, existing);
      assert.equal(w.document.cookie, '');
    } finally { dom.window.close(); }
  });
}

test('published analytics disclosures describe the cookieless provider', () => {
  const policy = fs.readFileSync(path.join(root, 'privacy-policy.html'), 'utf8');
  assert.match(policy, /Vercel Web Analytics/);
  assert.match(policy, /does not use cookies/);
  assert.doesNotMatch(policy, /Google Analytics|retained by Google/);
});

const trackingSource = fs.readFileSync(path.join(root, 'event-tracking.js'), 'utf8');
const loanSource = fs.readFileSync(path.join(root, 'loan-request.js'), 'utf8');

test('every published English, Spanish and Haitian Creole page loads the shared event handler once', () => {
  for (const language of ['', 'es', 'ht']) {
    const directory = path.join(root, language);
    for (const file of fs.readdirSync(directory).filter(file => file.endsWith('.html'))) {
      const dom = new JSDOM(fs.readFileSync(path.join(directory, file), 'utf8'));
      try {
        const script = dom.window.document.querySelectorAll('script[src="/event-tracking.js"]');
        assert.equal(script.length, 1, `${language}/${file}`);
        assert.equal(script[0].defer, true);
        // Register clicks before the external insights script, even when it loads slowly.
        assert.ok(script[0].compareDocumentPosition(dom.window.document.querySelector('script[src="/_vercel/insights/script.js"]')) & 4);
      } finally { dom.window.close(); }
    }
  }
});

test('phone links queue exactly one event without contact details, including nested and dynamic links', () => {
  const dom = new JSDOM('<a href="tel:+19543537296"><span>Call</span></a><a href="/services.html">Services</a>', { runScripts: 'outside-only' });
  try {
    const w = dom.window;
    w.va = function () { (w.vaq = w.vaq || []).push([...arguments]); };
    w.eval(trackingSource);
    const click = selector => w.document.querySelector(selector).dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(click('span'), true); // No preventDefault: the phone link still works.
    click('a[href="/services.html"]');
    w.document.body.insertAdjacentHTML('beforeend', '<a href="TEL:+17549995626">Margate</a>');
    click('a[href^="TEL:"]');
    assert.deepEqual(JSON.parse(JSON.stringify(w.vaq)), [
      ['event', { name: 'Phone Click' }], ['event', { name: 'Phone Click' }]
    ]);
  } finally { dom.window.close(); }
});

test('cancelled clicks are ignored and unavailable or broken analytics never blocks calling', () => {
  const dom = new JSDOM('<a href="tel:+19543537296">Call</a>', { runScripts: 'outside-only' });
  try {
    const w = dom.window;
    const errors = [];
    w.addEventListener('error', e => errors.push(e.error));
    w.eval(trackingSource);
    const link = w.document.querySelector('a');
    const click = () => link.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(click(), true);
    w.va = () => { throw new Error('Tracker blocked'); };
    assert.equal(click(), true);
    w.va = () => assert.fail('Cancelled link must not be tracked');
    link.addEventListener('click', event => event.preventDefault(), { once: true });
    assert.equal(click(), false);
    assert.equal(errors.length, 0);
  } finally { dom.window.close(); }
});

function loanFixture() {
  // The existing handler is not currently referenced by published pages. Exercise its
  // expected form contract without adding a new customer-facing form in this change.
  const dom = new JSDOM(`<form id="loan-request-form">
    <input name="name" value="Test Visitor"><input name="email" value="visitor@example.test">
    <input name="phone" value="5550100"><textarea name="item">Private item details</textarea>
    <input name="amount" value="100"><input name="website" value="">
    <input id="loan-photos" type="file"><button type="submit">Send</button>
  </form><p id="loan-status"></p>`, { runScripts: 'outside-only', url: 'https://example.test/' });
  const w = dom.window;
  const events = [];
  w.va = (...args) => events.push(JSON.parse(JSON.stringify(args)));
  w.eval(loanSource);
  return {
    w, events,
    form: w.document.querySelector('form'),
    status: w.document.getElementById('loan-status'),
    submit() { this.form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); },
    close() { w.close(); }
  };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('form conversion fires once after confirmed success, without any submitted fields', async () => {
  const fixture = loanFixture();
  try {
    let finish;
    fixture.w.fetch = () => new Promise(resolve => { finish = resolve; });
    fixture.submit();
    await flush();
    assert.equal(fixture.events.length, 0);
    assert.equal(fixture.form.querySelector('button').disabled, true);
    finish({ ok: true });
    await flush();
    assert.deepEqual(fixture.events, [['event', { name: 'Form Submitted', data: { form: 'loan-request' } }]]);
    assert.match(fixture.status.textContent, /Your request was sent/);
    assert.equal(fixture.form.querySelector('button').disabled, false);
  } finally { fixture.close(); }
});

for (const failure of ['http-error', 'network-error', 'invalid-photo', 'honeypot']) {
  test(`no form conversion for ${failure}`, async () => {
    const fixture = loanFixture();
    try {
      fixture.w.fetch = async () => {
        if (failure === 'network-error') throw new Error('Network unavailable');
        return { ok: failure === 'honeypot' };
      };
      if (failure === 'honeypot') fixture.form.elements.website.value = 'spam';
      if (failure === 'invalid-photo') Object.defineProperty(fixture.w.document.getElementById('loan-photos'), 'files', { value: [{ type: 'text/plain', size: 1 }] });
      fixture.submit();
      await flush();
      assert.equal(fixture.events.length, 0);
      if (failure !== 'honeypot') assert.doesNotMatch(fixture.status.textContent, /Your request was sent/);
    } finally { fixture.close(); }
  });
}

for (const tracker of ['missing', 'throwing']) {
  test(`${tracker} analytics does not break successful form submission`, async () => {
    const fixture = loanFixture();
    try {
      fixture.w.fetch = async () => ({ ok: true });
      fixture.w.va = tracker === 'missing' ? undefined : () => { throw new Error('Tracker blocked'); };
      fixture.submit();
      await flush();
      assert.match(fixture.status.textContent, /Your request was sent/);
      assert.equal(fixture.form.querySelector('button').disabled, false);
    } finally { fixture.close(); }
  });
}

test('real phone links queue one conversion in all languages at mobile and desktop widths', async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    const context = await browser.newContext();
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      // Block the actual tracker: assert the bootstrap queue without sending live events.
      if (url.hostname !== 'tracking.test' || url.pathname.startsWith('/_vercel/')) return route.abort();
      const file = path.join(root, url.pathname);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.abort();
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
      return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
    });
    await context.addInitScript(() => localStorage.setItem('fp_cookie_consent_v1', 'rejected'));
    for (const language of ['', 'es/', 'ht/']) for (const width of [375, 1280]) {
      const page = await context.newPage();
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`http://tracking.test/${language}services.html`);
      const phone = page.locator('footer a[href^="tel:"]').last();
      const href = await phone.getAttribute('href');
      await phone.click();
      const events = await page.evaluate(() => (window.vaq || []).map(args => [...args]).filter(args => args[0] === 'event'));
      assert.deepEqual(events, [['event', { name: 'Phone Click' }]], `${language} at ${width}px`);
      assert.equal(await phone.getAttribute('href'), href);
      assert.ok(page.url().endsWith('services.html'));
      await page.close();
    }
  } finally { await browser.close(); }
});

test('directions events carry only the store label and ignore address/review links', () => {
  const dom = new JSDOM(`<a href="https://maps.google.com/?cid=10855937787498129831" data-directions-location="Hollywood"><span>Directions</span></a>
    <a href="https://maps.google.com/?cid=13586308575134098794" data-directions-location="Margate">Directions</a>
    <a href="https://maps.google.com/?cid=10855937787498129831">1944 Hollywood Blvd</a>
    <a href="https://maps.google.com/?cid=10855937787498129831">Google reviews</a>
    <a href="/" data-directions-location="Unknown">Other</a>`, { runScripts: 'outside-only' });
  try {
    const w = dom.window, events = [];
    w.va = (...args) => events.push(JSON.parse(JSON.stringify(args)));
    w.eval(trackingSource);
    for (const link of w.document.querySelectorAll('a')) {
      const target = link.querySelector('span') || link;
      assert.equal(target.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })), true);
    }
    assert.deepEqual(events, [
      ['event', { name: 'Directions Click', data: { location: 'Hollywood' } }],
      ['event', { name: 'Directions Click', data: { location: 'Margate' } }]
    ]);
    const link = w.document.querySelector('a');
    link.addEventListener('click', event => event.preventDefault(), { once: true });
    link.click();
    assert.equal(events.length, 2);
    const errors = [];
    w.addEventListener('error', e => errors.push(e.error));
    for (const tracker of [undefined, () => { throw new Error('Blocked'); }]) {
      w.va = tracker;
      assert.equal(link.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })), true);
    }
    assert.equal(errors.length, 0);
  } finally { dom.window.close(); }
});

test('published directions links have the correct store and preserve external navigation in every language', () => {
  const stores = { '10855937787498129831': 'Hollywood', '13586308575134098794': 'Margate' };
  for (const language of ['', 'es', 'ht']) {
    const directory = path.join(root, language);
    for (const file of fs.readdirSync(directory).filter(file => file.endsWith('.html'))) {
      const dom = new JSDOM(fs.readFileSync(path.join(directory, file), 'utf8'));
      try {
        const d = dom.window.document;
        const expected = language ? new JSDOM(fs.readFileSync(path.join(root, file), 'utf8')).window.document.querySelectorAll('[data-directions-location]').length : null;
        if (expected !== null) assert.equal(d.querySelectorAll('[data-directions-location]').length, expected, `${language}/${file}`);
        for (const link of d.querySelectorAll('[data-directions-location]')) {
          const url = new URL(link.href);
          assert.equal(url.hostname, 'maps.google.com');
          assert.equal(link.getAttribute('data-directions-location'), stores[url.searchParams.get('cid')]);
          assert.equal(link.target, '_blank');
          assert.ok(link.relList.contains('noopener'));
        }
        if (!language) for (const link of d.querySelectorAll('a[href*="maps.google.com"]')) {
          assert.equal(link.hasAttribute('data-directions-location'), /directions/i.test(link.textContent), file);
        }
      } finally { dom.window.close(); }
    }
  }
});

test('real directions links queue store-specific conversions without blocking their new tab', async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    const context = await browser.newContext();
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'directions.test' || url.pathname.startsWith('/_vercel/')) return route.abort();
      const file = path.join(root, url.pathname);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.abort();
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
      return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
    });
    await context.addInitScript(() => localStorage.setItem('fp_cookie_consent_v1', 'rejected'));
    for (const language of ['', 'es/', 'ht/']) for (const width of [375, 1280]) {
      const page = await context.newPage();
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`http://directions.test/${language}services.html`);
      for (const location of ['Hollywood', 'Margate']) {
        const link = page.locator(`[data-directions-location="${location}"]`).last();
        const href = await link.getAttribute('href');
        const popupPromise = page.waitForEvent('popup');
        await link.click();
        const popup = await popupPromise;
        await popup.close();
        assert.equal(await link.getAttribute('href'), href);
        assert.ok(page.url().endsWith('services.html'));
      }
      assert.deepEqual(await page.evaluate(() => (window.vaq || []).map(args => [...args]).filter(args => args[0] === 'event')), [
        ['event', { name: 'Directions Click', data: { location: 'Hollywood' } }],
        ['event', { name: 'Directions Click', data: { location: 'Margate' } }]
      ]);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('CTA events use static labels and pathname only, without double-counting other events', () => {
  const dom = new JSDOM(`<a href="#locations" data-cta-label="Find a Location"><span>Translated label</span></a>
    <a href="tel:+19543537296" data-cta-label="Call">Call</a>
    <a href="https://maps.google.com/" data-cta-label="Directions" data-directions-location="Hollywood">Directions</a>
    <nav><a href="/services.html">Services</a></nav><button>Menu</button>
    <button type="submit" data-cta-label="Submit">Submit</button><a href="/" data-cta-label="">Empty</a>`,
    { runScripts: 'outside-only', url: 'https://example.test/es/index.html?email=private@example.test#secret' });
  try {
    const w = dom.window, events = [];
    w.va = (...args) => events.push(JSON.parse(JSON.stringify(args)));
    w.eval(trackingSource);
    const cta = w.document.querySelector('a');
    cta.addEventListener('click', event => event.preventDefault()); // Existing smooth scrolling.
    cta.querySelector('span').click();
    for (const element of w.document.querySelectorAll('a:not(:first-child),button')) element.click();
    assert.deepEqual(events, [
      ['event', { name: 'CTA Click', data: { label: 'Find a Location', page: '/es/index.html' } }],
      ['event', { name: 'Phone Click' }],
      ['event', { name: 'Directions Click', data: { location: 'Hollywood' } }]
    ]);
    const errors = [];
    w.addEventListener('error', event => errors.push(event.error));
    for (const tracker of [undefined, () => { throw new Error('Blocked'); }]) {
      w.va = tracker;
      cta.click();
    }
    assert.equal(errors.length, 0);
  } finally { dom.window.close(); }
});

test('all styled action buttons and service cards have stable CTA labels in every language', () => {
  let marked = 0;
  for (const language of ['', 'es', 'ht']) {
    for (const file of fs.readdirSync(path.join(root, language)).filter(file => file.endsWith('.html'))) {
      const dom = new JSDOM(fs.readFileSync(path.join(root, language, file), 'utf8'));
      const english = language ? new JSDOM(fs.readFileSync(path.join(root, file), 'utf8')) : dom;
      try {
        const d = dom.window.document;
        const labels = doc => [...doc.querySelectorAll('[data-cta-label]')].map(a => a.getAttribute('data-cta-label'));
        assert.deepEqual(labels(d), labels(english.window.document), `${language}/${file}`);
        for (const a of d.querySelectorAll('a.btn,a.btn-gold,a.btn-outline,a.cat-tile,a.card')) {
          const excluded = a.closest('nav,footer,.nav__mobile,.util-bar,.breadcrumb,.language-switcher') || /^tel:/i.test(a.getAttribute('href')) || a.hasAttribute('data-directions-location');
          assert.equal(a.hasAttribute('data-cta-label'), !excluded, `${language}/${file}: ${a.textContent.trim()}`);
        }
        for (const a of d.querySelectorAll('[data-cta-label]')) {
          marked++;
          assert.equal(a.tagName, 'A');
          assert.ok(a.getAttribute('data-cta-label').length <= 255);
          assert.ok(!a.closest('form,nav,footer,.nav__mobile,.util-bar,.language-switcher'));
          if (!language) assert.equal(a.getAttribute('data-cta-label'), (a.querySelector('h3,.cat-tile__name') || a).textContent.replace(/\s+/g, ' ').trim());
        }
      } finally { dom.window.close(); if (english !== dom) english.window.close(); }
    }
  }
  assert.ok(marked > 100);
});

test('real CTA clicks preserve smooth scroll and page navigation in all languages', async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    const context = await browser.newContext();
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'cta.test' || url.pathname.startsWith('/_vercel/')) return route.abort();
      const file = path.join(root, url.pathname);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.abort();
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
      return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
    });
    await context.addInitScript(() => {
      localStorage.setItem('fp_cookie_consent_v1', 'rejected');
      window.va = (...args) => {
        const events = JSON.parse(sessionStorage.getItem('test-events') || '[]');
        events.push(args);
        sessionStorage.setItem('test-events', JSON.stringify(events));
      };
    });
    for (const language of ['', 'es/', 'ht/']) for (const width of [375, 1280]) {
      const page = await context.newPage();
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`http://cta.test/${language}index.html?private=omit#top`);
      await page.locator('.hero [data-cta-label="Find Your Location"]').click();
      await page.waitForFunction(() => scrollY > 300);
      assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('test-events'))), [
        ['event', { name: 'CTA Click', data: { label: 'Find Your Location', page: `/${language}index.html` } }]
      ]);
      await page.goto(`http://cta.test/${language}services.html`);
      await page.locator('a[data-cta-label="How It Works"]').click();
      await page.waitForURL(`**/${language}how-it-works.html`);
      const events = await page.evaluate(() => JSON.parse(sessionStorage.getItem('test-events')));
      assert.equal(events.length, 2);
      assert.deepEqual(events[1], ['event', { name: 'CTA Click', data: { label: 'How It Works', page: `/${language}services.html` } }]);
      await page.close();
    }
  } finally { await browser.close(); }
});
