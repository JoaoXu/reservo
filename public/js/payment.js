// Payment page: polls the booking until the payment is confirmed (then shows
// the booking) or the slot is released.
(function () {
  'use strict';
  var dataEl = document.getElementById('pay-data');
  if (!dataEl) return;
  var D = JSON.parse(dataEl.textContent);
  if (D.state === 'closed') return;
  // Fast right after the checkout.
  var wait = D.state === 'confirming' ? 2500 : 5000;

  function poll() {
    fetch(D.statusUrl, { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) {
        if (s) {
          if (s.booking === 'confirmed' || s.booking === 'completed') { window.location.assign(D.doneUrl); return; }
          if (s.booking === 'cancelled') { window.location.reload(); return; }
        }
        schedule();
      })
      .catch(schedule);
  }

  function schedule() {
    setTimeout(poll, document.hidden ? wait * 3 : wait);
  }

  schedule();
})();
