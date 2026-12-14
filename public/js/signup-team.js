// Sign-up, team and photos. Two things, both without changing what the server decides:
// 1. «Tirar» marks a person, a person's photo or a photo and shows it as removed with an «Anular» button. Nothing is
//    removed until Save; the fields stay in the page, so Undo brings back what was typed too. Without this script the
//    plain checkbox does the same and is labelled «…ao guardar».
// 2. Which services a person does: ticking a service switches them to «Só alguns»; «Todos os serviços» sets the
//    ticks aside (unticked, so none are sent) and brings them back if the person changes their mind.
(function () {
  'use strict';
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

  document.querySelectorAll('[data-removable]').forEach(function (box) {
    var fallback = null;
    for (var i = 0; i < box.children.length; i++) if (box.children[i].classList.contains('removal')) fallback = box.children[i];
    if (!fallback) return;
    var cb = fallback.querySelector('input[type="checkbox"]');
    var labels = box.closest('[data-remove]');
    if (!cb || !labels) return;
    var isPhoto = box.getAttribute('data-removable') === 'photo';
    var row = box.closest('.person-row');
    var personName = row ? row.querySelector('[data-removable-name]') : null;
    var ui = el('div', 'removal-ui'), status = el('span', 'removal-status'), btn = el('button', 'mc-btn mc-btn-secondary mc-btn-sm removal-btn');
    btn.type = 'button'; status.setAttribute('role', 'status');
    ui.appendChild(status); ui.appendChild(btn);
    fallback.hidden = true;
    box.appendChild(ui);
    function who() { return (box.getAttribute('data-name') || (personName && personName.value.trim()) || '').trim(); }
    function update() {
      var on = cb.checked;
      box.classList.toggle('is-removed', on);
      btn.textContent = on ? labels.getAttribute('data-undo') : labels.getAttribute(isPhoto ? 'data-photo-remove' : 'data-remove');
      btn.setAttribute('aria-label', btn.textContent + (who() ? ' ' + who() : ''));
      status.hidden = !on;
      status.textContent = on ? labels.getAttribute(isPhoto ? 'data-photo-removed' : 'data-removed') + (who() ? ' — ' + who() : '') : '';
    }
    btn.addEventListener('click', function () { cb.checked = !cb.checked; update(); btn.focus(); });
    if (personName && !isPhoto) personName.addEventListener('input', update);
    update();
  });

  document.querySelectorAll('.person-scope').forEach(function (scope) {
    var radios = scope.querySelectorAll('input[type="radio"]');
    var ticks = scope.querySelectorAll('input[type="checkbox"]');
    var details = scope.querySelector('details');
    function chosenAll() { for (var i = 0; i < radios.length; i++) if (radios[i].checked) return radios[i].value === 'all'; return true; }
    function choose(value) { radios.forEach(function (r) { r.checked = r.value === value; }); }
    function sync() {
      if (chosenAll()) {
        // Set the ticks aside, remembering them.
        ticks.forEach(function (t) { if (t.checked) { t.setAttribute('data-kept', ''); t.checked = false; } });
      } else {
        ticks.forEach(function (t) { if (t.hasAttribute('data-kept')) { t.checked = true; t.removeAttribute('data-kept'); } });
        if (details) details.open = true;
      }
    }
    radios.forEach(function (r) { r.addEventListener('change', sync); });
    ticks.forEach(function (t) {
      t.addEventListener('change', function () {
        if (t.checked && chosenAll()) { choose('some'); if (details) details.open = true; }
      });
    });
    // A page shown again with ticks and «Todos» both set (the form was sent without this script): honour the ticks.
    if (chosenAll() && Array.prototype.some.call(ticks, function (t) { return t.checked; })) choose('some');
    sync();
  });
})();
