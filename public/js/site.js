// A business's site on a design family (public/css/families). Two small things:
// the phone's fixed booking button shows only while none of the page's own
// booking buttons is in view, and the phone menu closes when a link is chosen.
(function () {
  'use strict';
  var sticky = document.querySelector('.f-sticky');
  if (sticky) {
    var marks = document.querySelectorAll('[data-book]');
    if (!marks.length || !('IntersectionObserver' in window)) sticky.classList.add('is-on');
    else {
      var seen = new Set();
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { if (e.intersectionRatio >= 0.9) seen.add(e.target); else seen.delete(e.target); });
        sticky.classList.toggle('is-on', seen.size === 0);
      }, { threshold: 0.9 });
      marks.forEach(function (m) { io.observe(m); });
    }
  }
  document.querySelectorAll('.f-menu').forEach(function (menu) {
    menu.addEventListener('click', function (e) {
      if (e.target instanceof Element && e.target.closest('nav a')) menu.removeAttribute('open');
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') menu.removeAttribute('open'); });
  });
})();
