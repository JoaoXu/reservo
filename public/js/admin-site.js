// Site editor: "Copy from Portuguese" fills an English field with the
// Portuguese text next to it, as a starting point to translate. Without
// JavaScript the buttons stay hidden and the fields work as usual.
(function () {
  'use strict';
  document.querySelectorAll('.js-copy-pt').forEach(function (b) {
    b.hidden = false;
    b.addEventListener('click', function () {
      var form = b.closest('form');
      var from = form.elements.namedItem(b.dataset.from);
      var to = form.elements.namedItem(b.dataset.to);
      if (!from || !to) return;
      to.value = from.value;
      to.focus();
    });
  });
})();
