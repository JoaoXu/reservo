// The home page's bar: it floats once the page has scrolled, and the phone menu
// (a <details>) closes as a menu should. Everything works without this file.
(() => {
  const bar = document.querySelector('.bar');
  if (!bar) return;

  // The floating bar is always dark; without the design families the bar starts light.
  const startsDark = bar.classList.contains('night');
  const float = () => {
    const on = window.scrollY > 48;
    if (bar.classList.contains('floating') === on) return;
    bar.classList.toggle('floating', on);
    bar.classList.toggle('night', on || startsDark);
  };
  addEventListener('scroll', float, { passive: true });
  addEventListener('pageshow', float);
  float();

  const menu = bar.querySelector('.menu');
  if (!menu) return;
  bar.classList.add('enhanced');
  const close = () => { menu.open = false; };
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
  document.addEventListener('pointerdown', (e) => { if (menu.open && !menu.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    const inside = menu.contains(document.activeElement);
    close();
    if (inside) menu.querySelector('summary').focus();
  });
  // Tabbing out closes it. Safari gives no relatedTarget when a link is tapped: leave that to the click.
  menu.addEventListener('focusout', (e) => { if (e.relatedTarget && !menu.contains(e.relatedTarget)) close(); });
  matchMedia('(min-width: 760px)').addEventListener('change', close);
})();
