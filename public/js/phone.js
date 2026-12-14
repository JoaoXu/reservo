// «No telemóvel» (/admin/telemovel): turns booking alerts on for this device
// (service worker, permission, push subscription sent to the server), shows
// the iPhone steps when the dashboard isn't on the home screen yet, and copies
// a new calendar link.
(function () {
  'use strict';
  var box = document.querySelector('.push-setup');
  var status = box && box.querySelector('.push-status');

  function say(text) { if (status) status.textContent = text; }

  function keyBytes(b64) {
    var s = (b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function deviceLabel() {
    var ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua)) return 'iPad';
    if (/Android/.test(ua)) return 'Android';
    if (/Mac OS X/.test(ua)) return 'Mac';
    if (/Windows/.test(ua)) return 'Windows';
    return '';
  }

  if (box) {
    var on = box.querySelector('.js-push-on');
    var ios = /iPhone|iPad/.test(navigator.userAgent);
    var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    var supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (supported) on.hidden = false;
    else if (ios && !standalone) box.querySelector('.push-ios').hidden = false;
    else box.querySelector('.push-unsupported').hidden = false;

    on.addEventListener('click', function () {
      on.disabled = true;
      Notification.requestPermission().then(function (perm) {
        if (perm !== 'granted') throw new Error('denied');
        return navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin' });
      }).then(function () {
        return navigator.serviceWorker.ready;
      }).then(function (reg) {
        return reg.pushManager.getSubscription().then(function (old) {
          return old || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(box.dataset.key) });
        });
      }).then(function (sub) {
        var j = sub.toJSON();
        var form = new URLSearchParams({ _csrf: box.dataset.csrf, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, label: deviceLabel() });
        return fetch('/admin/push', { method: 'POST', body: form, credentials: 'same-origin' });
      }).then(function (r) {
        if (!r.ok) throw new Error('server');
        location.assign('/admin/telemovel?ok=push_on');
      }).catch(function (err) {
        on.disabled = false;
        say(err && err.message === 'denied' ? box.dataset.msgDenied : box.dataset.msgFailed);
      });
    });
  }

  // A new calendar link: copy it.
  Array.prototype.forEach.call(document.querySelectorAll('.js-copy'), function (b) {
    if (!navigator.clipboard) return;
    b.hidden = false;
    b.addEventListener('click', function () {
      navigator.clipboard.writeText(b.dataset.copy).then(function () { b.textContent = b.dataset.done; });
    });
  });
})();
