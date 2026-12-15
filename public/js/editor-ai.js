// The editor's AI boxes (web/admin/ai.ts). Sends the request with a fresh id
// (a double click returns the same job), polls the job every 2 seconds, shows
// its real stage, and offers the result: view it in the canvas, apply it to
// the draft (a normal form post, one undo step), or leave it. Builds DOM with
// textContent only.
(function () {
  'use strict';
  var frame = document.querySelector('.ed-frame');
  var original = frame ? frame.getAttribute('src') : '';
  var en = document.documentElement.lang.startsWith('en');
  var previewing = false;
  function rid() {
    var a = new Uint8Array(12); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  // Why AI can't be used right now, or ''. Saving moves the draft on, so a result made before it must be asked for again.
  function blocked(hasResult) {
    if (document.body.hasAttribute('data-editor-dirty')) {
      return hasResult ? (en ? 'You have unsaved changes. Save them, then ask the AI again.' : 'Tem alterações por guardar. Guarde-as e peça de novo à IA.')
        : (en ? 'Save your changes before using AI.' : 'Guarde as suas alterações antes de usar a IA.');
    }
    if (document.body.hasAttribute('data-style-pending')) {
      return hasResult ? (en ? 'Cancel the style preview first, or save it and ask the AI again.' : 'Cancele primeiro a pré-visualização do estilo, ou guarde-a e peça de novo à IA.')
        : (en ? 'Save or cancel the style preview first.' : 'Guarde ou cancele a pré-visualização do estilo primeiro.');
    }
    return '';
  }
  // Shows a proposal (its button is the only one pressed), or the draft when there is none.
  function show(frameQuery, pressed) {
    if (!frame || (!frameQuery && !previewing)) return;
    var src = original;
    if (frameQuery) {
      var u = new URL(original, location.href);
      u.searchParams.delete('family');
      Object.keys(frameQuery).forEach(function (k) { u.searchParams.set(k, frameQuery[k]); });
      src = u.pathname + u.search + u.hash;
    }
    previewing = Boolean(frameQuery);
    document.querySelectorAll('.ed-ai [data-proposal]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === pressed)); });
    frame.setAttribute('src', src);
    document.dispatchEvent(new CustomEvent('ai-preview', { detail: previewing }));
  }
  function endPreview() { show(null); }
  document.querySelector('[data-end-preview]')?.addEventListener('click', endPreview);
  document.addEventListener('exit-ai-preview', endPreview); // editor.js, when the tab changes
  document.querySelectorAll('.ed-ai').forEach(function (box) {
    var form = box.querySelector('form'), status = box.querySelector('.ed-ai-status'), out = box.querySelector('.ed-ai-result');
    var button = form.querySelector('button[type="submit"]'), pane = box.closest('.ed-pane');
    var timer = null, job = null, note = '';
    var run = 0; // Goes up with each request or cancellation: older answers are ignored.
    function say(text) { status.hidden = !text; status.textContent = text || ''; }
    function clear() { while (out.firstChild) out.removeChild(out.firstChild); out.hidden = true; }
    function idle() { button.disabled = false; button.removeAttribute('aria-busy'); }
    function active(j) { return j.status === 'queued' || j.status === 'running'; }
    function next() { clearTimeout(timer); timer = null; note = ''; return ++run; }
    // The server binds proposals to the original draft revision. Do not
    // refresh their apply tokens or let a late poll show an obsolete result.
    document.addEventListener('editor-draft-saved', function () {
      if (out.hidden && !button.disabled) return;
      next();
      idle();
      clear();
      endPreview();
      say(en ? 'Draft updated. Ask again for a new preview.' : 'Rascunho atualizado. Peça uma nova pré-visualização.');
    });
    function csrf() { return form.querySelector('input[name="_csrf"]').value; }
    function token(name) { var i = document.querySelector('input[name="' + name + '"]'); return i ? i.value : ''; }
    function applyForm(id, n, label) {
      var f = document.createElement('form');
      f.method = 'post'; f.action = '/admin/site/ai/jobs/' + id + '/apply';
      [['_csrf', csrf()], ['n', String(n)], ['draft', token('draft')], ['rev', token('rev')]].forEach(function (p) {
        var i = document.createElement('input'); i.type = 'hidden'; i.name = p[0]; i.value = p[1]; f.appendChild(i);
      });
      var b = document.createElement('button'); b.type = 'submit'; b.className = 'mc-btn mc-btn-sm'; b.textContent = label;
      f.appendChild(b);
      f.addEventListener('submit', function (e) {
        var why = blocked(true);
        if (why) { e.preventDefault(); say(why); }
      });
      return f;
    }
    function cancel(c) {
      var mine = next();
      c.disabled = true;
      post('/admin/site/ai/jobs/' + job + '/cancel', {}).then(function (j) {
        if (mine !== run) return;
        if (!j.id) throw new Error();
        update(j, mine, true);
      }).catch(function () {
        if (mine !== run) return;
        // The job may still be running: say so and keep following it.
        note = en ? 'Could not cancel. Check your connection and try again.' : 'Não foi possível cancelar. Verifique a ligação e tente de novo.';
        say(note); c.disabled = false;
        timer = setTimeout(poll, 2000, mine);
      });
    }
    function render(j, quiet) {
      clear();
      if (active(j)) {
        say([note, j.message].filter(Boolean).join(' '));
        var c = document.createElement('button'); c.type = 'button'; c.className = 'mc-btn mc-btn-quiet mc-btn-sm'; c.textContent = box.getAttribute('data-cancel');
        c.addEventListener('click', function () { cancel(c); });
        out.appendChild(c); out.hidden = false;
        return;
      }
      idle();
      say(j.message || '');
      if (j.status !== 'done') return;
      var list = document.createElement('ul'); list.className = 'ed-ai-list';
      var items = j.proposals || [{ n: 0, name: '', why: j.declined || '' }];
      function view(p, v) {
        var why = blocked(true);
        if (why) { say(why); return; }
        say(j.message || '');
        show({ ai: j.id, n: String(p.n) }, v);
      }
      items.forEach(function (p) {
        var li = document.createElement('li');
        if (p.name) { var h = document.createElement('strong'); h.textContent = p.palette ? p.name + ' · ' + p.palette : p.name; li.appendChild(h); }
        if (p.why) { var w = document.createElement('p'); w.textContent = p.why; li.appendChild(w); }
        var row = document.createElement('div'); row.className = 'ed-ai-actions';
        var v = document.createElement('button'); v.type = 'button'; v.className = 'mc-btn mc-btn-secondary mc-btn-sm'; v.textContent = box.getAttribute('data-view');
        v.dataset.proposal = String(p.n); v.setAttribute('aria-pressed', 'false');
        v.addEventListener('click', function () { view(p, v); });
        row.appendChild(v); row.appendChild(applyForm(j.id, p.n, box.getAttribute('data-use')));
        li.appendChild(row); list.appendChild(li);
      });
      var no = document.createElement('button'); no.type = 'button'; no.className = 'mc-btn mc-btn-quiet mc-btn-sm'; no.textContent = box.getAttribute('data-discard');
      no.addEventListener('click', function () { clear(); say(''); endPreview(); });
      out.appendChild(list); out.appendChild(no); out.hidden = false;
      // Show the first result, unless the owner cancelled or moved to another tab meanwhile.
      if (items.length && !quiet && !(pane && pane.hidden)) view(items[0], list.querySelector('[data-proposal]'));
    }
    function update(j, mine, quiet) {
      render(j, quiet);
      if (active(j)) timer = setTimeout(poll, 2000, mine);
    }
    function poll(mine, failures = 0) {
      fetch('/admin/site/ai/jobs/' + job, { credentials: 'same-origin', headers: { accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function (j) { if (mine === run) update(j, mine); })
        .catch(function () {
          if (mine !== run) return;
          if (failures < 3) {
            say(en ? 'Reconnecting…' : 'A restabelecer a ligação…');
            timer = setTimeout(poll, 1000 * (2 ** failures), mine, failures + 1);
            return;
          }
          idle();
          say(box.getAttribute('data-failed'));
        });
    }
    function post(url, extra) {
      var data = new URLSearchParams(new FormData(form));
      ['draft', 'rev'].forEach(function (k) { data.set(k, token(k)); });
      Object.keys(extra).forEach(function (k) { data.set(k, extra[k]); });
      return fetch(url, { method: 'POST', body: data, credentials: 'same-origin', headers: { accept: 'application/json' } })
        .then(function (r) { return r.json().catch(function () { return { status: 'failed', message: box.getAttribute('data-failed') }; }); });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var why = blocked(false);
      if (why) { say(why); return; }
      endPreview();
      var mine = next();
      button.disabled = true; button.setAttribute('aria-busy', 'true'); clear(); say('');
      var selected = document.body.getAttribute('data-selected') || '';
      post(form.action, { request_id: rid(), selected: box.getAttribute('data-ai') === 'edit' && selected !== '__add' ? selected : '' }).then(function (j) {
        if (mine !== run) return;
        if (!j.id) { idle(); say(j.message || box.getAttribute('data-failed')); return; }
        job = j.id;
        update(j, mine);
      }).catch(function () { if (mine === run) { idle(); say(box.getAttribute('data-failed')); } });
    });
  });
})();
