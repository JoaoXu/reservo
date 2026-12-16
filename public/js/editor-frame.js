// Runs only inside the site editor's preview frame (/?preview=1&edit=1).
// Taps select a section instead of following links; the editor is told which
// one. The editor can mirror typed text into the page before it is saved.
(function () {
  'use strict';
  if (window.parent === window) return;
  var origin = location.origin;
  var selected = null;

  function send(msg) { window.parent.postMessage(Object.assign({ mc: true }, msg), origin); }

  function select(el, notify, field) {
    if (selected) selected.classList.remove('mc-selected');
    selected = el;
    if (!el) return;
    el.classList.add('mc-selected');
    if (notify) send({ type: 'select', id: el.getAttribute('data-mc-section'), field: field });
  }

  function byId(id) { return document.querySelector('[data-mc-section="' + CSS.escape(id) + '"]'); }

  // Scroll this page only: scrollIntoView would also scroll the editor around the frame.
  function scrollToEl(el, smooth) {
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  }

  // Capture phase: no link, button or form inside the preview does anything but select.
  function activate(e) {
    if (e.target.closest('.mc-inline')) return;
    if (document.activeElement?.matches('.mc-inline')) document.activeElement.blur();
    var el = e.target.closest('[data-mc-section]');
    e.preventDefault();
    e.stopPropagation();
    var target = e.target.closest('[data-mc-field], .hero-title, .hero-intro, .section-title, .about p');
    var field = target && (target.dataset.mcField || (target.matches('.hero-title') ? 'headline' :
      target.matches('.hero-intro') ? 'intro' : target.matches('.section-title') ? 'title' : 'body'));
    if (!el) return;
    // A synchronous handoff keeps the original tap's keyboard activation on phones.
    if (field && window.frameElement && !new URLSearchParams(location.search).has('ai') &&
        !new URLSearchParams(location.search).has('family')) {
      var edit = new CustomEvent('mc-inline', { cancelable: true, detail: {
        id: el.dataset.mcSection, field: field, target: target
      } });
      if (!window.frameElement.dispatchEvent(edit)) { select(el, false); return; }
    }
    select(el, true, field);
  }
  var ignoreClickUntil = 0, downAt = 0;
  document.addEventListener('click', function (e) {
    // The click that may follow a long press selects nothing (and follows no link).
    if (e.timeStamp < ignoreClickUntil && !e.target.closest('.mc-inline')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    activate(e);
  }, true);
  // Mobile WebKit may skip click on non-interactive text. Only consume a
  // stationary single tap, leaving native scroll, pinch and text selection alone.
  var tap;
  document.addEventListener('touchstart', function (e) {
    tap = e.touches.length === 1 ? e.touches[0] : null;
    downAt = e.timeStamp;
    ignoreClickUntil = 0;
  }, { passive: true, capture: true });
  function track(e) {
    var point = e.changedTouches[0];
    if (tap && (!point || tap.identifier !== point.identifier ||
        Math.hypot(point.clientX - tap.clientX, point.clientY - tap.clientY) > 8)) tap = null;
  }
  document.addEventListener('touchmove', track, { passive: true, capture: true });
  document.addEventListener('touchcancel', function () { tap = null; }, true);
  document.addEventListener('touchend', function (e) {
    track(e);
    if (tap && e.timeStamp - downAt > 500) {
      ignoreClickUntil = e.timeStamp + 700;
      tap = null;
    }
    if (tap && e.cancelable && e.target.closest('[data-mc-section]')) activate(e);
    tap = null;
  }, { passive: false, capture: true });
  document.addEventListener('submit', function (e) { e.preventDefault(); }, true);

  // Each chip takes the first free spot down its section's right edge: the usual
  // corner, beside a short line or over a photo. Without one near the top, the
  // section gets a small gutter above it. Positions are measured from the
  // section's own top, so adding or removing the gutter never changes them.
  var GAP = 6;
  function chipTop(s, chip) {
    var top = s.getBoundingClientRect().top + s.clientTop;
    var side = chip.getBoundingClientRect(), height = chip.offsetHeight;
    var taken = [];
    function add(r) {
      if (r.width && r.height && r.right + GAP > side.left && r.left - GAP < side.right) {
        taken.push({ top: r.top - top - GAP, bottom: r.bottom - top + GAP });
      }
    }
    var range = document.createRange();
    var texts = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      if (!texts.currentNode.data.trim() || chip.contains(texts.currentNode)) continue;
      range.selectNodeContents(texts.currentNode);
      Array.prototype.forEach.call(range.getClientRects(), add);
    }
    Array.prototype.forEach.call(s.querySelectorAll('a, button, summary, input, select, textarea'), function (el) {
      if (el !== chip) add(el.getBoundingClientRect());
    });
    taken.sort(function (a, b) { return a.top - b.top; });
    var room = s.clientHeight - height;
    var y = Math.min(10, room);
    taken.forEach(function (r) { if (r.top < y + height && r.bottom > y) y = r.bottom; });
    return y >= 0 && y <= Math.min(room, window.innerHeight * 0.6) ? y : null;
  }
  function placeChips() {
    // Nothing moves while the owner types; the end of inline editing places them again.
    if (document.querySelector('.mc-inline')) return;
    Array.prototype.map.call(document.querySelectorAll('.mc-chip'), function (chip) {
      return { chip: chip, top: chipTop(chip.parentElement, chip) };
    }).forEach(function (p) {
      p.chip.parentElement.classList.toggle('mc-gutter', p.top === null);
      p.chip.style.top = p.top === null ? '' : p.top + 'px';
    });
  }
  var placing = 0;
  function placeSoon() {
    if (!placing) placing = requestAnimationFrame(function () { placing = 0; placeChips(); });
  }
  // Text, style, size, fonts and the entrance animation can all move the words.
  function watchChips() {
    new MutationObserver(placeSoon).observe(document, { childList: true, characterData: true, subtree: true });
    var sizes = new ResizeObserver(placeSoon);
    Array.prototype.forEach.call(document.querySelectorAll('[data-mc-section]'), function (s) { sizes.observe(s); });
    document.addEventListener('animationend', placeSoon);
    if (document.fonts) document.fonts.addEventListener('loadingdone', placeSoon);
  }

  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || e.origin !== origin || !e.data || !e.data.mc) return;
    var m = e.data;
    var el = m.id ? byId(m.id) : null;
    if (m.type === 'select') { select(el, false); if (el) scrollToEl(el, m.smooth); }
    // Live text: plain text only, into the element the editor names (a fixed list of selectors).
    if (m.type === 'text' && el) {
      var target = el.querySelector(m.selector);
      if (target && target.dataset.mcField === 'body') {
        target.replaceChildren();
        if (m.value) m.value.split(/\n{2,}/).forEach(function (part) {
          var p = document.createElement('p');
          part.split('\n').forEach(function (line, i) {
            if (i) p.appendChild(document.createElement('br'));
            p.append(line);
          });
          target.appendChild(p);
        });
      } else if (target) target.textContent = m.value;
    }
    // Touch screens have no hover: each section gets a visible «Edit» chip (label from the editor).
    if (m.type === 'chips' && window.matchMedia('(hover: none)').matches && !document.querySelector('.mc-chip')) {
      Array.prototype.forEach.call(document.querySelectorAll('[data-mc-section]'), function (s) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'mc-chip';
        b.textContent = m.label;
        s.appendChild(b);
      });
      placeChips();
      watchChips();
      // A gutter higher up may have pushed the restored section down.
      if (selected && document.querySelector('.mc-gutter')) scrollToEl(selected, false);
    }
  });

  // After a reload the editor asks for the section it was on (#mc-<id>).
  var start = location.hash.indexOf('#mc-') === 0 ? byId(location.hash.slice(4)) : null;
  if (start) { select(start, false); scrollToEl(start, false); }
  send({ type: 'ready', at: performance.now() });
})();
