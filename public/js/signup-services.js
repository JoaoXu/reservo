// Service rows stay in the form until Save, so Undo also restores unfinished edits.
const serviceList = document.querySelector('.service-rows');
if (serviceList) {
  const labels = serviceList.dataset;
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  serviceList.after(error);
  const spare = serviceList.querySelector('.is-new')?.cloneNode(true);
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'mc-btn mc-btn-secondary service-add';
  add.textContent = labels.add;
  error.after(add);
  const hint = serviceList.parentElement.querySelector('.service-more-hint');
  hint.hidden = true;

  function enhance(row) {
    const name = row.querySelector('input[name^="name_"]');
    const fallback = row.querySelector('.remove');
    const removed = fallback.querySelector('input');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mc-btn mc-btn-secondary service-remove';
    const message = document.createElement('span');
    message.setAttribute('role', 'status');
    row.append(message, button);
    fallback.hidden = true;

    function update() {
      error.hidden = true;
      row.classList.toggle('service-removed', removed.checked);
      button.hidden = !name.value.trim() && !removed.checked;
      button.textContent = removed.checked ? labels.undo : labels.remove;
      button.setAttribute('aria-label', button.textContent + ' ' + name.value.trim());
      message.hidden = !removed.checked;
      message.textContent = removed.checked ? labels.removed + ' — ' + name.value : '';
    }
    button.addEventListener('click', () => {
      removed.checked = !removed.checked;
      update();
      if (!removed.checked) name.focus();
    });
    name.addEventListener('input', update);
    update();
  }

  for (const row of serviceList.children) {
    enhance(row);
    row.hidden = row.classList.contains('is-new');
  }
  function nextBlank() { return serviceList.querySelector('li[hidden]'); }
  function refreshAdd() {
    add.hidden = !nextBlank() && (!spare || serviceList.children.length >= Number(labels.max));
  }
  add.addEventListener('click', () => {
    let row = nextBlank();
    if (!row && spare && serviceList.children.length < Number(labels.max)) {
      row = spare.cloneNode(true);
      for (const input of row.querySelectorAll('[name]')) {
        input.name = input.name.replace(/_\d+$/, '_' + serviceList.children.length);
      }
      serviceList.append(row);
      enhance(row);
    }
    if (row) {
      row.hidden = false;
      row.querySelector('input').focus();
    }
    refreshAdd();
  });
  refreshAdd();

  serviceList.closest('form').addEventListener('submit', event => {
    if (event.submitter?.value === 'paste') return;
    if ([...serviceList.querySelectorAll('li:not(.service-removed) input[name^="name_"]')].some(input => input.value.trim())) return;
    event.preventDefault();
    error.textContent = labels.required;
    error.hidden = false;
    const next = serviceList.querySelector('li:not([hidden], .service-removed) input[name^="name_"]') || (add.hidden ? serviceList.querySelector('.service-remove') : add);
    next.focus();
  });
}
