// Photo uploads: each image is decoded in the browser (which applies the
// phone's rotation), scaled to at most 2000px and re-encoded through a canvas
// before it is sent. That keeps uploads quick on mobile data and drops all
// metadata, GPS position included, before the photo leaves the phone. The
// server processes it again either way. Without JavaScript the form posts the
// original files.
(function () {
  'use strict';
  var MAX_SIDE = 2000;

  function reencode(file) {
    return createImageBitmap(file).then(function (bmp) {
      var scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      // PNGs stay PNG (logos with transparency); everything else becomes JPEG.
      var type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error('encode')); }, type, 0.9);
      });
    });
  }

  /** Sends one file; resolves with the server's JSON ({ file, url, ... }) or rejects with a readable message. */
  function send(file, msg) {
    return reencode(file).catch(function () { throw new Error(msg.msgUnreadable); }).then(function (blob) {
      var form = new FormData();
      form.append('file', blob, file.name);
      return fetch('/admin/media/upload', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'x-csrf-token': msg.csrf },
        body: form,
      });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  // The Photos page: upload everything chosen, one at a time (phones run out
  // of memory decoding several big photos at once), then reload.
  var input = document.querySelector('.js-media-files');
  if (input) {
    var status = document.getElementById('media-status');
    var msg = input.dataset;
    var submit = input.form.querySelector('.js-nojs');
    if (submit) submit.hidden = true;
    input.addEventListener('change', function () {
      var files = Array.prototype.slice.call(input.files);
      input.value = '';
      status.textContent = '';
      files.reduce(function (p, f) {
        return p.then(function (allOk) {
          var li = document.createElement('li');
          li.textContent = f.name + ': ' + msg.msgWorking + '…';
          status.appendChild(li);
          return send(f, msg).then(function () {
            li.textContent = f.name + ': ' + msg.msgDone;
            return allOk;
          }, function (e) {
            li.textContent = f.name + ': ' + msg.msgFailed + '. ' + e.message;
            li.className = 'field-error';
            return false;
          });
        });
      }, Promise.resolve(true)).then(function (allOk) { if (allOk) window.location.reload(); });
    });
  }

  // Pickers (logo, cover, team photo): upload in place and select the new photo.
  document.querySelectorAll('.js-only').forEach(function (el) { el.hidden = false; });
  document.querySelectorAll('.js-pick-upload').forEach(function (up) {
    var picker = up.closest('.picker');
    var note = picker.nextElementSibling;
    up.addEventListener('change', function () {
      var f = up.files[0];
      up.value = '';
      if (!f) return;
      note.className = 'upload-status pick-status';
      note.textContent = f.name + ': ' + up.dataset.msgWorking + '…';
      send(f, up.dataset).then(function (j) {
        var label = document.createElement('label');
        label.className = 'pick';
        var radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = picker.dataset.field;
        radio.value = j.file;
        radio.checked = true;
        var img = document.createElement('img');
        img.src = j.url;
        img.alt = f.name;
        label.appendChild(radio);
        label.appendChild(img);
        up.closest('.pick').after(label);
        if (picker.dataset.field === 'logo_file') radio.dispatchEvent(new Event('change', { bubbles: true }));
        note.textContent = f.name + ': ' + up.dataset.msgDone;
      }, function (e) {
        note.textContent = f.name + ': ' + up.dataset.msgFailed + '. ' + e.message;
        note.className = 'upload-status pick-status field-error';
      });
    });
  });

  // Focal point: tapping the photo places the point and moves the sliders (which
  // also work alone, with the keyboard or without JavaScript). The dot is placed
  // through the style object, which the CSP allows (no style attribute in markup).
  document.querySelectorAll('.js-focal').forEach(function (form) {
    var frame = form.querySelector('.focal-frame');
    var dot = form.querySelector('.focal-dot');
    var x = form.querySelector('input[name="x"]');
    var y = form.querySelector('input[name="y"]');
    if (!frame || !dot || !x || !y) return;
    function place() { dot.style.left = x.value + '%'; dot.style.top = y.value + '%'; dot.hidden = false; }
    function changed() { form.dispatchEvent(new CustomEvent('focalchange', { bubbles: true })); }
    frame.addEventListener('click', function (e) {
      var r = frame.getBoundingClientRect();
      x.value = String(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 100));
      y.value = String(Math.round(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * 100));
      place();
      changed();
    });
    x.addEventListener('input', place);
    y.addEventListener('input', place);
    x.addEventListener('change', changed);
    y.addEventListener('change', changed);
    place();
  });
})();
