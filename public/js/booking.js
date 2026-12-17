// Booking flow: treatment → therapist → day and time → details → payment.
// Plain DOM APIs only; user text is always set with textContent.
(function () {
  'use strict';
  var root = document.getElementById('booking-app');
  var dataEl = document.getElementById('booking-data');
  if (!root || !dataEl) return;
  var D = JSON.parse(dataEl.textContent);
  var T = D.text;
  var intlLocale = D.locale === 'en' ? 'en-GB' : 'pt-PT';

  var state = {
    step: 0, service: null, staff: null, staffChosen: false, date: null, slot: null,
    days: {}, slots: null, loading: false,
    // dateChosen: the customer (or a link) picked the date; jumped: we moved past today to the first free day; next: where an empty day leads.
    dateChosen: false, jumped: false, next: null, slotsError: false,
    details: { name: '', phone: '', email: '', note: '', health: false, privacy: false, marketing: false },
    payment: null, errors: {}, formError: '', submitting: false,
  };

  // ---------- helpers ----------
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else n.setAttribute(k, v);
    }
    (children || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function svc() { return D.services.find(function (s) { return s.id === state.service; }) || null; }
  function staffName(id) { var s = D.staff.find(function (x) { return x.id === id; }); return s ? s.name : ''; }
  function money(c) { return new Intl.NumberFormat(intlLocale, { style: 'currency', currency: 'EUR', minimumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100); }
  function addDays(d, n) { var p = d.split('-').map(Number); var t = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)); return t.toISOString().slice(0, 10); }
  function dayParts(d) {
    var p = d.split('-').map(Number); var t = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
    return {
      name: new Intl.DateTimeFormat(intlLocale, { weekday: 'short', timeZone: 'UTC' }).format(t).replace('.', ''),
      num: p[2],
      long: new Intl.DateTimeFormat(intlLocale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(t),
    };
  }
  function dayLabel(d) {
    if (d === D.today) return T['hero.today'];
    if (d === addDays(D.today, 1)) return T['hero.tomorrow'];
    return dayParts(d).long;
  }
  function getJSON(url) {
    return fetch(url, { headers: { accept: 'application/json' }, credentials: 'same-origin' }).then(function (r) {
      if (r.status === 409) window.location.replace('/marcar');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function staffForSlot() { return state.staff ? '&staff=' + encodeURIComponent(state.staff) : ''; }
  function byId(id) { return id ? document.getElementById(id) : null; }

  // Every change redraws the whole flow, so a live region around it would read
  // everything again. Focus moves say where the customer is; this hidden line
  // only says which times have loaded.
  root.setAttribute('aria-live', 'off');
  var status = byId('booking-status') || root.parentNode.appendChild(el('p', { id: 'booking-status', class: 'hp', role: 'status' }));
  function sayTimes() {
    var n = state.slots.length;
    var free = D.locale === 'en' ? (n === 1 ? ' free time' : ' free times') : (n === 1 ? ' horário livre' : ' horários livres');
    status.textContent = dayLabel(state.date) + ': ' + (n ? n + free : T['book.no_slots']);
  }

  // ---------- data loading ----------
  function loadDays(from) {
    if (!state.service) return;
    var key = state.service + '|' + (state.staff || '') + '|' + from;
    if (state.days[key]) return;
    state.days[key] = 'loading';
    getJSON('/api/days?service=' + state.service + staffForSlot() + '&from=' + from).then(function (r) {
      var set = {}; r.days.forEach(function (d) { set[d] = true; });
      state.days[key] = set; render();
    }).catch(function () { state.days[key] = 'failed'; });
  }
  function daysOpen(from) { return state.days[state.service + '|' + (state.staff || '') + '|' + from]; }

  // Every answer about availability belongs to one question: this service,
  // this person, this date. `asked` numbers the questions. An answer, or a
  // failure, that arrives after the question changed is dropped, so a slow
  // reply can never replace what the customer chose in the meantime.
  var asked = 0;
  var presetTime = null; // a time from a link, kept until times have loaded once

  function loadSlots() {
    var q = ++asked, req = state.date;
    state.slots = null; state.loading = true; state.slot = null; state.next = null; state.slotsError = false; render();
    getJSON('/api/slots?service=' + state.service + staffForSlot() + '&date=' + req).then(function (r) {
      if (q !== asked) return;
      state.slots = r.slots; state.loading = false;
      if (presetTime) {
        var t = new Date(presetTime).getTime();
        var found = r.slots.find(function (s) { return new Date(s.start).getTime() === t; });
        if (found) { state.slot = found; state.step = 3; }
        presetTime = null;
      }
      // A day with no free times offers the first day that has some.
      if (!r.slots.length) findNext(req, q);
      render(); sayTimes();
    }).catch(function () {
      if (q !== asked) return;
      // Not "no free times": we don't know. Say so and let them try again.
      state.loading = false; state.slots = null; state.slotsError = true; render();
    });
  }
  function nextDay(from) {
    return getJSON('/api/days?service=' + state.service + staffForSlot() + '&from=' + from + '&next=1').then(function (r) { return r.next; });
  }
  // The first free day after an empty one; failing that, the first from today.
  function findNext(empty, q) {
    var after = empty < D.lastDay ? nextDay(addDays(empty, 1)) : Promise.resolve(null);
    after.then(function (d) {
      if (q !== asked) return undefined;
      return d || (empty > D.today ? nextDay(D.today) : null);
    }).then(function (d) {
      if (q !== asked || d === undefined) return;
      state.next = { date: d && d !== empty ? d : null };
      render();
    }).catch(function () { /* the plain "no free times on this day" stays */ });
  }
  // Someone who has not picked a date starts on the first day with free times
  // (a business closed today would otherwise open on an empty day).
  function openFirstDay() {
    var q = ++asked;
    state.slots = null; state.loading = true; state.slot = null; state.next = null; state.jumped = false; state.slotsError = false; render();
    nextDay(D.today).then(function (d) {
      if (q !== asked) return;
      state.date = d || D.today;
      state.jumped = !!d && d !== D.today;
      loadDays(D.today);
      if (state.date > addDays(D.today, 10)) loadDays(addDays(state.date, -3));
      loadSlots();
    }).catch(function () {
      if (q !== asked) return;
      state.loading = false; state.slotsError = true; render();
    });
  }
  function retryTimes() {
    Object.keys(state.days).forEach(function (k) { if (state.days[k] === 'failed') delete state.days[k]; });
    if (state.dateChosen && state.date) { loadDays(D.today); loadSlots(); } else openFirstDay();
  }

  // ---------- actions ----------
  function chooseService(id) {
    dateDraft = '';
    asked++; // whatever was being loaded for the previous service no longer applies
    state.service = id; state.slot = null; state.slots = null; state.days = {}; state.loading = false; state.slotsError = false; state.next = null;
    var s = svc();
    if (state.staff && s.staff.indexOf(state.staff) < 0) state.staff = null;
    state.staffChosen = s.staff.length <= 1; // nothing to choose
    state.step = state.staffChosen ? 2 : 1;
    if (state.step === 2) startDays();
    render();
  }
  function chooseStaff(id) {
    dateDraft = '';
    asked++;
    state.staff = id; state.staffChosen = true; state.slot = null; state.slots = null; state.step = 2; state.loading = false; state.slotsError = false; state.next = null;
    startDays(); render(); focusStep(2);
  }
  function startDays() {
    if (!state.dateChosen) { openFirstDay(); return; }
    if (!state.date || state.date < D.today) state.date = D.today;
    loadDays(D.today);
    loadSlots();
  }
  // Typing in the date field makes a valid date at every key (2, then 22), and
  // redrawing then would interrupt it: typed dates wait here for Enter or for
  // the customer to leave the field. Dates from the native picker apply at once.
  var typingDate = false, dateDraft = '';
  function commitDate() {
    var d = dateDraft;
    typingDate = false; dateDraft = '';
    if (!d || state.step !== 2 || d === state.date) return;
    if (d < D.today || d > D.lastDay) render(); // back to the chosen date
    else chooseDate(d);
  }
  function chooseDate(d) {
    if (d < D.today || d > D.lastDay) return;
    dateDraft = '';
    state.date = d; state.dateChosen = true; state.jumped = false; loadSlots(); loadDays(d);
  }
  function chooseSlot(s) { state.slot = s; state.step = 3; state.formError = ''; render(); focusStep(3); }
  function goTo(step) { state.step = step; state.formError = ''; render(); focusStep(step); }
  // Focus `n`; scroll only if `box` is off screen or low on it.
  function reveal(n, box, block) {
    n.focus({ preventScroll: true });
    var top = box.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) box.scrollIntoView({ block: block, behavior: 'instant' });
  }
  function focusStep(i) {
    var h = byId('step-title-' + i);
    if (h) reveal(h, h.closest('.step'), 'start');
  }
  // After a refused submission: the first field to correct, or the message.
  function showErrors() {
    state.step = 3;
    var first = ['name', 'phone', 'email', 'note', 'health', 'privacy'].find(function (k) { return state.errors[k]; });
    if (!first) { showFormError(T['book.err.generic']); return; }
    render();
    var input = byId('f-' + first);
    reveal(input, input, 'center');
  }
  function showFormError(message) {
    state.formError = message; render();
    var p = byId('form-error');
    if (p) reveal(p, p, 'center');
  }
  function formError() { return el('p', { class: 'form-error', id: 'form-error', role: 'alert', tabindex: '-1', text: state.formError }); }
  // Correcting a field removes its error in place, without redrawing under the customer.
  function clearError(name, hint) {
    if (!state.errors[name]) return;
    delete state.errors[name];
    var input = byId('f-' + name), msg = byId('h-' + name);
    if (input) {
      input.removeAttribute('aria-invalid');
      if (!hint) input.removeAttribute('aria-describedby');
      var box = input.closest('.field'); if (box) box.removeAttribute('data-invalid');
    }
    if (msg && hint) { msg.className = 'hint'; msg.textContent = hint; } else if (msg) msg.remove();
  }

  function needsPayment() {
    var s = svc();
    return D.paymentMode !== 'none' && D.online && s && s.due > 0 && state.slot;
  }
  function paymentChoices() {
    var list = D.online ? ['online'] : [];
    if (D.payAtStudio || !list.length) list.push('studio');
    return list;
  }

  function validateDetails() {
    var e = {}; var d = state.details;
    if (d.name.trim().length < 2) e.name = T['field.required'];
    var digits = d.phone.replace(/[^\d+]/g, '');
    if (digits.replace(/\D/g, '').length < 9) e.phone = T['field.invalid'];
    if (!d.email.trim()) e.email = T['field.required'];
    else if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(d.email.trim())) e.email = T['field.invalid'];
    if (d.note.trim() && !d.health) e.health = T['field.health_required'];
    if (!d.privacy) e.privacy = T['field.required'];
    state.errors = e;
    return Object.keys(e).length === 0;
  }

  function submit() {
    if (state.submitting) return;
    if (!validateDetails()) { state.formError = ''; showErrors(); return; }
    var pay = needsPayment() ? state.payment : 'none';
    if (needsPayment() && !pay) { showFormError(T['book.err.payment_required']); return; }
    state.submitting = true; state.formError = ''; render();
    var body = {
      locale: D.locale, service: state.service, staff: state.staff || '', start: state.slot.start,
      name: state.details.name, phone: state.details.phone, email: state.details.email, note: state.details.note,
      health: !!state.details.note.trim() && state.details.health, privacy: state.details.privacy, marketing: state.details.marketing, payment: pay,
      website: (root.querySelector('input[name="website"]') || {}).value || '',
    };
    fetch('/api/bookings', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    }).then(function (r) {
      if (r.status === 429) return { status: 429, body: { message: T['book.err.too_many'] } };
      return r.json().then(function (j) { return { status: r.status, body: j }; });
    }).then(function (res) {
        if (res.status === 201) {
          window.location.assign(res.body.paymentUrl || res.body.next);
          return;
        }
        state.submitting = false;
        var b = res.body || {};
        if (b.error === 'fields') { state.errors = b.fields || {}; showErrors(); return; }
        if (b.error === 'slot_unavailable') {
          state.step = 2; loadSlots(); showFormError(b.message || T['book.err.slot_unavailable']); return;
        }
        showFormError(b.message || T['book.err.generic']);
      })
      .catch(function () { state.submitting = false; showFormError(T['book.err.generic']); });
  }

  // ---------- rendering ----------
  function stepShell(i, title, summary, body) {
    var st = state.step === i ? 'open' : (i < state.step || (summary && state.step > i)) ? 'done' : 'locked';
    var head = el('div', { class: 'step-head' }, [
      el('h2', { id: 'step-title-' + i, tabindex: '-1', text: title }),
      st === 'done' && summary ? el('p', { class: 'step-summary' }, [summary, el('button', { type: 'button', class: 'linklike', id: 'edit-' + i, 'aria-label': T['book.change'] + ': ' + title, text: T['book.change'], onclick: function () { goTo(i); } })]) : null,
    ]);
    return el('li', { class: 'step', 'data-step': String(i), 'data-state': st }, [head, st === 'open' ? el('div', { class: 'step-body' }, body()) : null]);
  }

  function serviceStep() {
    var groups = [];
    D.services.forEach(function (s) {
      var g = groups.find(function (x) { return x.name === s.category; });
      if (g) g.items.push(s); else groups.push({ name: s.category, items: [s] });
    });
    var out = [];
    // A long menu gets a row of its categories to jump to (as the site's own menu does).
    if (groups.length >= 3 && D.services.length >= 12) {
      out.push(el('nav', { class: 'book-jump', 'aria-label': T['book.step_service'] }, groups.map(function (g, gi) {
        return g.name ? el('a', { href: '#cat-' + gi, text: g.name }) : null;
      })));
    }
    groups.forEach(function (g, gi) {
      if (g.name) out.push(el('p', { class: 'option-group-title', id: 'cat-' + gi, text: g.name }));
      // Buttons, not radios: choosing moves on to the next step, and with radios
      // the first arrow key would choose before the rest could be reached.
      out.push(el('div', { class: 'options', role: 'group', 'aria-labelledby': g.name ? 'cat-' + gi : 'step-title-0' }, g.items.map(function (s) {
        var on = state.service === s.id;
        var b = el('button', { type: 'button', class: 'option', id: 'service-' + s.id, 'aria-pressed': String(on), onclick: function () { chooseService(s.id); focusStep(state.step); } }, [
          el('span', { class: 'option-name', text: s.name }),
          el('span', { class: 'option-meta' }, [s.duration + ' ' + T['services.min'], ' ', el('strong', { text: s.priceLabel })]),
          s.description ? el('span', { class: 'option-desc', text: s.description }) : null,
        ]);
        // The option styles were written for labels: undo the browser's button look.
        b.style.font = 'inherit'; b.style.color = 'inherit'; b.style.textAlign = 'left'; b.style.margin = '0';
        if (on) { b.style.borderColor = 'var(--ink)'; b.style.boxShadow = 'inset 0 0 0 1px var(--ink)'; }
        return b;
      })));
    });
    return out;
  }

  function staffStep() {
    var s = svc();
    var people = s ? s.staff : [];
    var chips = [el('button', { type: 'button', class: 'chip', id: 'staff-any', 'aria-pressed': state.staffChosen &&!state.staff ? 'true' : 'false', onclick: function () { chooseStaff(null); } },
      [el('span', { text: T['book.any_staff'] }), el('small', { text: T['book.any_staff_hint'] })])];
    people.forEach(function (id) {
      var p = D.staff.find(function (x) { return x.id === id; });
      if (!p) return;
      chips.push(el('button', { type: 'button', class: 'chip', id: 'staff-' + id, 'aria-pressed': state.staff === id ? 'true' : 'false', onclick: function () { chooseStaff(id); } },
        [el('span', { text: p.name }), p.title ? el('small', { text: p.title }) : null]));
    });
    return [el('div', { class: 'chips', role: 'group', 'aria-labelledby': 'step-title-1' }, chips)];
  }

  function timeStep() {
    var out = [];
    if (state.formError && state.step === 2) out.push(formError());
    var start = state.date && state.date > addDays(D.today, 10) ? addDays(state.date, -3) : D.today;
    var open = daysOpen(start === D.today ? D.today : start);
    if (start !== D.today) loadDays(start);
    var strip = [];
    for (var i = 0; i < 14; i++) {
      var d = addDays(start, i);
      if (d > D.lastDay) break;
      var p = dayParts(d);
      var isOpen = open && open !== 'loading' && open !== 'failed' ? !!open[d] : null;
      strip.push(el('button', {
        type: 'button', class: 'day', id: 'day-' + d, 'aria-pressed': state.date === d ? 'true' : 'false',
        'data-open': isOpen === null ? null : String(isOpen), 'aria-label': p.long,
        onclick: (function (dd) { return function () { chooseDate(dd); }; })(d),
      }, [el('span', { class: 'day-name', text: d === D.today ? T['hero.today'] : p.name }), el('span', { class: 'day-num', text: String(p.num) }), el('span', { class: 'day-dot' })]));
    }
    out.push(el('div', { class: 'days', role: 'group', 'aria-labelledby': 'step-title-2' }, strip));
    out.push(el('label', { class: 'day-more' }, [
      D.locale === 'en' ? 'Another date' : 'Outra data',
      el('input', {
        type: 'date', id: 'date-field', min: D.today, max: D.lastDay, value: dateDraft || state.date || '',
        onkeydown: function (e) {
          if (e.key === 'Enter') commitDate();
          else if (e.key === ' ' || e.altKey) typingDate = false; // opens the picker
          else if (/^(\d|Backspace|Delete|ArrowUp|ArrowDown)$/.test(e.key)) typingDate = true;
        },
        onpointerdown: function () { typingDate = false; },
        onchange: function (e) {
          if (typingDate) dateDraft = e.target.value;
          else if (e.target.value) chooseDate(e.target.value);
        },
        // Once focus has landed on the next control, so that it can be kept.
        onblur: function () { if (!rendering && dateDraft) setTimeout(commitDate, 0); },
      }),
    ]));
    if (state.jumped && state.slots && state.slots.length) out.push(el('p', { class: 'slots-note', text: T['book.first_day'] }));
    if (state.loading) out.push(el('p', { class: 'slots-empty' }, [el('span', { class: 'spinner', 'aria-hidden': 'true' }), ' ', T['book.loading']]));
    else if (state.slotsError) {
      out.push(el('p', { class: 'slots-empty slots-failed', role: 'alert', text: T['book.slots_failed'] }));
      out.push(el('button', { type: 'button', class: 'btn btn-small slots-retry', id: 'slots-retry', text: T['book.retry'], onclick: retryTimes }));
    } else if (state.slots && !state.slots.length) {
      var none = state.next && !state.next.date;
      out.push(el('p', { class: 'slots-empty', text: none ? T['book.none_soon'] : T['book.no_slots'] }));
      if (state.next && state.next.date) {
        out.push(el('button', { type: 'button', class: 'btn btn-small slots-next', id: 'slots-next', onclick: (function (dd) { return function () { chooseDate(dd); }; })(state.next.date) },
          [T['book.first_day_go'] + ' ' + dayLabel(state.next.date)]));
      }
    }
    else if (state.slots) {
      // Times grouped by part of the day (labels are 24-hour "HH:MM"); one group needs no title.
      var slotButton = function (s) {
        return el('button', { type: 'button', class: 'slot', id: 'slot-' + s.start, 'aria-pressed': state.slot && state.slot.start === s.start ? 'true' : 'false', onclick: function () { chooseSlot(s); }, text: s.label });
      };
      var parts = [['book.morning', 0, 12], ['book.afternoon', 12, 18], ['book.evening', 18, 24]].map(function (g) {
        return { title: T[g[0]], items: state.slots.filter(function (s) { var h = parseInt(s.label, 10); return h >= g[1] && h < g[2]; }) };
      }).filter(function (g) { return g.items.length; });
      if (parts.length < 2) out.push(el('div', { class: 'slots', role: 'group', 'aria-label': dayLabel(state.date) }, state.slots.map(slotButton)));
      else parts.forEach(function (g) {
        out.push(el('div', { class: 'slot-group' }, [
          el('p', { class: 'slot-group-title', text: g.title }),
          el('div', { class: 'slots', role: 'group', 'aria-label': g.title + ', ' + dayLabel(state.date) }, g.items.map(slotButton)),
        ]));
      });
    }
    return out;
  }

  function field(name, label, opts) {
    opts = opts || {};
    var err = state.errors[name];
    var input = el(opts.multiline ? 'textarea' : 'input', {
      id: 'f-' + name, name: name, type: opts.multiline ? null : (opts.type || 'text'), autocomplete: opts.autocomplete || null,
      inputmode: opts.inputmode || null, rows: opts.multiline ? '3' : null, maxlength: opts.max || null,
      'aria-invalid': err ? 'true' : null, 'aria-describedby': (opts.hint || err) ? 'h-' + name : null,
      oninput: function (e) { (opts.target || state.details)[opts.key || name] = e.target.value; clearError(name, opts.hint); if (opts.onInput) opts.onInput(e.target.value); },
    });
    input.value = (opts.target || state.details)[opts.key || name] || '';
    return el('div', { class: 'field', 'data-invalid': err ? 'true' : null }, [
      el('label', { for: 'f-' + name, text: label }), input,
      err ? el('span', { class: 'error', id: 'h-' + name, text: err }) : opts.hint ? el('span', { class: 'hint', id: 'h-' + name, text: opts.hint }) : null,
    ]);
  }

  // A consent box's input and its error, tied together like the fields above.
  function consentInput(name) {
    var err = state.errors[name];
    return el('input', {
      type: 'checkbox', id: 'f-' + name, checked: state.details[name], 'aria-invalid': err ? 'true' : null, 'aria-describedby': err ? 'h-' + name : null,
      onchange: function (e) { state.details[name] = e.target.checked; clearError(name); },
    });
  }
  function consentError(name) {
    return state.errors[name] ? el('p', { class: 'field', id: 'h-' + name }, [el('span', { class: 'error', text: state.errors[name] })]) : null;
  }

  function detailsStep() {
    var d = state.details;
    var out = [
      field('name', T['book.name'], { autocomplete: 'name', max: '80' }),
      field('phone', T['book.phone'], { type: 'tel', autocomplete: 'tel', inputmode: 'tel', hint: T['book.phone_hint'], max: '30' }),
      field('email', T['book.email'], { type: 'email', autocomplete: 'email', hint: T['book.email_hint'], max: '254' }),
      field('note', T['book.note'], { multiline: true, hint: T['book.note_hint'], max: '600', onInput: function (v) {
        var row = root.querySelector('#health-row'); if (row) row.hidden = !v.trim();
        if (!v.trim()) clearError('health'); // no note, nothing to consent to
      } }),
      // A note may hold health details, which need explicit consent (art. 9 GDPR); asked only when there is one.
      el('div', { id: 'health-row', hidden: d.note.trim() ? null : 'hidden' }, [
        el('label', { class: 'check-row' }, [
          consentInput('health'),
          el('span', { text: T['book.health_consent'] }),
        ]),
        consentError('health'),
      ]),
      el('div', { class: 'hp', 'aria-hidden': 'true' }, [el('label', {}, ['Website', el('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })])]),
      el('label', { class: 'check-row' }, [
        consentInput('privacy'),
        el('span', {}, [T['book.privacy'] + ' ', el('a', {
          href: '/privacidade', target: '_blank', id: 'privacy-link', text: '↗',
          'aria-label': D.locale === 'en' ? 'Privacy policy (opens in a new tab)' : 'Política de privacidade (abre num novo separador)',
        })]),
      ]),
      consentError('privacy'),
      el('label', { class: 'check-row' }, [
        consentInput('marketing'),
        el('span', { text: T['book.marketing'] }),
      ]),
    ];
    if (state.formError && state.step === 3) out.unshift(formError());
    if (needsPayment()) {
      out.push(el('button', { type: 'button', class: 'btn book-submit', id: 'book-continue', text: T['book.continue'], onclick: function () { state.formError = ''; if (validateDetails()) goTo(4); else showErrors(); } }));
    } else {
      // aria-disabled keeps focus on the button while sending; submit() ignores repeats.
      out.push(el('button', { type: 'button', class: 'btn book-submit', id: 'book-confirm', 'aria-disabled': state.submitting ? 'true' : null, text: T['book.confirm'], onclick: submit }));
    }
    return out;
  }

  function paymentStep() {
    var s = svc();
    var labels = {
      online: [T['book.pay_online'], T['book.pay_online_hint']], studio: [T['book.pay_studio'], T['book.pay_studio_hint']],
    };
    var choices = paymentChoices();
    if (!state.payment || choices.indexOf(state.payment) < 0) state.payment = choices[0];
    var out = [];
    if (state.formError) out.push(formError());
    out.push(el('div', { class: 'options', role: 'radiogroup', 'aria-labelledby': 'step-title-4' }, choices.map(function (m) {
      return el('label', { class: 'option' }, [
        el('input', { type: 'radio', name: 'payment', id: 'pay-' + m, value: m, checked: state.payment === m, onchange: function () { state.payment = m; render(); } }),
        el('span', { class: 'option-name', text: labels[m][0] }),
        el('span', { class: 'option-meta', text: m === 'studio' ? '' : s.dueLabel }),
        el('span', { class: 'option-desc', text: labels[m][1] }),
      ]);
    })));
    if (D.paymentMode === 'deposit' && state.payment !== 'studio') out.push(el('p', { class: 'muted', text: T['book.deposit_why'] }));
    out.push(el('button', { type: 'button', class: 'btn', id: 'book-confirm', 'aria-disabled': state.submitting ? 'true' : null, onclick: submit },
      state.submitting ? [el('span', { class: 'spinner', 'aria-hidden': 'true' }), ' ', T['book.confirm']] : [T['book.confirm']]));
    return out;
  }

  function summary() {
    var s = svc();
    var rows = [];
    if (s) rows.push([T['book.step_service'], s.name + ', ' + s.duration + ' ' + T['services.min']]);
    if (s && state.staffChosen && s.staff.length > 1) rows.push([T['book.step_staff'], state.staff ? staffName(state.staff) : T['book.any_staff']]);
    if (state.slot) rows.push([T['book.step_time'], dayLabel(state.date) + ', ' + state.slot.label]);
    if (s) rows.push([T['book.total'], s.priceLabel]);
    var children = [el('h2', { text: T['book.summary'] })];
    children.push(el('dl', {}, rows.map(function (r) { return el('div', {}, [el('dt', { text: r[0] }), el('dd', { text: r[1] })]); })));
    if (s && needsPayment() && state.payment !== 'studio') {
      children.push(el('dl', {}, [el('div', {}, [el('dt', { text: D.paymentMode === 'full' ? T['book.full_now'] : T['book.deposit_now'] }), el('dd', { class: 'due', text: s.dueLabel })])]));
      if (D.paymentMode === 'deposit') children.push(el('p', { class: 'summary-note', text: T['book.rest_at_studio'] }));
    }
    children.push(el('p', { class: 'summary-note', text: T['book.policy_short'] }));
    return el('aside', { class: 'summary', 'aria-label': T['book.summary'] }, children);
  }

  // A redraw makes a new day strip: keep it where the customer left it, and
  // bring a newly chosen day into view. Only the strip scrolls, never the page.
  var shownDate = null;
  function placeStrip(left) {
    var strip = root.querySelector('.days');
    if (!strip) { shownDate = null; return; }
    if (left !== null) strip.scrollLeft = left;
    if (left !== null && shownDate === state.date) return;
    shownDate = state.date;
    var day = strip.querySelector('[aria-pressed="true"]');
    if (!day) return;
    var s = strip.getBoundingClientRect(), d = day.getBoundingClientRect();
    if (d.left < s.left || d.right > s.right) strip.scrollLeft += d.left - s.left - (s.width - d.width) / 2;
  }

  var rendering = false;
  function render() {
    var s = svc();
    var focused = root.contains(document.activeElement) ? document.activeElement : null;
    var active = focused && focused.id;
    var oldStrip = root.querySelector('.days');
    var left = oldStrip ? oldStrip.scrollLeft : null;
    var steps = [
      stepShell(0, T['book.step_service'], s ? s.name : '', serviceStep),
    ];
    if (s && s.staff.length > 1) steps.push(stepShell(1, T['book.step_staff'], state.staffChosen ? (state.staff ? staffName(state.staff) : T['book.any_staff']) : '', staffStep));
    steps.push(stepShell(2, T['book.step_time'], state.slot ? dayLabel(state.date) + ', ' + state.slot.label : '', timeStep));
    steps.push(stepShell(3, T['book.step_details'], state.step > 3 ? state.details.name : '', detailsStep));
    if (needsPayment()) steps.push(stepShell(4, T['book.step_pay'], '', paymentStep));
    // The summary appears once there is something to sum up.
    rendering = true; // removing the focused field can fire its blur
    if (s) root.replaceChildren(el('ol', { class: 'steps' }, steps), summary());
    else root.replaceChildren(el('ol', { class: 'steps' }, steps));
    rendering = false;
    placeStrip(left);
    if (focused) {
      // The same control again; if it is gone (a time of another day), the chosen day or the open step.
      var again = byId(active) || (state.step === 2 && byId('day-' + state.date)) || byId('step-title-' + state.step);
      if (again) again.focus({ preventScroll: true });
    }
  }

  // ---------- presets from links on the home page ----------
  var P = D.preset || {};
  if (P.service && D.services.some(function (s) { return s.id === P.service; })) {
    state.service = P.service;
    var s0 = svc();
    if (P.staff && s0.staff.indexOf(P.staff) >= 0) state.staff = P.staff;
    state.staffChosen = true;
    state.step = 2;
    presetTime = P.time || null;
    if (P.date && P.date >= D.today) {
      state.date = P.date; state.dateChosen = true;
      loadDays(D.today);
      loadSlots();
    } else openFirstDay();
  } else if (D.services.length === 1) {
    chooseService(D.services[0].id);
  }
  render();
})();
