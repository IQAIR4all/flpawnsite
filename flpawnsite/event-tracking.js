(function () {
  'use strict';

  // Shared by current and future blog-<slug> pages; never use URL queries or visitor text.
  var blogPath = /^\/(?:es\/|ht\/)?blog-([a-z0-9-]+?)(?:\.html)?\/?$/i;
  var blogMatch = window.location.pathname.match(blogPath);
  var blog = blogMatch ? blogMatch[1].slice(0, 255) : null;

  function blogEvent(name, data) {
    try {
      if (typeof window.va === 'function') window.va('event', { name: name, data: data });
    } catch (error) { /* Analytics must never interrupt reading or navigation. */ }
  }

  // Delegate from the listing so new article cards need no individual event tags.
  if (/^\/(?:es\/|ht\/)?blog(?:\.html)?\/?$/i.test(window.location.pathname)) {
    document.addEventListener('click', function (event) {
      if (event.defaultPrevented || !(event.target instanceof Element)) return;
      var link = event.target.closest('main a[href]');
      if (!link) return;
      try {
        var url = new URL(link.getAttribute('href'), window.location.href);
        var post = url.pathname.match(blogPath);
        if (url.origin !== window.location.origin || !post) return;
        blogEvent('Blog Post Click', { blog: post[1].slice(0, 255) });
      } catch (error) { /* Analytics must never interrupt opening an article. */ }
    });
  }

  if (blog) {
    blogEvent('Blog Post View', { blog: blog });
    var article = document.querySelector('main article');
    if (article) {
      var milestones = [25, 50, 75, 100];
      var reached = 0;
      var scheduled = false;
      // Measures how far through the article the reader's viewport has reached,
      // not the whole page (navigation and footer are excluded). Once per page load.
      document.addEventListener('scroll', function () {
        if (scheduled || reached === milestones.length) return;
        scheduled = true;
        window.requestAnimationFrame(function () {
          scheduled = false;
          if (document.visibilityState === 'hidden') return;
          var rect = article.getBoundingClientRect();
          if (rect.height <= 0) return;
          var progress = (window.innerHeight - rect.top) / rect.height * 100;
          while (reached < milestones.length && progress >= milestones[reached]) {
            blogEvent('Blog Read Progress', { blog: blog, percent: milestones[reached++] });
          }
        });
      }, { passive: true });
    }

    document.addEventListener('click', function (event) {
      if (event.defaultPrevented || !(event.target instanceof Element)) return;
      var link = event.target.closest('main a[href]');
      if (!link || link.hasAttribute('data-cta-label') ||
          link.hasAttribute('data-directions-location')) return;
      try {
        var url = new URL(link.getAttribute('href'), window.location.href);
        if (!/^https?:$/.test(url.protocol)) return;
        // Same-page anchors are not article referrals; external links send only a hostname.
        if (url.origin === window.location.origin && url.pathname === window.location.pathname) return;
        var destination = url.origin === window.location.origin ? url.pathname : url.hostname;
        blogEvent('Blog Link Click', { blog: blog, destination: destination.slice(0, 255) });
      } catch (error) { /* Ignore invalid links without changing their behavior. */ }
    });
  }

  // Capture explicit CTAs before the site's smooth-scroll handlers prevent default.
  // Labels are static markup, not visitor-entered text; omit query strings and hashes.
  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    var link = event.target.closest('a[data-cta-label][href]');
    if (!link || /^tel:/i.test(link.getAttribute('href')) ||
        link.hasAttribute('data-directions-location')) return;
    var label = link.getAttribute('data-cta-label');
    if (!label) return;
    try {
      if (typeof window.va === 'function') {
        window.va('event', { name: 'CTA Click', data: {
          label: label.slice(0, 255), page: window.location.pathname.slice(0, 255)
        } });
      }
    } catch (error) { /* Analytics must never interrupt navigation. */ }
  }, true);

  // Delegate so phone and directions links, including nested icons, are covered.
  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    var link = event.target.closest('a[href]');
    if (!link) return;
    var payload;
    if (/^tel:/i.test(link.getAttribute('href'))) {
      payload = { name: 'Phone Click' };
    } else {
      var location = link.getAttribute('data-directions-location');
      if (location !== 'Hollywood' && location !== 'Margate') return;
      payload = { name: 'Directions Click', data: { location: location } };
    }
    if (blog) {
      payload.data = payload.data || {};
      payload.data.blog = blog;
    }
    try {
      if (typeof window.va === 'function') window.va('event', payload);
    } catch (error) { /* Analytics must never interrupt the link. */ }
  });
})();
