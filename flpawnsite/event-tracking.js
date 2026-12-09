(function () {
  'use strict';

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
    try {
      if (typeof window.va === 'function') window.va('event', payload);
    } catch (error) { /* Analytics must never interrupt the link. */ }
  });
})();
