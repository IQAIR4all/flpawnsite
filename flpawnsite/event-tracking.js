(function () {
  'use strict';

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
