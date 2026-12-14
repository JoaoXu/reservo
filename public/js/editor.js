// The visual editor around the preview frame (see src/web/admin/editor.ts).
// Selecting a section (in the frame or the outline) shows its form; typing
// mirrors plain text into the preview; saving posts the form to its usual
// handler and reloads the frame at the same section. Structural actions
// (move, hide, duplicate, delete, undo, add, publish) are ordinary form posts
// that come back to the editor. On phones the panel is a bottom sheet.
(function () {
  'use strict';
  var body = document.body;
  var frame = document.querySelector('.ed-frame');
  var panel = document.querySelector('.ed-panel');
  var status = document.querySelector('.ed-status');
  if (!frame || !panel) return;
  var origin = location.origin;
  var phone = window.matchMedia('(max-width: 767px)');
  var dirty = false;

  // Text fields shown in the preview while typing: field name -> element inside the section.
  // The preview is in the site's main language (body[data-lang]), so those are the fields mirrored.
  var lang = body.getAttribute('data-lang') || 'pt';
  var LIVE = {};
  var legacySelectors = { headline: '.hero-title', intro: '.hero-intro', title: '.section-title', body: '.about p' };
  ['headline', 'intro', 'title', 'body', 'note', 'text'].forEach(function (field) {
    var selector = '[data-mc-field="' + field + '"]';
    if (legacySelectors[field]) selector += ', ' + legacySelectors[field];
    LIVE['f.' + field + '_' + lang] = selector;
  });

  function post(msg) { if (frame.contentWindow) frame.contentWindow.postMessage(Object.assign({ mc: true }, msg), origin); }
  function q(sel, root) { return (root || document).querySelector(sel); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function sheet(state) { body.setAttribute('data-sheet', state); }

  function showTab(name) {
    body.setAttribute('data-tab', name);
    all('[data-tab][role="tab"]').forEach(function (b) { b.setAttribute('aria-selected', b.getAttribute('data-tab') === name ? 'true' : 'false'); });
    all('.ed-pane').forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== name; });
  }

  function select(id, fromFrame) {
    showTab('sections');
    body.setAttribute('data-selected', id || '');
    all('.ed-section').forEach(function (s) { s.hidden = s.getAttribute('data-for') !== id; });
    var outline = q('.ed-outline');
    if (outline) outline.hidden = !!id;
    all('[data-select]').forEach(function (b) { if (b.closest('.ed-list')) b.setAttribute('aria-current', b.getAttribute('data-select') === id ? 'true' : 'false'); });
    // On a phone the open sheet covers the lower part of the preview: bring the section to the top.
    if (id && id !== '__add' && (!fromFrame || phone.matches)) post({ type: 'select', id: id, smooth: true });
    if (!id) post({ type: 'select', id: null });
    panel.scrollTop = 0;
    if (phone.matches && id) sheet('open');
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== origin || e.source !== frame.contentWindow || !e.data || !e.data.mc) return;
    if (e.data.type === 'select' && e.data.id) select(e.data.id, true);
    if (e.data.type === 'ready') post({ type: 'chips', label: body.getAttribute('data-edit-label') });
  });

  // Choosing from the panel keeps the sheet open (back to the list included).
  all('[data-select]').forEach(function (b) { b.addEventListener('click', function () { select(b.getAttribute('data-select'), false); if (phone.matches) sheet('open'); }); });
  all('[data-tab][role="tab"]').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); if (b.getAttribute('data-tab') === 'sections') select('', false); if (phone.matches) sheet('open'); });
  });
  var grip = q('.ed-grip');
  if (grip) grip.addEventListener('click', function () { sheet(body.getAttribute('data-sheet') === 'open' ? 'peek' : 'open'); });

  function say(text) { if (status) status.textContent = text; }

  // Reload the draft page in the frame and come back to the section. Changing only the
  // #hash would scroll, not reload, so the hash is set first and the page reloaded.
  function reloadFrame(id) {
    var w = frame.contentWindow;
    var page = frame.getAttribute('src').split('#')[0];
    var target = page + (id ? '#mc-' + id : '');
    try {
      if (w && w.location.pathname + w.location.search === page) { w.history.replaceState(null, '', target); w.location.reload(); return; }
    } catch (e) { /* not loaded yet: fall through */ }
    frame.setAttribute('src', target);
  }

  // The saved editor page (the handler's redirect) carries the new draft state: copy its
  // status line, the publish button and the publish dialog's count (text only).
  function syncFrom(doc) {
    var st = q('.ed-status', doc);
    if (st) say(st.textContent);
    var pubNew = q('[data-open="publish"]', doc), pubOld = q('[data-open="publish"]');
    if (pubNew && pubOld) pubOld.disabled = pubNew.disabled;
    var dNew = q('#publish .mc-dialog-body p', doc), dOld = q('#publish .mc-dialog-body p');
    if (dNew && dOld) dOld.textContent = dNew.textContent;
    // Every form on this page was made from the draft as it was; after a save
    // they take the new state, or the next save here would be refused as stale.
    ['draft', 'rev'].forEach(function (name) {
      var fresh = q('input[name="' + name + '"]', doc);
      if (fresh) all('input[name="' + name + '"]').forEach(function (i) { i.value = fresh.value; });
    });
    ['undo', 'redo'].forEach(function (step) {
      var sel = 'form[action="/admin/site/' + step + '"] button', bNew = q(sel, doc), bOld = q(sel);
      if (bNew && bOld) bOld.disabled = bNew.disabled;
    });
  }

  // The draft changed elsewhere since this page was opened: say so, and offer the way out.
  function showStale(err) {
    if (!err) return;
    var list = q('.ed-problems', err);
    if (!list) { err.textContent = body.getAttribute('data-stale'); return; }
    while (list.firstChild) list.removeChild(list.firstChild);
    var li = document.createElement('li'), a = document.createElement('a');
    li.textContent = body.getAttribute('data-stale') + ' ';
    a.href = location.href; a.textContent = body.getAttribute('data-reload');
    li.appendChild(a); list.appendChild(li);
  }

  // A refused save comes back as the section page (422) listing what is wrong.
  function showProblems(err, doc) {
    if (!err) return;
    var list = q('.ed-problems', err);
    if (list) {
      while (list.firstChild) list.removeChild(list.firstChild);
      all('.flash-error li', doc).forEach(function (li) { var x = document.createElement('li'); x.textContent = li.textContent; list.appendChild(x); });
    }
    err.hidden = false;
  }

  // Forms saved in place: section content, style and business details.
  function saveInPlace(form, id) {
    var err = q('.ed-error', form) || q('.ed-error', form.closest('.ed-section, .ed-pane') || document);
    var btn = q('button[type="submit"]', form);
    say(body.getAttribute('data-saving'));
    if (btn) btn.setAttribute('aria-busy', 'true');
    fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)), credentials: 'same-origin' })
      .then(function (r) {
        return r.text().then(function (text) {
          var doc = new DOMParser().parseFromString(text, 'text/html');
          if (r.status === 409) { showStale(err); throw new Error('stale'); }
          if (!r.ok) { showProblems(err, doc); throw new Error('HTTP ' + r.status); }
          if (err) err.hidden = true;
          dirty = false;
          syncFrom(doc);
          reloadFrame(id);
        });
      })
      .catch(function () { if (err) err.hidden = false; say(body.getAttribute('data-failed')); })
      .then(function () { if (btn) btn.removeAttribute('aria-busy'); });
  }

  all('.ed-form').forEach(function (form) {
    var id = form.getAttribute('data-for');
    form.addEventListener('input', function (e) {
      dirty = true;
      var sel = LIVE[e.target.name];
      if (sel) post({ type: 'text', id: id, selector: sel, value: e.target.value });
    });
    // A layout or a background is a visual choice: apply it at once.
    form.addEventListener('change', function (e) { if (e.target.name === 'variant' || e.target.name === 'background') saveInPlace(form, id); });
    form.addEventListener('submit', function (e) { e.preventDefault(); saveInPlace(form, id); });
  });
  // A photo's framing saves as soon as the point is placed, and the preview follows.
  all('.ed-section .js-focal').forEach(function (form) {
    var id = form.closest('.ed-section').getAttribute('data-for');
    form.addEventListener('focalchange', function () { saveInPlace(form, id); });
    form.addEventListener('submit', function (e) { e.preventDefault(); saveInPlace(form, id); });
  });
  all('.ed-pane-form form').forEach(function (form) {
    form.addEventListener('input', function () { dirty = true; });
    form.addEventListener('submit', function (e) { e.preventDefault(); saveInPlace(form, body.getAttribute('data-selected')); });
  });

  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  all('form:not(.ed-form):not(.js-focal)').forEach(function (f) { if (!f.closest('.ed-pane-form')) f.addEventListener('submit', function () { dirty = false; }); });

  // Publish dialog
  var dialog = q('#publish');
  var open = q('[data-open="publish"]');
  if (dialog && open && dialog.showModal) {
    open.addEventListener('click', function () { dialog.showModal(); });
    all('[data-close]', dialog).forEach(function (b) { b.addEventListener('click', function () { dialog.close(); }); });
  }

  all('[data-device]').forEach(function (b) {
    b.addEventListener('click', function () {
      body.classList.toggle('device-phone', b.getAttribute('data-device') === 'phone');
      all('[data-device]').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    });
  });

  var toast = q('.ed-toast');
  if (toast) setTimeout(function () { toast.hidden = true; }, 4000);

  // Start where the last action left off.
  showTab(body.getAttribute('data-tab') || 'sections');
  var start = body.getAttribute('data-selected');
  if (start) select(start, false);
  else if (phone.matches) sheet('peek');
})();
