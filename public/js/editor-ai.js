// The editor's AI boxes (web/admin/ai.ts). Sends the request with a fresh id
// (a double click returns the same job), polls the job every 2 seconds, shows
// its real stage, and offers the result: view it in the canvas, apply it to
// the draft (a normal form post, one undo step), or leave it. Builds DOM with
// textContent only.
(function () {
  'use strict';
  var frame = document.querySelector('.ed-frame');
  var original = frame ? frame.getAttribute('src') : '';
  function rid() {
    var a = new Uint8Array(12); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function show(frameQuery) {
    if (!frame) return;
    var u = new URL(original, location.href);
    u.searchParams.delete('family');
    Object.keys(frameQuery).forEach(function (k) { u.searchParams.set(k, frameQuery[k]); });
    frame.setAttribute('src', u.pathname + u.search + u.hash);
  }
  document.querySelectorAll('.ed-ai').forEach(function (box) {
    var form = box.querySelector('form'), status = box.querySelector('.ed-ai-status'), out = box.querySelector('.ed-ai-result');
    var button = form.querySelector('button[type="submit"]');
    var timer = null, job = null;
    function say(text) { status.hidden = !text; status.textContent = text || ''; }
    function clear() { while (out.firstChild) out.removeChild(out.firstChild); out.hidden = true; }
    function csrf() { return form.querySelector('input[name="_csrf"]').value; }
    function token(name) { var i = document.querySelector('input[name="' + name + '"]'); return i ? i.value : ''; }
    function applyForm(n, label) {
      var f = document.createElement('form');
      f.method = 'post'; f.action = '/admin/site/ai/jobs/' + job + '/apply';
      [['_csrf', csrf()], ['n', String(n)], ['draft', token('draft')], ['rev', token('rev')]].forEach(function (p) {
        var i = document.createElement('input'); i.type = 'hidden'; i.name = p[0]; i.value = p[1]; f.appendChild(i);
      });
      var b = document.createElement('button'); b.type = 'submit'; b.className = 'mc-btn mc-btn-sm'; b.textContent = label;
      f.appendChild(b);
      return f;
    }
    function render(j) {
      clear();
      if (j.status === 'queued' || j.status === 'running') {
        say(j.message);
        var c = document.createElement('button'); c.type = 'button'; c.className = 'mc-btn mc-btn-quiet mc-btn-sm'; c.textContent = box.getAttribute('data-cancel');
        c.addEventListener('click', function () { post('/admin/site/ai/jobs/' + j.id + '/cancel', {}).then(done); });
        out.appendChild(c); out.hidden = false;
        return;
      }
      button.removeAttribute('aria-busy'); button.disabled = false;
      say(j.message || '');
      if (j.status !== 'done') return;
      var list = document.createElement('ul'); list.className = 'ed-ai-list';
      var items = j.proposals || [{ n: 0, name: '', why: j.declined || '' }];
      items.forEach(function (p) {
        var li = document.createElement('li');
        if (p.name) { var h = document.createElement('strong'); h.textContent = p.name; li.appendChild(h); }
        if (p.why) { var w = document.createElement('p'); w.textContent = p.why; li.appendChild(w); }
        var row = document.createElement('div'); row.className = 'ed-ai-actions';
        var v = document.createElement('button'); v.type = 'button'; v.className = 'mc-btn mc-btn-secondary mc-btn-sm'; v.textContent = box.getAttribute('data-view');
        v.addEventListener('click', function () { show({ ai: j.id, n: String(p.n) }); });
        row.appendChild(v); row.appendChild(applyForm(p.n, box.getAttribute('data-use')));
        li.appendChild(row); list.appendChild(li);
      });
      var no = document.createElement('button'); no.type = 'button'; no.className = 'mc-btn mc-btn-quiet mc-btn-sm'; no.textContent = box.getAttribute('data-discard');
      no.addEventListener('click', function () { clear(); say(''); show({}); });
      out.appendChild(list); out.appendChild(no); out.hidden = false;
      show({ ai: j.id, n: '0' });
    }
    function done(j) { if (timer) clearTimeout(timer); timer = null; render(j); }
    function poll() {
      fetch('/admin/site/ai/jobs/' + job, { credentials: 'same-origin', headers: { accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function (j) { if (j.status === 'queued' || j.status === 'running') { render(j); timer = setTimeout(poll, 2000); } else done(j); })
        .catch(function () { button.disabled = false; button.removeAttribute('aria-busy'); say(box.getAttribute('data-failed')); });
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
      button.disabled = true; button.setAttribute('aria-busy', 'true'); clear();
      var selected = document.body.getAttribute('data-selected') || '';
      post(form.action, { request_id: rid(), selected: box.getAttribute('data-ai') === 'edit' && selected !== '__add' ? selected : '' }).then(function (j) {
        if (!j.id) { button.disabled = false; button.removeAttribute('aria-busy'); say(j.message || box.getAttribute('data-failed')); return; }
        job = j.id;
        if (j.status === 'queued' || j.status === 'running') { render(j); timer = setTimeout(poll, 2000); } else done(j);
      });
    });
  });
})();
