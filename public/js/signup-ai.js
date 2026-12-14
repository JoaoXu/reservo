// AI proposals in the sign-up wizard (web/signup-ai.ts). Asks with a fresh
// request id (a double click returns the same job), polls every 2 seconds, and
// shows the three results as previews beside the manual ones, each with the
// choice to see it in English or Portuguese and to choose it. DOM is built with
// textContent only.
(function () {
  'use strict';
  var box = document.querySelector('[data-ai-signup]');
  if (!box) return;
  var form = box.querySelector('form'), status = box.querySelector('.ai-signup-status'), list = box.querySelector('.ai-signup-result');
  var button = form.querySelector('button[type="submit"]');
  var timer = null, job = box.getAttribute('data-job') || null;
  var pendingRequest = null;
  function failed() {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    say(box.getAttribute('data-failed'));
  }
  function say(text) { status.hidden = !text; status.textContent = text || ''; }
  function clear() { while (list.firstChild) list.removeChild(list.firstChild); list.hidden = true; }
  function rid() {
    var a = new Uint8Array(12); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function render(j) {
    clear();
    button.disabled = j.status === 'queued' || j.status === 'running';
    if (j.status === 'queued' || j.status === 'running') {
      say(j.message || '');
      var c = el('button', 'mc-btn mc-btn-quiet mc-btn-sm', box.getAttribute('data-cancel')); c.type = 'button';
      c.addEventListener('click', function () { post('/criar/ia/' + j.id + '/cancelar', {}).then(function (r) { stop(); render(r); }).catch(function () { say(box.getAttribute('data-failed')); }); });
      list.appendChild(c); list.hidden = false; return;
    }
    button.removeAttribute('aria-busy');
    pendingRequest = null;
    if (j.status === 'done' && j.stale) { say(box.getAttribute('data-stale')); return; }
    say(j.status === 'done' ? '' : (j.message || box.getAttribute('data-failed')));
    if (j.status !== 'done' || !j.proposals) return;
    j.proposals.forEach(function (p) {
      var q = 'ia=' + encodeURIComponent(j.id) + '&n=' + p.n;
      var li = el('li', 'proposal');
      var screen = el('div', 'proposal-screen'), f = document.createElement('iframe');
      f.src = '/criar/previa?' + q + '&moldura=1'; f.title = box.getAttribute('data-proposal') + ' ' + (p.n + 1); f.setAttribute('loading', 'lazy'); f.tabIndex = -1; f.setAttribute('aria-hidden', 'true');
      screen.appendChild(f); li.appendChild(screen);
      var text = el('div', 'proposal-text'); text.appendChild(el('h2', 'mc-h3', p.name)); if (p.why) text.appendChild(el('p', 'mc-hint', p.why));
      li.appendChild(text);
      var actions = el('form', 'proposal-actions'); actions.method = 'post'; actions.action = '/criar/ia/' + j.id + '/escolher';
      var n = document.createElement('input'); n.type = 'hidden'; n.name = 'n'; n.value = String(p.n); actions.appendChild(n);
      var choose = el('button', 'mc-btn' + (p.n ? ' mc-btn-secondary' : ''), box.getAttribute('data-choose')); choose.type = 'submit'; actions.appendChild(choose);
      [['data-big', ''], ['data-en', '&lingua=en'], ['data-pt', '&lingua=pt']].forEach(function (x) {
        var a = el('a', 'mc-btn mc-btn-quiet', box.getAttribute(x[0])); a.href = '/criar/previa?' + q + x[1]; actions.appendChild(a);
      });
      li.appendChild(actions); list.appendChild(li);
    });
    list.hidden = false;
  }
  function stop() { if (timer) clearTimeout(timer); timer = null; }
  function poll() {
    fetch('/criar/ia/' + job, { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (j) { render(j); timer = j.status === 'queued' || j.status === 'running' ? setTimeout(poll, 2000) : null; })
      .catch(failed);
  }
  function post(url, extra) {
    var data = new URLSearchParams(new FormData(form));
    Object.keys(extra).forEach(function (k) { data.set(k, extra[k]); });
    return fetch(url, { method: 'POST', body: data, credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (r) { return r.json().catch(function () { return { status: 'failed', message: box.getAttribute('data-failed') }; }); });
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault(); stop();
    button.disabled = true; button.setAttribute('aria-busy', 'true'); clear();
    var request = new FormData(form).get('request') || '';
    // A lost response may have started a job. Retry the same submission with its original id.
    if (!pendingRequest || pendingRequest.text !== request) pendingRequest = { text: request, id: rid() };
    post(form.action, { request_id: pendingRequest.id }).then(function (j) {
      if (!j.id) { pendingRequest = null; button.disabled = false; button.removeAttribute('aria-busy'); say(j.message || box.getAttribute('data-failed')); return; }
      job = j.id; render(j);
      if (j.status === 'queued' || j.status === 'running') timer = setTimeout(poll, 2000);
    }).catch(failed);
  });
  // A page opened while a job was running, or after one finished: pick it up.
  if (job) poll();
})();
