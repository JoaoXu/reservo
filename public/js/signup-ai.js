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
  var revision = 0;
  var cancel = el('button', 'mc-btn mc-btn-secondary', box.dataset.cancel);
  cancel.type = 'button';
  cancel.hidden = true;
  button.after(cancel);
  cancel.addEventListener('click', async function () {
    stop();
    cancel.disabled = true;
    try {
      var result = await post('/criar/ia/' + job + '/cancelar', {});
      if (!result.id) throw new Error('Missing cancellation status');
      render(result);
    } catch {
      // The cancellation may have succeeded even if its response was lost.
      poll();
    } finally {
      cancel.disabled = false;
    }
  });
  function failed() {
    cancel.hidden = true;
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
    var running = j.status === 'queued' || j.status === 'running';
    button.disabled = running;
    cancel.hidden = !running;
    if (running) {
      button.setAttribute('aria-busy', 'true');
      say(j.message || '');
      timer = setTimeout(poll, 2000);
      return;
    }
    button.removeAttribute('aria-busy');
    pendingRequest = null;
    if (j.status === 'done' && j.stale) { say(box.getAttribute('data-stale')); return; }
    say(j.status === 'done' ? '' : (j.message || box.getAttribute('data-failed')));
    if (j.status !== 'done' || !j.proposals) return;
    j.proposals.forEach(function (p) {
      var q = 'ia=' + encodeURIComponent(j.id) + '&n=' + p.n;
      var li = el('li', 'proposal');
      var screen = el('a', 'proposal-screen'), f = document.createElement('iframe');
      screen.href = '/criar/previa?' + q;
      screen.setAttribute('aria-label', box.dataset.big + ' — ' + p.name);
      f.src = '/criar/previa?' + q + '&moldura=1'; f.title = box.getAttribute('data-proposal') + ' ' + (p.n + 1); f.setAttribute('loading', 'lazy'); f.tabIndex = -1; f.setAttribute('aria-hidden', 'true');
      screen.appendChild(f); li.appendChild(screen);
      var text = el('div', 'proposal-text'); text.appendChild(el('h2', 'mc-h3', p.palette ? p.name + ' · ' + p.palette : p.name)); if (p.why) text.appendChild(el('p', 'mc-hint', p.why));
      li.appendChild(text);
      var actions = el('form', 'proposal-actions'); actions.method = 'post'; actions.action = '/criar/ia/' + j.id + '/escolher';
      var n = document.createElement('input'); n.type = 'hidden'; n.name = 'n'; n.value = String(p.n); actions.appendChild(n);
      var choose = el('button', 'mc-btn' + (p.n ? ' mc-btn-secondary' : ''), box.getAttribute('data-choose')); choose.type = 'submit'; actions.appendChild(choose);
      var other = document.documentElement.lang.startsWith('pt') ? 'en' : 'pt';
      [['data-big', ''], ['data-' + other, '&lingua=' + other]].forEach(function (x) {
        var a = el('a', 'mc-btn mc-btn-quiet', box.getAttribute(x[0])); a.href = '/criar/previa?' + q + x[1]; actions.appendChild(a);
      });
      li.appendChild(actions); list.appendChild(li);
    });
    list.hidden = false;
  }
  function stop() {
    revision++;
    clearTimeout(timer);
  }
  async function poll() {
    var current = revision;
    try {
      var response = await fetch('/criar/ia/' + job, { credentials: 'same-origin', headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error('Status unavailable');
      var result = await response.json();
      if (current === revision) render(result);
    } catch {
      if (current === revision) failed();
    }
  }
  function post(url, extra) {
    var data = new URLSearchParams(new FormData(form));
    Object.keys(extra).forEach(function (k) { data.set(k, extra[k]); });
    return fetch(url, { method: 'POST', body: data, credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (r) { return r.json(); });
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (button.disabled) return;
    stop();
    say('');
    button.disabled = true; button.setAttribute('aria-busy', 'true'); clear();
    var request = new FormData(form).get('request') || '';
    // A lost response may have started a job. Retry the same submission with its original id.
    if (!pendingRequest || pendingRequest.text !== request) pendingRequest = { text: request, id: rid() };
    post(form.action, { request_id: pendingRequest.id }).then(function (j) {
      if (!j.id) { pendingRequest = null; button.disabled = false; button.removeAttribute('aria-busy'); say(j.message || box.getAttribute('data-failed')); return; }
      job = j.id; render(j);
    }).catch(failed);
  });
  // A page opened while a job was running, or after one finished: pick it up.
  if (job) {
    button.disabled = true;
    poll();
  }
})();
