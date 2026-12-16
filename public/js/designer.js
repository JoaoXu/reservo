// Preview server-generated rules in the editor canvas only. The draft changes
// on explicit submission, so Cancel and hover never touch the undo history.
(() => {
  const form = document.querySelector('.th-form');
  if (!form) return;
  const frame = document.querySelector('.ed-frame');
  const q = s => form.querySelector(s);
  const fields = form.elements;
  const en = document.documentElement.lang.startsWith('en');
  const hex = q('#ds-hex'), own = fields.own_accent, colour = fields.accent;
  const reset = q('[type=reset]'), save = q('[type=submit]');
  const state = q('#ds-state'), note = q('#ds-adjust');
  const logo = () => q('[name=logo_file]:checked');
  let originalLogo = logo()?.value;
  const sample = q('[data-sample]');
  const initial = () => ['scheme','fontPair','density','buttons','corners'].map(k => fields[k].value).concat(logo()?.value, own.checked ? colour.value : '').join('|');
  let saved = initial();
  const cache = new Map();
  let pending = false, revision = 0;
  function refresh() {
    form.querySelectorAll('[data-scheme]').forEach(button => {
      const match = fields.scheme.value === button.dataset.scheme && fields.fontPair.value === button.dataset.pair &&
        fields.density.value === button.dataset.spacing;
      button.setAttribute('aria-pressed',String(match));
    });
    sample.hidden = !logo()?.value;
    pending = saved !== initial() || !hex.validity.valid;
    document.dispatchEvent(new CustomEvent('style-preview', {detail:pending}));
    reset.hidden = !pending;
    save.disabled = !pending || !hex.validity.valid;
    q('.ds-save').hidden = !pending;
    state.textContent = !hex.validity.valid ? 'Use #RRGGBB' : en ? 'Preview' : 'Prévia';
    q('#ds-type').textContent = q('[name=fontPair]:checked + span').textContent;
    if (!own.checked && document.activeElement !== hex) hex.value = colour.value = q('[name=scheme]:checked').dataset.accent;
    preview();
  }
  async function preview(hover) {
    const id = ++revision;
    const target = frame.contentDocument?.getElementById('family-design');
    if (!target || document.body.hasAttribute('data-ai-preview') || frame.contentWindow.location.search.includes('ai=')) return;
    const mark = target.ownerDocument.querySelector('a[class$="-mark"]');
    if (mark && logo() && mark.dataset.previewLogo !== logo().value && (logo().value !== originalLogo || mark.hasAttribute('data-preview-logo'))) {
      mark.dataset.previewLogo = logo().value;
      const thumb = logo().parentElement.querySelector('img');
      if (thumb) {
        const img = target.ownerDocument.createElement('img');
        img.alt = form.dataset.business;
        img.src = thumb.src;
        mark.replaceChildren(img);
      } else if (target.ownerDocument.body.dataset.shortMark) {
        const initials = target.ownerDocument.createElement('span');
        initials.className = 'f-initials';
        initials.setAttribute('role', 'img');
        initials.setAttribute('aria-label', form.dataset.business);
        initials.textContent = target.ownerDocument.body.dataset.shortMark;
        mark.replaceChildren(initials);
      } else mark.textContent = form.dataset.business;
    }
    const current = name => hover?.name === name ? hover : q('[name='+name+']:checked');
    const scheme = current('scheme');
    let css = scheme.dataset.css;
    if (own.checked) {
      const key = new URLSearchParams({ scheme: scheme.value, accent: colour.value }).toString();
      if (!cache.has(key)) {
        try {
          const res = await fetch('/admin/site/accent-preview?' + key);
          if (!res.ok) throw Error();
          cache.set(key, await res.json());
        } catch {
          if (revision === id) note.textContent = en ? 'Colour preview unavailable. Try again.' : 'Pré-visualização indisponível. Tente novamente.';
          return;
        }
      }
      if (revision !== id) return;
      const result = cache.get(key);
      css = result.css;
      note.textContent = (result.applied === colour.value ? (en ? 'Accent ' : 'Destaque ') :
        (en ? 'Adjusted for contrast to ' : 'Ajustada para maior contraste ')) + result.applied;
    } else note.textContent = '';
    target.textContent = css + current('fontPair').dataset.css +
      ['density','buttons','corners'].map(k => fields[k].selectedOptions[0].dataset.css).join('');
  }
  form.querySelectorAll('.ds-card').forEach(card => {
    const input = card.querySelector('input');
    card.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') preview(input); });
    card.addEventListener('pointerleave', () => preview());
    input.addEventListener('focus', () => preview(input));
    input.addEventListener('blur', () => preview());
  });
  const filters = q('.ds-filters');
  filters.hidden = hex.hidden = q('.ds-tools').hidden = false;
  function filter(key) {
    filters.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.filter === key)));
    form.querySelectorAll('[data-tags]').forEach(card => {
      card.hidden = key !== 'all' && !card.dataset.tags.split(' ').includes(key);
    });
  }
  filters.addEventListener('click', e => { if (e.target.dataset.filter) filter(e.target.dataset.filter); });
  function revealSelected() {
    const all = q('.ds-all');
    if (!all.open) {
      filter('all');
      const chosen = q('[name=scheme]:checked').closest('label');
      if (all.contains(chosen)) {
        const grid = q('.ds-grid');
        all.querySelector('.ds-grid').prepend(grid.lastElementChild);
        grid.prepend(chosen);
      }
    }
  }
  q('.ds-all').addEventListener('toggle', revealSelected);
  q('.ds-looks').hidden = false;
  q('.ds-looks').addEventListener('click', e => {
    const choice = e.target.dataset;
    if (!choice.scheme) return;
    fields.scheme.value = choice.scheme;
    fields.fontPair.value = choice.pair;
    fields.density.value = choice.spacing;
    filter('all');
    revealSelected();
    refresh();
  });
  q('[data-default]').addEventListener('click', () => {
    fields.scheme.value = form.dataset.base;
    fields.fontPair.value = form.dataset.pair;
    fields.density.value = 'regular';
    fields.buttons.value = fields.corners.value = 'default';
    own.checked = false;
    filter('all');
    revealSelected();
    refresh();
  });
  // Sample the selected logo locally. A CDN without canvas access can still
  // serve the image, in which case the regular colour picker stays available.
  sample.addEventListener('click', async () => {
    const chosen = logo();
    const status = q('#ds-sampled');
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = chosen.parentElement.querySelector('img').src;
      await img.decode();
      if (logo() !== chosen) return;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, 48, 48);
      const pixels = ctx.getImageData(0,0,48,48).data;
      const buckets = new Map();
      for (let i=0; i<pixels.length; i+=4) {
        const [r,g,b,a] = pixels.subarray(i,i+4);
        if (a < 180 || Math.min(r,g,b) > 238) continue;
        const key = (r>>4)*256 + (g>>4)*16 + (b>>4);
        const item = buckets.get(key) || {score:0, hex:'#'+[r,g,b].map(n=>n.toString(16).padStart(2,'0')).join('')};
        item.score += 1 + (Math.max(r,g,b)-Math.min(r,g,b))/32;
        buckets.set(key,item);
      }
      const top = [...buckets.values()].sort((a,b)=>b.score-a.score)[0];
      if (!top) throw Error();
      colour.value = hex.value = top.hex;
      own.checked = true;
      status.textContent = '';
      q('.ds-custom').open = true;
      refresh();
    } catch {
      status.textContent = en ? 'Could not sample this logo. Choose a brand colour below.' : 'Escolha a cor da marca abaixo. Não foi possível ler este logótipo.';
    }
  });
  hex.addEventListener('input', () => {
    own.checked = true;
    if (/^[a-f0-9]{6}$/i.test(hex.value)) hex.value = '#' + hex.value;
    if (hex.validity.valid) colour.value = hex.value;
    refresh();
  });
  form.addEventListener('change', e => {
    if (e.target.name === 'logo_file') q('#ds-sampled').textContent = '';
    if (e.target === colour) { own.checked = true; hex.value = colour.value; }
    refresh();
  });
  form.addEventListener('reset', () => { q('.ed-error').hidden = true; filter('all'); setTimeout(() => { revealSelected(); refresh(); },0); });
  // Commit only the acknowledged values as the new Cancel target. A logo
  // upload may have completed while the draft request was in flight.
  form.addEventListener('style-saved', ({detail: data}) => {
    originalLogo = data.get('logo_file') ?? undefined;
    const keys = ['scheme','fontPair','density','buttons','corners'];
    saved = keys.map(k => data.get(k)).concat(originalLogo, data.has('own_accent') ? data.get('accent') : '').join('|');
    const checked = [...form.querySelectorAll('input:checked')];
    for (const input of form.querySelectorAll('input[type=radio],input[type=checkbox]')) {
      input.defaultChecked = input.value === data.get(input.name);
    }
    for (const input of checked) input.checked = true;
    for (const select of form.querySelectorAll('select')) {
      const current = select.value;
      for (const option of select.options) option.defaultSelected = option.value === data.get(select.name);
      select.value = current;
    }
    colour.defaultValue = hex.defaultValue = data.get('accent');
    refresh();
  });
  window.addEventListener('beforeunload', e => {
    if (pending) { e.preventDefault(); e.returnValue = ''; }
  });
  frame.addEventListener('load', () => { if (pending) preview(); });
  refresh();
})();
