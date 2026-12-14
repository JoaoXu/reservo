// Runs only inside the site editor's preview frame (/?preview=1&edit=1).
// Taps select a section instead of following links; the editor is told which
// one. The editor can mirror typed text into the page before it is saved.
(function () {
  'use strict';
  if (window.parent === window) return;
  var origin = location.origin;
  var selected = null;

  function send(msg) { window.parent.postMessage(Object.assign({ mc: true }, msg), origin); }

  function select(el, notify) {
    if (selected) selected.classList.remove('mc-selected');
    selected = el;
    if (!el) return;
    el.classList.add('mc-selected');
    if (notify) send({ type: 'select', id: el.getAttribute('data-mc-section'), kind: el.getAttribute('data-mc-type') });
  }

  function byId(id) { return document.querySelector('[data-mc-section="' + CSS.escape(id) + '"]'); }

  // Scroll this page only: scrollIntoView would also scroll the editor around the frame.
  function scrollToEl(el, smooth) {
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: smooth ? 'smooth' : 'auto' });
  }

  // Capture phase: no link, button or form inside the preview does anything but select.
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-mc-section]');
    e.preventDefault();
    e.stopPropagation();
    if (el) select(el, true);
  }, true);
  document.addEventListener('submit', function (e) { e.preventDefault(); }, true);

  window.addEventListener('message', function (e) {
    if (e.origin !== origin || !e.data || !e.data.mc) return;
    var m = e.data;
    var el = m.id ? byId(m.id) : null;
    if (m.type === 'select') { select(el, false); if (el) scrollToEl(el, m.smooth); }
    // Live text: plain text only, into the element the editor names (a fixed list of selectors).
    if (m.type === 'text' && el) {
      var target = el.querySelector(m.selector);
      if (target) target.textContent = m.value;
    }
    // Touch screens have no hover: each section gets a visible «Edit» chip (label from the editor).
    if (m.type === 'chips' && window.matchMedia('(hover: none)').matches) {
      Array.prototype.forEach.call(document.querySelectorAll('[data-mc-section]'), function (s) {
        if (s.querySelector(':scope > .mc-chip')) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'mc-chip';
        b.textContent = m.label;
        s.appendChild(b);
      });
    }
  });

  // After a reload the editor asks for the section it was on (#mc-<id>).
  var start = location.hash.indexOf('#mc-') === 0 ? byId(location.hash.slice(4)) : null;
  if (start) { select(start, false); scrollToEl(start, false); }
  send({ type: 'ready', at: performance.now() });
})();
