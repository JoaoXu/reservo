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
  var dirty = new Map();
  var edits = 0; // Edit versions are never reused.
  var queue = Promise.resolve(); // One save at a time: they all share the draft revision.
  var queued = new Map(); // form -> the latest values waiting or being sent
  var saves = new WeakMap(); // form -> successful saves
  var pendingReload = null;

  // Text fields shown in the preview while typing: field name -> element inside the section.
  // The preview is in the site's main language (body[data-lang]), so those are the fields mirrored.
  var lang = body.getAttribute('data-lang') || 'pt';
  var LIVE = {};
  var legacySelectors = { headline: '.hero-title', intro: '.hero-intro', title: '.section-title', body: '.about p' };
  ['kicker', 'headline', 'intro', 'title', 'body', 'note', 'text'].forEach(function (field) {
    var selector = '[data-mc-field="' + field + '"]';
    if (legacySelectors[field]) selector += ', ' + legacySelectors[field];
    LIVE['f.' + field + '_' + lang] = selector;
  });

  function post(msg) { if (frame.contentWindow) frame.contentWindow.postMessage(Object.assign({ mc: true }, msg), origin); }
  function q(sel, root) { return (root || document).querySelector(sel); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function sheet(state) {
    body.setAttribute('data-sheet', state);
    if (grip) grip.setAttribute('aria-expanded', String(state === 'open'));
  }

  function showTab(name) {
    if (body.dataset.tab !== name) {
      document.dispatchEvent(new Event('exit-ai-preview'));
      panel.scrollTop = 0;
    }
    body.setAttribute('data-tab', name);
    updateSave();
    all('[data-tab][role="tab"]').forEach(function (b) { b.setAttribute('aria-selected', b.getAttribute('data-tab') === name ? 'true' : 'false'); });
    all('.ed-pane').forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== name; });
  }

  function select(id, fromFrame, inline) {
    showTab('sections');
    body.setAttribute('data-selected', id || '');
    all('.ed-section').forEach(function (s) { s.hidden = s.getAttribute('data-for') !== id; });
    var outline = q('.ed-outline');
    if (outline) outline.hidden = !!id;
    all('[data-select]').forEach(function (b) { if (b.closest('.ed-list')) b.setAttribute('aria-current', b.getAttribute('data-select') === id ? 'true' : 'false'); });
    // On a phone the open sheet covers the lower part of the preview: bring the section to the top.
    if (!inline && id && id !== '__add' && (!fromFrame || phone.matches)) post({ type: 'select', id: id, smooth: true });
    if (!id) post({ type: 'select', id: null });
    panel.scrollTop = 0;
    if (phone.matches && id) sheet(inline ? 'peek' : 'open');
    updateSave();
  }

  // The actual form remains the source of truth. Never save HTML from the preview.
  var quickSave = q('[data-save-section]');
  var publish = q('[data-open="publish"]');
  var savedStatus = status.textContent;
  var canPublish = !publish.disabled;
  var unsavedLabel = document.documentElement.lang === 'en' ? 'Unsaved changes' : 'Alterações por guardar';
  function activeForm() { return q('.ed-section:not([hidden]) .ed-form'); }
  var previewPending = false;
  var aiPreview = false;
  document.addEventListener('ai-preview', function (e) {
    aiPreview = e.detail;
    body.toggleAttribute('data-ai-preview', aiPreview);
    updateSave();
  });
  document.addEventListener('style-preview', function (e) {
    previewPending = e.detail;
    body.toggleAttribute('data-style-pending', previewPending);
    updateSave();
  });
  function updateSave() {
    body.toggleAttribute('data-editor-dirty', dirty.size > 0);
    all('[role=tab][data-tab]').forEach(function (tab) {
      var pane = q('.ed-pane[data-pane="' + tab.dataset.tab + '"]');
      var changed = (tab.dataset.tab === 'style' && previewPending) ||
        (pane && Array.from(dirty.keys()).some(function (form) { return pane.contains(form); }));
      tab.toggleAttribute('data-unsaved', Boolean(changed));
    });
    var pending = body.dataset.tab === 'sections' && dirty.has(activeForm());
    quickSave.hidden = !pending;
    publish.hidden = pending;
    publish.disabled = !canPublish || dirty.size > 0 || previewPending || aiPreview;
    var message = dirty.size || previewPending ? unsavedLabel : aiPreview ?
      (document.documentElement.lang.startsWith('en') ? 'AI preview' : 'Pré-visualização da IA') : savedStatus;
    if (status.textContent !== message) say(message);
  }
  quickSave.addEventListener('click', function () {
    var form = activeForm();
    if (form && dirty.has(form)) form.requestSubmit();
  });

  frame.addEventListener('mc-inline', function (e) {
    var target = e.detail.target, id = e.detail.id;
    var name = 'f.' + e.detail.field + '_' + lang;
    var form = q('.ed-form[data-for="' + CSS.escape(id) + '"]');
    var input = LIVE[name] && form && form.elements.namedItem(name);
    if (!input || input.disabled || target.ownerDocument !== frame.contentDocument) return;
    e.preventDefault();
    select(id, true, true);
    var editor = target.ownerDocument.createElement('textarea');
    editor.className = 'mc-inline';
    editor.rows = 1;
    if (input.maxLength >= 0) editor.maxLength = input.maxLength; // -1 (no limit) would throw
    var savedBefore = saves.get(form);
    editor.setAttribute('aria-label', input.labels[0].firstChild.textContent.trim());
    var original = input.value, version = dirty.get(form), edited = input.dataset.edited;
    var previous = Array.from(target.childNodes);
    editor.value = original || target.innerText;
    var multiline = input.tagName === 'TEXTAREA';
    target.replaceChildren(editor);
    function size() {
      if (CSS.supports('field-sizing', 'content')) return;
      editor.style.height = 'auto';
      editor.style.height = editor.scrollHeight + 'px';
    }
    editor.addEventListener('input', function () {
      if (!multiline) editor.value = editor.value.replace(/[\r\n]+/g, ' ');
      input.value = editor.value;
      noteEdit(form, input);
      size();
    });
    editor.addEventListener('keydown', function (key) {
      if (key.isComposing) return;
      if (key.key === 'Escape') {
        key.preventDefault();
        input.value = original;
        // A save that landed meanwhile may hold the typed text: the original is then unsaved.
        if (saves.get(form) !== savedBefore) noteEdit(form, input);
        else {
          if (!edited) delete input.dataset.edited;
          if (version) dirty.set(form, version);
          else dirty.delete(form);
          markSection(form, !!version);
          updateSave();
        }
        editor.blur();
      } else if (key.key === 'Enter' && (!multiline || key.metaKey || key.ctrlKey)) {
        key.preventDefault();
        editor.blur();
      }
    });
    editor.addEventListener('blur', function () {
      target.replaceChildren(...previous);
      if (input.value !== original) mirror(id, input);
      // After the current tap is handled, do the reload that waited for the typing to end.
      setTimeout(function () {
        if (pendingReload === null) return;
        var at = pendingReload;
        pendingReload = null;
        reloadFrame(body.getAttribute('data-selected') || at);
      }, 0);
    }, { once: true });
    size();
    editor.focus({ preventScroll: true });
    editor.select();
    if (phone.matches) editor.scrollIntoView({ block: 'center' });
    else input.scrollIntoView({ block: 'center' });
  });

  window.addEventListener('message', function (e) {
    if (e.origin !== origin || e.source !== frame.contentWindow || !e.data || !e.data.mc) return;
    if (e.data.type === 'select' && e.data.id) {
      select(e.data.id, true);
      var name = 'f.' + e.data.field + '_' + lang;
      var form = q('.ed-section:not([hidden]) .ed-form');
      var input = LIVE[name] && form && form.elements.namedItem(name);
      if (input) {
        var details = input.closest('details');
        if (details) details.open = true;
        input.focus({ preventScroll: true });
        input.scrollIntoView({ block: 'center' });
      }
    }
    if (e.data.type === 'ready') {
      post({ type: 'chips', label: body.getAttribute('data-edit-label') });
      // Restore text still being edited when a different save refreshed the frame.
      dirty.forEach(function (_, form) {
        if (!form.matches('.ed-form')) return;
        Object.keys(LIVE).forEach(function (name) {
          var input = form.elements.namedItem(name);
          if (input && input.dataset.edited) mirror(form.dataset.for, input);
        });
      });
    }
  });

  // Choosing from the panel keeps the sheet open (back to the list included).
  var position = q('.ed-position');
  all('[data-select]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.dataset.select;
      if (id === '__add') position.value = b.dataset.position || String(position.options.length - 1);
      select(id, false);
      if (phone.matches) sheet('open');
    });
  });
  all('.ed-add-grid form').forEach(function (form) {
    form.addEventListener('submit', function () { form.elements.position.value = position.value; });
  });

  // One drop is one revision. Keep the list in place until the server accepts it.
  var rows = all('.ed-list > li');
  rows.forEach(function (row, index) {
    var handle = q('.ed-handle', row);
    var start, destination, marker, dragging;
    function move(to) {
      if (to === index || to < 0 || to >= rows.length) return;
      handle.form.elements.position.value = to;
      handle.form.requestSubmit();
    }
    handle.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      move(index + (e.key === 'ArrowUp' ? -1 : 1));
    });
    handle.addEventListener('click', function () {
      if (!dragging) q('button[data-select]', row).click();
      dragging = false;
    });
    handle.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || !e.isPrimary) return;
      start = e.clientY;
      dragging = false;
      destination = index;
      handle.setPointerCapture(e.pointerId);
    });
    function clearMarker() {
      if (marker) marker.classList.remove('ed-before', 'ed-after');
    }
    handle.addEventListener('pointermove', function (e) {
      if (!handle.hasPointerCapture(e.pointerId) || Math.abs(e.clientY - start) < 5 && !dragging) return;
      dragging = true;
      row.classList.add('ed-dragging');
      var bounds = panel.getBoundingClientRect();
      if (e.clientY < bounds.top + 40) panel.scrollTop -= 12;
      if (e.clientY > bounds.bottom - 40) panel.scrollTop += 12;
      clearMarker();
      var gap = rows.findIndex(function (r) {
        var box = r.getBoundingClientRect();
        return e.clientY < box.top + box.height / 2;
      });
      if (gap < 0) gap = rows.length;
      destination = gap > index ? gap - 1 : gap;
      marker = rows[destination];
      if (index !== destination) marker.classList.add(destination > index ? 'ed-after' : 'ed-before');
    });
    handle.addEventListener('lostpointercapture', function () {
      clearMarker();
      row.classList.remove('ed-dragging');
    });
    handle.addEventListener('pointerup', function (e) {
      if (dragging && document.elementFromPoint(e.clientX, e.clientY)?.closest('.ed-list')) move(destination);
    });
  });
  all('[data-tab][role="tab"]').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); if (b.getAttribute('data-tab') === 'sections') select('', false); if (phone.matches) sheet('open'); });
  });
  // «Ver temas»: bring the suggestions under the sticky tabs. Only the panel scrolls.
  var browse = q('[data-browse-themes]'), picks = q('#th-pick-h');
  if (browse && picks) browse.addEventListener('click', function () {
    picks.focus({ preventScroll: true });
    panel.scrollTo({
      top: panel.scrollTop + picks.getBoundingClientRect().top - q('.ed-tabs').getBoundingClientRect().bottom - 12,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
  });
  var grip = q('.ed-grip');
  if (grip) grip.addEventListener('click', function () { sheet(body.getAttribute('data-sheet') === 'open' ? 'peek' : 'open'); });

  function say(text) { if (status) status.textContent = text; }

  // Reload the draft page in the frame and come back to the section. Changing only the
  // #hash would scroll, not reload, so the hash is set first and the page reloaded.
  function reloadFrame(id) {
    var w = frame.contentWindow;
    var active = frame.contentDocument && frame.contentDocument.activeElement;
    if (active && active.matches('.mc-inline')) { pendingReload = id || ''; return; }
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
    var summaries = all('.ed-list-sub', doc);
    all('.ed-list-sub').forEach(function (item, i) {
      if (summaries[i]) item.textContent = summaries[i].textContent;
    });
    var st = q('.ed-status', doc);
    if (st) savedStatus = st.textContent;
    var pubNew = q('[data-open="publish"]', doc);
    if (pubNew) canPublish = !pubNew.disabled;
    updateSave();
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
    var style = form.matches('.th-form');
    if (style && form.inert) return;
    var version = dirty.get(form);
    // The values as they are now: later typing stays unsaved.
    var data = new URLSearchParams(new FormData(form));
    var values = new URLSearchParams(data);
    values.delete('draft');
    values.delete('rev');
    var key = version + '&' + values;
    if (queued.get(form) === key) return;
    queued.set(form, key);
    if (style) {
      form.inert = true;
      if (err) err.hidden = true;
    }
    say(body.getAttribute('data-saving'));
    if (btn) btn.setAttribute('aria-busy', 'true');
    queue = queue.then(function () { return send(); }).catch(function (e) { console.error(e); });

    function send() {
      // The draft state is read now, after the saves ahead of this one.
      ['draft', 'rev'].forEach(function (name) {
        var input = form.elements.namedItem(name);
        if (input) data.set(name, input.value);
      });
      say(body.getAttribute('data-saving'));
      return fetch(form.action, { method: 'POST', body: data, credentials: 'same-origin' })
      .then(function (r) {
        return r.text().then(function (text) {
          // Only read the returned form values. Keep its styles, images and
          // scripts inert, since the response has its own CSP nonce.
          var template = document.createElement('template');
          template.innerHTML = text;
          var doc = template.content;
          // Native form handlers redirect stale submissions to an editor page
          // with a valid token. That page must never acknowledge a failed save.
          var outcome = new URL(r.url).searchParams.get('ok');
          if (r.status === 409 || outcome === 'stale') { showStale(err); throw new Error('stale'); }
          if (!r.ok) { showProblems(err, doc); throw new Error('HTTP ' + r.status); }
          // A login redirect can also end in HTTP 200. Only acknowledge a draft response.
          if ((style && outcome !== 'look') || !q('input[name="draft"]', doc) || !q('input[name="rev"]', doc)) {
            showStale(err);
            throw new Error('missing draft revision');
          }
          if (err) err.hidden = true;
          saves.set(form, (saves.get(form) || 0) + 1);
          if (dirty.get(form) === version) {
            if (form.matches('.ed-form')) markSection(form, false);
            dirty.delete(form);
            all('[data-edited]', form).forEach(function (input) { delete input.dataset.edited; });
          }
          if (style) form.dispatchEvent(new CustomEvent('style-saved', {detail: data}));
          document.dispatchEvent(new Event('editor-draft-saved'));
          syncFrom(doc);
          reloadFrame(id);
        });
      })
      .catch(function () {
        if (err) err.hidden = false;
        if ((form === activeForm() || style) && err && form.getClientRects().length) {
          if (phone.matches) sheet('open');
          err.scrollIntoView({ block: 'center' });
        }
        say(body.getAttribute('data-failed'));
      })
      .then(function () {
        if (queued.get(form) !== key) return; // a newer save of this form is waiting
        queued.delete(form);
        if (style) form.inert = false;
        if (btn) btn.removeAttribute('aria-busy');
      });
    }
  }

  function markSection(form, unsaved) {
    var button = q('.ed-list [data-select="' + CSS.escape(form.dataset.for) + '"]');
    if (button) button.classList.toggle('ed-unsaved', unsaved);
  }
  function mirror(id, input) {
    var selector = LIVE[input.name];
    if (selector) post({ type: 'text', id: id, selector: selector, value: input.value });
  }
  function noteEdit(form, input) {
    dirty.set(form, ++edits);
    markSection(form, true);
    input.dataset.edited = 'true';
    updateSave();
  }
  all('.ed-form').forEach(function (form) {
    function designSummary() {
      var labels = all('.ed-design input:checked', form).map(function (radio) {
        return radio.closest('label').querySelector('span:last-child').textContent;
      });
      q('.ed-design summary small', form).textContent = labels.join(' · ');
    }
    designSummary();
    form.addEventListener('change', designSummary);
    var id = form.getAttribute('data-for');

    // A photo chosen on a words-only hero wouldn't show on the site: move to the layout that
    // shows it, and say so. From here on the form's layout is final (photo_layout), so the
    // server keeps the words-only one if the owner goes back to it.
    var showsPhoto = q('[data-shows-photo]', form);
    var layoutNote = q('.ed-photo-note p', form);
    var photo = chosenPhoto();
    var moved = null; // the layout and photo before the move, until it is saved
    if (showsPhoto) form.elements.namedItem('photo_layout').value = 'chosen';
    function chosenPhoto() {
      var radio = q('input[name="f.photo"]:checked', form);
      return radio ? radio.value : '';
    }
    function photoChosen() {
      var before = photo;
      photo = chosenPhoto();
      if (!showsPhoto || photo === before) return;
      var layout = q('input[name="variant"]:checked', form);
      if (moved && moved.saves === saves.get(form) && !queued.has(form) && (!photo || photo === moved.photo)) {
        // The photo went back to what it was before anything was saved: so does the layout.
        moved.layout.checked = true;
        moved = null;
        layoutNote.hidden = true;
      } else if (photo && layout && layout.matches('[data-hides-photo]')) {
        moved = { layout: layout, photo: before, saves: saves.get(form) };
        showsPhoto.checked = true;
        layoutNote.hidden = false;
      }
      designSummary();
    }
    // An upload adds its photo already selected, with no event: it counts as an edit once it lands.
    all('.picker', form).forEach(function (picker) {
      new MutationObserver(function () {
        var radio = q('input[type="radio"]:checked', picker);
        if (radio) noteEdit(form, radio);
        photoChosen();
      }).observe(picker, { childList: true });
    });

    form.addEventListener('input', function (e) {
      noteEdit(form, e.target);
      mirror(id, e.target);
      if (layoutNote && e.target.name !== 'f.photo') layoutNote.hidden = true;
    });
    // A layout or a background is a visual choice: apply it at once.
    form.addEventListener('change', function (e) {
      if (e.target.name === 'f.photo') photoChosen();
      if (e.target.name === 'variant') moved = null;
      if (e.target.name === 'variant' || e.target.name === 'background') saveInPlace(form, id);
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); saveInPlace(form, id); });
  });
  // A photo's framing saves as soon as the point is placed, and the preview follows.
  all('.ed-section .js-focal').forEach(function (form) {
    var id = form.closest('.ed-section').getAttribute('data-for');
    form.addEventListener('focalchange', function () { saveInPlace(form, id); });
    form.addEventListener('submit', function (e) { e.preventDefault(); saveInPlace(form, id); });
  });
  var styleForm = q('.th-form');
  if (styleForm) styleForm.addEventListener('submit', function (e) {
    e.preventDefault();
    saveInPlace(styleForm, '');
  });
  all('.ed-pane-form form').forEach(function (form) {
    form.addEventListener('input', function () { dirty.set(form, ++edits); updateSave(); });
    form.addEventListener('submit', function (e) { e.preventDefault(); saveInPlace(form, body.getAttribute('data-selected')); });
  });

  window.addEventListener('beforeunload', function (e) { if (dirty.size) { e.preventDefault(); e.returnValue = ''; } });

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
