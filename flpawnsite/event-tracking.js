(function () {
  'use strict';

  // Delegate so every phone link (including nested icons and future links) is covered.
  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    var link = event.target.closest('a[href]');
    if (!link || !/^tel:/i.test(link.getAttribute('href'))) return;
    try {
      if (typeof window.va === 'function') window.va('event', { name: 'Phone Click' });
    } catch (error) { /* Analytics must never interrupt the phone link. */ }
  });
})();
