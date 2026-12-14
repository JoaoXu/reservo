// Sign-up, address step: tidies what's typed into a valid address and says
// whether it's free while typing. The server checks again when publishing.
(function () {
  'use strict';
  var input = document.querySelector('.js-slug');
  var status = document.querySelector('.js-slug-status');
  if (!input || !status) return;
  var timer = null, hint = status.textContent;

  function tidy(v) {
    return v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-/, '').slice(0, 40);
  }

  function check() {
    var slug = input.value;
    if (!slug) return;
    fetch('/criar/endereco?slug=' + encodeURIComponent(slug), { headers: { accept: 'application/json' }, credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || slug !== input.value) return;
        status.textContent = j.ok ? j.host + ': ' + j.message : j.message;
        status.className = 'js-slug-status ' + (j.ok ? 'slug-ok' : 'field-error');
      })
      .catch(function () {});
  }

  input.addEventListener('input', function () {
    var t = tidy(input.value);
    if (t !== input.value) input.value = t;
    status.textContent = hint;
    status.className = 'js-slug-status';
    clearTimeout(timer);
    timer = setTimeout(check, 350);
  });
  check();
})();
