// Access forms remain ordinary forms and links without JS.
(() => {
  const field = document.querySelector('.account-entry input[type=email]');
  if (field) {
    // Transfer only on an explicit same-tab switch. Never put an address in
    // URLs, persistent storage, the password field or a cross-origin request.
    const key = 'mc:access-switch';
    try {
      const transfer = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      const saved = transfer && JSON.parse(transfer);
      if (saved && saved.to === location.href && saved.until > Date.now() && !field.value) {
        field.value = saved.email;
      }
    } catch { /* Storage is optional. */ }
    for (const link of document.querySelectorAll('.account-entry a')) {
      if (link.origin !== location.origin || !['/entrar', '/recuperar'].includes(link.pathname)) continue;
      link.addEventListener('click', event => {
        if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        try {
          sessionStorage.setItem(key, JSON.stringify({ email: field.value, to: link.href, until: Date.now() + 30000 }));
        } catch { /* Continue without prefilling. */ }
      });
    }
  }

  const password = document.querySelector('input[type=password]');
  if (!password) return;
  const label = password.closest('label');
  const box = document.createElement('div');
  box.className = 'access-password';
  label.before(box);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  box.append(label, toggle);
  const pt = document.documentElement.lang.startsWith('pt');
  function reveal(visible) {
    password.type = visible ? 'text' : 'password';
    toggle.textContent = pt ? (visible ? 'Ocultar' : 'Mostrar') : (visible ? 'Hide' : 'Show');
    toggle.setAttribute('aria-label', toggle.textContent + (pt ? ' palavra-passe' : ' password'));
  }
  reveal(false);
  toggle.addEventListener('click', () => reveal(password.type === 'password'));
  password.form.addEventListener('submit', () => reveal(false));
  window.addEventListener('pagehide', () => reveal(false));
})();
