// The site editor around the preview frame: selecting a section shows its
// form (side panel, or bottom sheet on phones), typing mirrors text into the
// preview, saving posts the form to the existing section save and reloads the
// frame at the same section. Timings are shown in the status line.
(function () {
  'use strict';
  var frame = document.querySelector('.ed-frame');
  var panel = document.querySelector('.ed-panel');
  var status = document.querySelector('.ed-status');
  if (!frame || !panel) return;
  var origin = location.origin;
  var current = null;
  var savedAt = 0;

  // Fields whose text can be shown in the preview while typing: name -> element in the section.
  var LIVE = { 'f.headline_pt': '.hero-title', 'f.intro_pt': '.hero-intro', 'f.title_pt': '.section-title' };

  function post(msg) { frame.contentWindow.postMessage(Object.assign({ mc: true }, msg), origin); }
  function formFor(id) { return document.querySelector('.ed-form[data-for="' + CSS.escape(id) + '"]'); }

  function show(id, fromFrame) {
    current = id;
    document.querySelectorAll('.ed-form').forEach(function (f) { f.hidden = f.getAttribute('data-for') !== id; });
    document.querySelectorAll('[data-select]').forEach(function (b) { b.setAttribute('aria-current', b.getAttribute('data-select') === id ? 'true' : 'false'); });
    panel.classList.toggle('has-form', !!id);
    document.body.classList.toggle('sheet-open', !!id);
    if (id && !fromFrame) post({ type: 'select', id: id, smooth: true });
    var f = id && formFor(id);
    if (f) f.scrollTop = 0;
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== origin || e.source !== frame.contentWindow || !e.data || !e.data.mc) return;
    if (e.data.type === 'select') show(e.data.id, true);
    if (e.data.type === 'ready' && savedAt) {
      status.textContent = status.getAttribute('data-saved') + ' · ' + Math.round(performance.now() - savedAt) + ' ms';
      savedAt = 0;
    }
  });

  document.querySelectorAll('[data-select]').forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-select'), false); });
  });
  document.querySelectorAll('.ed-close').forEach(function (b) {
    b.addEventListener('click', function () { show(null, false); post({ type: 'select', id: null }); });
  });

  document.querySelectorAll('.ed-form').forEach(function (form) {
    var id = form.getAttribute('data-for');
    form.addEventListener('input', function (e) {
      var sel = LIVE[e.target.name];
      if (sel) post({ type: 'text', id: id, selector: sel, value: e.target.value });
    });
    // A layout is a visual choice: apply it at once.
    form.addEventListener('change', function (e) { if (e.target.name === 'variant') save(form, id); });
    form.addEventListener('submit', function (e) { e.preventDefault(); save(form, id); });
  });

  function save(form, id) {
    var err = form.querySelector('.ed-error');
    status.setAttribute('data-saved', status.getAttribute('data-saving-done') || 'Guardado');
    status.textContent = '…';
    var started = performance.now();
    fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)), credentials: 'same-origin', headers: { accept: 'text/html' } })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        if (err) err.hidden = true;
        status.setAttribute('data-saved', 'Guardado no rascunho (' + Math.round(performance.now() - started) + ' ms + pré-visualização)');
        savedAt = performance.now();
        frame.src = frame.src.split('#')[0] + '#mc-' + id;
        frame.contentWindow.location.reload();
      })
      .catch(function () { if (err) err.hidden = false; status.textContent = 'Não guardado'; });
  }

  document.querySelectorAll('[data-device]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.body.classList.toggle('device-phone', b.getAttribute('data-device') === 'phone');
      document.querySelectorAll('[data-device]').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    });
  });
})();
