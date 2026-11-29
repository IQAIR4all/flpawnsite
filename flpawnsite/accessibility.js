(function () {
  'use strict';
  var menus = Array.from(document.querySelectorAll('.nav__menu-btn[aria-controls]'));
  function setMenu(button, open, restoreFocus) {
    var menu = document.getElementById(button.getAttribute('aria-controls'));
    menu.style.setProperty('--menu-top', Math.max(0, button.closest('.nav').getBoundingClientRect().bottom) + 'px');
    menu.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? (window.fpText ? window.fpText('Close menu') : 'Close menu') : button.dataset.closedLabel);
    if (restoreFocus) button.focus({ preventScroll: true });
  }
  window.fpToggleMenu = function (button) {
    setMenu(button, button.getAttribute('aria-expanded') !== 'true');
  };
  window.fpCloseMenus = function () { menus.forEach(function (button) { setMenu(button, false); }); };
  menus.forEach(function (button) {
    button.dataset.closedLabel = button.getAttribute('aria-label');
    document.getElementById(button.getAttribute('aria-controls')).addEventListener('click', function (event) {
      if (event.target.closest('a')) setMenu(button, false);
    });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    menus.forEach(function (button) {
      if (button.getAttribute('aria-expanded') === 'true') setMenu(button, false, true);
    });
  });
  window.addEventListener('resize', function () {
    menus.forEach(function (button) {
      if (getComputedStyle(button).display === 'none') setMenu(button, false);
      else if (button.getAttribute('aria-expanded') === 'true') setMenu(button, true);
    });
  });
  window.fpToggleFaq = function (button) {
    var open = button.getAttribute('aria-expanded') !== 'true';
    document.querySelectorAll('.faq-btn[aria-controls]').forEach(function (other) {
      var expanded = other === button && open;
      other.setAttribute('aria-expanded', String(expanded));
      other.closest('.faq-item').classList.toggle('open', expanded);
      document.getElementById(other.getAttribute('aria-controls')).hidden = !expanded;
    });
  };
})();
