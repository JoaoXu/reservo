// Isolated creator QA. /tmp/mm-auth/<slug>/auth.json must hold the local owner's Playwright storage state.
// With [headcount trade] only add the requested staff. No extra arguments also stress the catalogue.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const [, , slug, count, trade] = process.argv;
const out = process.env.OUT + '/' + slug;
assert(process.env.OUT && slug && /^[a-z0-9-]+$/.test(slug));
const url = 'http://' + slug + '.localhost:3423';
const names = [
  'Leonor Silva',
  'Rui Matos',
  'Camila Alves',
  'Maria do Carmo Pereira',
  'Gonçalo Leão',
  'Rosa Félix',
  'Carolina Costa',
  'Clara Pinheiro',
  'Inês Ferreira',
  'Alexandre Campos',
  'André Ramos',
  'Sara Lourenço',
  'João Vaz',
  'Matilde Gomes',
  'Ana Vieira',
];
const menus = [
  [
    'Cor & luz',
    'Balayage natural|Madeixas parciais|Retoque de raiz|Gloss tonalizante|Coloração global|Matização|Reflexos|Luzes de contorno|Correção de cor|Banho de brilho',
    65,
  ],
  [
    'Penteados',
    'Apanhado|Ondas|Tranças|Penteado de festa|Prova de noiva|Penteado de noiva|Coque|Semiapanhado|Alisamento com prancha|Caracóis',
    30,
  ],
  [
    'Cuidado capilar',
    'Hidratação|Reconstrução|Esfoliação do couro cabeludo|Máscara nutritiva|Massagem capilar|Nutrição intensiva|Detox|Proteção de cor|Ritual de óleos|Ritual de hidratação e reconstrução para cabelos encaracolados e muito compridos',
    25,
  ],
  [
    'Mãos e pés',
    'Manicure simples|Verniz de gel|Pedicure|Pedicure com verniz de gel|Manutenção de gel|Remoção de gel|Aplicação de gel|Nail art|Francesinha|Reparação de unha',
    15,
  ],
  [
    'Rosto e maquilhagem',
    'Limpeza facial|Máscara hidratante|Design de sobrancelhas|Maquilhagem de dia|Maquilhagem de noite|Prova de maquilhagem|Maquilhagem de noiva|Coloração de sobrancelhas|Ritual de rosto|Maquilhagem para fotografia',
    20,
  ],
];
const titles = {
  cabeleireiro: ['Corte e brushing', 'Cor e madeixas', 'Penteados e noivas'],
  barbearia: ['Corte clássico', 'Barba e bigode', 'Degradés'],
  massagem: ['Relaxamento', 'Massagem de costas', 'Massagem de pés'],
  rosto: ['Cuidado de rosto', 'Hidratação', 'Limpeza de pele'],
  unhas: ['Nail art', 'Gel', 'Pedicure'],
  depilacao: ['Linha', 'Cera'],
};
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    locale: 'pt-PT',
    reducedMotion: 'reduce',
    storageState: '/tmp/mm-auth/' + slug + '/auth.json',
  });
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  );
  page.setDefaultTimeout(5000);
  const metrics = {};
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    const geom = await page.evaluate(() => [
      innerWidth,
      document.documentElement.scrollWidth,
      document.documentElement.scrollHeight,
    ]);
    metrics[name] = geom;
    await page.screenshot({ path: out + '/scale-' + name + '.jpg', quality: 85 });
  };
  const submit = async (type, fields) => {
    await page.click('a[href="/admin/' + type + '/new"]');
    for (const [key, value] of Object.entries(fields))
      await page.fill('form.form [name="' + key + '"]', String(value));
    await page.click('form.form button[type=submit]');
    await page.waitForURL(url + '/admin/' + type + '?ok=saved');
  };
  const list = async (type) => {
    await page.goto(url + '/admin/' + type);
    await page.waitForSelector('a[href="/admin/' + type + '/new"]');
    return await page.locator('tbody a[href^="/admin/' + type + '/"]').allTextContents();
  };
  const staff = await list('team');
  for (const name of names) {
    if (staff.length >= Number(count ?? 15)) break;
    if (staff.includes(name)) continue;
    const i = staff.length;
    const specialties = count ? titles[trade] : menus.map((m) => m[0]);
    const title_pt = specialties[i % specialties.length];
    const fields = {
      name,
      title_pt,
      sort: i,
      bio_pt:
        i % 3 === 0
          ? 'Fale comigo sobre as suas preferências antes da sessão. Tenho horários disponíveis durante a semana.'
          : '',
    };
    for (let d = 1; d <= 5; d++) {
      fields['h_' + d + '_0_start'] = ['09:00', '10:00', '11:30'][i % 3];
      fields['h_' + d + '_0_end'] = ['17:00', '18:00', '19:30'][i % 3];
    }
    await submit('team', fields);
    staff.push(name);
  }
  metrics.team = (await list('team')).length;
  assert.equal(metrics.team, Number(count ?? 15));
  if (!count) {
    const services = await list('services');
    for (const [category, items, base] of menus) {
      for (const [i, name_pt] of items.split('|').entries()) {
        if (services.includes(name_pt)) continue;
        const description_pt =
          i === 9
            ? 'Começamos por conversar sobre o resultado que procura e o tempo disponível. Se tem fotografias de referência, traga-as consigo. A equipa ajuda a escolher os detalhes que melhor se adaptam à sua rotina. Para reservar vários serviços no mesmo dia, contacte o salão antes de marcar. O tempo indicado inclui a preparação e a finalização do serviço.'
            : '';
        await submit('services', {
          name_pt,
          category,
          duration_min: base + 5 * i,
          price: base + 2 * i,
          sort: services.length + 100,
          description_pt,
        });
        services.push(name_pt);
      }
    }
    metrics.services = (await list('services')).length;
    assert(metrics.services >= 50);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      for (const path of ['/admin/services', '/admin/team', '/', '/marcar']) {
        await page.goto(url + path);
        if (width === 320)
          metrics['reduced-motion-scroll' + path] = await page.evaluate(
            () => getComputedStyle(document.documentElement).scrollBehavior,
          );
        const key = (path.replaceAll('/', '') || 'home') + '-' + width;
        await shot(key);
        if (path === '/' || path === '/marcar') {
          if (path === '/marcar') {
            assert.equal(await page.locator('.option-name').count(), metrics.services);
            await page.locator('.book-jump a').filter({ hasText: 'Rosto e maquilhagem' }).click();
            await page.waitForFunction(() => location.hash.startsWith('#cat-'));
            await page.waitForFunction(() => {
              const top = document.querySelector(location.hash).getBoundingClientRect().top;
              return top >= document.querySelector('.book-jump').getBoundingClientRect().bottom - 1 && top < 160;
            });
          }
          const last = page.getByText('Maquilhagem para fotografia', { exact: true }).first();
          metrics[key + '-last'] = await last.count();
          if (await last.isVisible()) {
            await last.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await shot(key + '-last-row');
            if (path === '/marcar') {
              await last.click();
              await page.locator('#staff-any').waitFor();
              assert.equal(await page.locator('.chips .chip').count(), metrics.team + 1);
              await shot(key + '-staff');
              await Promise.all([
                page.waitForResponse((r) => r.url().includes('/api/slots?') && r.ok()),
                page.locator('.chips .chip').last().click(),
              ]);
              await page.locator('.slot').first().waitFor();
              await shot(key + '-calendar');
            }
          }
        }
      }
    }
  }
  await writeFile(out + '/scale.json', JSON.stringify(metrics, null, 2));
  console.log(slug, metrics);
} finally {
  await browser.close();
}
