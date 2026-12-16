import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc, localDateStr, addDays, weekdayOf, formatMoney } from '../src/lib/time.ts';
import { computeSlots } from '../src/domain/availability.ts';
import { html, raw, safeUrl } from '../src/lib/html.ts';
import { renderMarkdown } from '../src/lib/markdown.ts';
import { normalizePhone, FieldErrors, euros } from '../src/lib/validate.ts';
import { SignatureError, formEncode, methodFromStripe, readCheckout, signWebhook, verifyWebhook, type CheckoutSession } from '../src/domain/payments/stripe.ts';
import { encryptJson, decryptJson, hashPassword, verifyPassword } from '../src/lib/crypto.ts';
import { RESERVED_SLUGS, checkSite, normalizeSite, sameFields } from '../src/domain/sites.ts';
import { addPage, addSection, moveSection, switchFamily } from '../src/domain/site-edit.ts';
import { SECTION_SPECS, SECTION_TYPES, checkSection, mapSectionPhotos, youtubeId } from '../src/domain/sections.ts';
import { DIRECTIONS, DIRECTION_INFO, FONT_PAIRS, PALETTES, contrast, contrastProblems } from '../src/domain/design.ts';
import { ImageError, processImage, sniffImage } from '../src/lib/images.ts';
import { signRequest } from '../src/lib/sigv4.ts';
import sharp from 'sharp';
import { makeJpeg, makePng, pngClaiming } from './helpers/images.ts';
import { SpecError, parseClientSpec } from '../src/domain/provision.ts';
import { t, tb } from '../src/lib/i18n.ts';
import { DomainError, normalizeDomain } from '../src/domain/domains.ts';
import { securityHeaders, type Ctx } from '../src/http/core.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TZ = 'Europe/Lisbon';

test('Lisbon wall clock converts to UTC across daylight saving', () => {
  // Summer (UTC+1)
  assert.equal(zonedToUtc('2026-07-01', 10 * 60, TZ).toISOString(), '2026-07-01T09:00:00.000Z');
  // Winter (UTC+0)
  assert.equal(zonedToUtc('2026-12-01', 10 * 60, TZ).toISOString(), '2026-12-01T10:00:00.000Z');
  // Day clocks go back (25 Oct 2026): 10:00 is already winter time
  assert.equal(zonedToUtc('2026-10-25', 10 * 60, TZ).toISOString(), '2026-10-25T10:00:00.000Z');
  assert.equal(localDateStr(new Date('2026-10-20T23:30:00Z'), TZ), '2026-10-21');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(weekdayOf('2026-10-20'), 2); // Tuesday
});

test('slots respect hours, bookings, buffer, lead time and the spring-forward gap', () => {
  const now = new Date('2026-07-01T06:00:00Z'); // 07:00 Lisbon
  const busy = [{ start: zonedToUtc('2026-07-01', 12 * 60, TZ).getTime(), end: zonedToUtc('2026-07-01', 13 * 60 + 15, TZ).getTime() }];
  const slots = computeSlots(
    { date: '2026-07-01', tz: TZ, durationMin: 60, bufferMin: 15, slotIntervalMin: 30, now, minLeadMin: 120, maxAdvanceDays: 60 },
    [{ staffId: 'a', hours: [{ start_min: 9 * 60, end_min: 15 * 60 }], busy }],
  );
  const times = slots.map((s) => s.start.toISOString().slice(11, 16));
  // 09:00 Lisbon (08:00Z) is the first time after the 2 h lead (from 07:00)
  // 10:30 + 60 + 15 = 11:45 OK; 11:00 + 75 overlaps 12:00 booking; booking blocks until 13:15
  assert.deepEqual(times, ['08:00', '08:30', '09:00', '09:30', '12:30', '13:00']);

  // 29 Mar 2026: clocks jump 01:00 -> 02:00, so 01:xx does not exist
  const gap = computeSlots(
    { date: '2026-03-29', tz: TZ, durationMin: 30, bufferMin: 0, slotIntervalMin: 30, now: new Date('2026-03-01T00:00:00Z'), minLeadMin: 0, maxAdvanceDays: 60 },
    [{ staffId: 'a', hours: [{ start_min: 0, end_min: 180 }], busy: [] }],
  );
  const starts = gap.map((s) => s.start.getTime());
  assert.equal(new Set(starts).size, starts.length, 'no duplicate instants');
});

test('slots merge therapists and keep who is free at each time', () => {
  const now = new Date('2026-07-01T00:00:00Z');
  const slots = computeSlots(
    { date: '2026-07-02', tz: TZ, durationMin: 60, bufferMin: 0, slotIntervalMin: 60, now, minLeadMin: 0, maxAdvanceDays: 60 },
    [
      { staffId: 'a', hours: [{ start_min: 600, end_min: 720 }], busy: [] },
      { staffId: 'b', hours: [{ start_min: 660, end_min: 780 }], busy: [] },
    ],
  );
  assert.deepEqual(slots.map((s) => s.staffIds), [['a'], ['a', 'b'], ['b']]);
});

test('html escapes interpolated values but keeps nested templates', () => {
  const name = '<img src=x onerror=alert(1)>';
  assert.equal(html`<p>${name}</p>`.value, '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(html`<div>${html`<b>${'a&b'}</b>`}</div>`.value, '<div><b>a&amp;b</b></div>');
  assert.equal(html`${raw('<br>')}`.value, '<br>');
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('https://example.com/a'), 'https://example.com/a');
});

test('phone numbers normalise to E.164', () => {
  assert.equal(normalizePhone('912 345 678'), '+351912345678');
  assert.equal(normalizePhone('00351 912345678'), '+351912345678');
  assert.equal(normalizePhone('+44 7700 900123'), '+447700900123');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone('+351 812345678'), null);
});

test('euro amounts typed by people', () => {
  const e = new FieldErrors();
  assert.equal(euros({ v: '55' }, 'v', e), 5500);
  assert.equal(euros({ v: '55,5' }, 'v', e), 5550);
  assert.equal(euros({ v: '€ 12.30' }, 'v', e), 1230);
  assert.ok(e.ok);
  euros({ v: '12.345' }, 'v', e);
  assert.ok(!e.ok);
  assert.match(formatMoney(5550, 'pt'), /55,50/);
});

test('Stripe form encoding nests objects and arrays the way the API expects', () => {
  assert.equal(
    formEncode({ mode: 'payment', line_items: [{ price_data: { unit_amount: 1650, product_data: { name: 'Sinal: Massagem & óleos' } } }], skip: undefined, expand: ['payment_intent'] }),
    'mode=payment&line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=1650&line_items%5B0%5D%5Bprice_data%5D%5Bproduct_data%5D%5Bname%5D=Sinal%3A%20Massagem%20%26%20%C3%B3leos&expand%5B0%5D=payment_intent',
  );
});

test('Stripe webhooks: signature, tampering, replay window and secret rotation', () => {
  const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', account: 'acct_1', data: { object: { id: 'cs_1' } } });
  const now = 1_800_000_000;
  const header = signWebhook(body, 'whsec_test', now);
  assert.equal(verifyWebhook(body, header, 'whsec_test', now).id, 'evt_1');
  assert.throws(() => verifyWebhook(body.replace('cs_1', 'cs_2'), header, 'whsec_test', now), SignatureError, 'tampered body');
  assert.throws(() => verifyWebhook(body, header, 'whsec_other', now), SignatureError, 'wrong secret');
  assert.throws(() => verifyWebhook(body, header, 'whsec_test', now + 301), SignatureError, 'replayed too late');
  assert.throws(() => verifyWebhook(body, 'garbage', 'whsec_test', now), SignatureError);
  // While rotating secrets Stripe sends one v1 per secret.
  const rotated = `${header},v1=${signWebhook(body, 'whsec_new', now).split('v1=')[1]}`;
  assert.equal(verifyWebhook(body, rotated, 'whsec_new', now).id, 'evt_1');
});

test('a Checkout Session maps to what the booking should do', () => {
  const session = (over: Partial<CheckoutSession>): CheckoutSession => ({ id: 'cs_1', url: null, status: 'complete', payment_status: 'unpaid', amount_total: 1650, payment_intent: null, ...over });
  const pi = (status: string, extra: Record<string, unknown> = {}) => ({ id: 'pi_1', status, amount: 1650, payment_method: null, ...extra }) as never;
  assert.equal(readCheckout(session({ status: 'open' })).state, 'open');
  assert.equal(readCheckout(session({ status: 'expired' })).state, 'expired');
  assert.deepEqual(readCheckout(session({ payment_status: 'paid', payment_intent: pi('succeeded', { payment_method: { type: 'mb_way' } }) })), { state: 'paid', method: 'mb_way', intent: 'pi_1' });
  assert.equal(readCheckout(session({ payment_intent: pi('processing') })).state, 'waiting');
  assert.equal(readCheckout(session({ payment_intent: pi('requires_payment_method') })).state, 'failed');
  assert.equal(readCheckout(session({ payment_intent: pi('canceled') })).state, 'failed');
  assert.equal(methodFromStripe('mb_way'), 'mbway');
  assert.equal(methodFromStripe('card'), 'card');
  assert.equal(methodFromStripe('klarna'), 'online');
});

test('payment keys are encrypted at rest and tamper-evident', () => {
  const blob = encryptJson({ mbwayKey: 'ABC-123' });
  assert.ok(!blob.toString('utf8').includes('ABC-123'));
  assert.deepEqual(decryptJson(blob), { mbwayKey: 'ABC-123' });
  blob[blob.length - 1] ^= 1;
  assert.throws(() => decryptJson(blob));
});

test('password hashing', async () => {
  const h = await hashPassword('correct horse battery');
  assert.ok(await verifyPassword('correct horse battery', h));
  assert.ok(!(await verifyPassword('wrong', h)));
});

test('sites in the older shape are read as a home page of sections, with the texts moved in', () => {
  const file = '0123456789abcdef0123456789abcdef.jpg';
  const s = normalizeSite({
    template: 'studio',
    sections: [{ type: 'visit', enabled: true }, { type: 'services', enabled: false }, { type: 'bogus' }, { type: 'visit', enabled: false }, { type: 'team', enabled: false }],
    gallery: [{ file, alt_pt: 'Sala' }, { file: '../../etc/passwd.jpg' }], testimonials: [{ quote_pt: 'Ótimo', author: 'Ana' }], faq: [{ q_pt: 'P?', a_pt: 'R.' }],
  }, { content: { tagline_pt: 'Corte clássico', intro_pt: 'Desde 2016.', about_pt: 'Sobre.', hours_note_pt: 'Fechado ao domingo.' }, theme: { cover_file: file, palette: 'carvao', font: 'condensed' } });
  assert.deepEqual(s.design, { direction: 'dark', palette: 'carvao', font: 'oswald' }, 'Studio became the dark direction; palette kept, old font name mapped');
  assert.equal(s.schema, 2);
  assert.equal(s.pages.length, 1);
  const home = s.pages[0];
  assert.equal(home.slug, '');
  // Each missing type goes before the first present section that comes later by default (here: visit).
  assert.deepEqual(home.sections.map((x) => x.type), ['hero', 'about', 'gallery', 'reviews', 'faq', 'hours_location', 'services', 'team']);
  assert.deepEqual(home.sections.map((x) => x.id), ['hero', 'about', 'gallery', 'reviews', 'faq', 'visit', 'services', 'team'], 'stable ids');
  const by = (t: string) => home.sections.find((x) => x.type === t)!;
  assert.equal(by('services').visible, true, 'services could never be hidden');
  assert.equal(by('team').visible, false);
  assert.deepEqual(by('hero').data, { headline_pt: 'Corte clássico', intro_pt: 'Desde 2016.', photo: file, openings: true });
  assert.equal(by('hero').variant, 'photo');
  assert.deepEqual(by('gallery').data.photos, [{ file, alt_pt: 'Sala' }], 'paths that are not library photos are dropped');
  assert.deepEqual(by('reviews').data.items, [{ quote_pt: 'Ótimo', name: 'Ana' }]);
  assert.equal(by('hours_location').data.note_pt, 'Fechado ao domingo.');
  assert.equal(normalizeSite(null).design.direction, 'organic');
  // Schema 1 documents with pages: theme -> direction, the tenant's palette and font carried over.
  const v1 = normalizeSite({ theme: 'salao', pages: [{ id: 'home', slug: '', title_pt: 'Início', sections: [] }] }, { theme: { palette: 'lilas', font: 'geometric' } });
  assert.deepEqual(v1.design, { direction: 'soft', palette: 'lilas', font: 'jost' });
  // A font the direction doesn't offer falls back to its first.
  assert.equal(normalizeSite({ design: { direction: 'dark', palette: 'noite', font: 'jost' }, pages: [] }).design.font, 'oswald');
  assert.ok(normalizeSite(null).pages[0].sections.every((x) => x.visible));
});

test('sections: content is checked against its type; problems are named, the result is always safe', () => {
  const file = '0123456789abcdef0123456789abcdef.webp';
  assert.deepEqual(checkSection({ type: 'slider' }).problems, ['type: unknown section type']);
  const r = checkSection({ id: 'g1', type: 'gallery', variant: 'carousel', data: { title_pt: 'x'.repeat(81), photos: [{ file }, { file: 'https://x.example/a.jpg' }, { file: '../a.jpg' }], extra: '<b>' } });
  assert.equal(r.section!.variant, 'grid', 'an unknown variant falls back');
  assert.deepEqual(r.section!.data, { title_pt: 'x'.repeat(80), captions: true, photos: [{ file }] }, 'trimmed, unknown keys dropped, only library photos');
  assert.deepEqual(r.problems, ['variant: must be one of grid, masonry, row', 'data.title_pt: at most 80 characters', 'data.photos[1].file: not a photo from the library', 'data.photos[2].file: not a photo from the library']);
  const reviews = checkSection({ type: 'reviews', data: { items: [{ quote_pt: 'Muito bom' }, { name: 'Só nome' }, ...Array.from({ length: 12 }, () => ({ quote_pt: 'q' }))] } });
  assert.deepEqual(reviews.problems, ['data.items: at most 12 items', 'data.items[1].quote_pt: required']);
  assert.equal((reviews.section!.data.items as unknown[]).length, 12);
  const link = (v: string) => checkSection({ type: 'text_image', data: { title_pt: 'T', link: v } }).problems;
  for (const ok of ['booking', 'page:historia', 'https://example.pt/x']) assert.deepEqual(link(ok), [], ok);
  for (const bad of ['javascript:alert(1)', 'http://example.pt', 'page:Bad Slug', '/admin']) assert.equal(link(bad).length, 1, bad);
  assert.deepEqual(checkSection({ type: 'banner', data: { text_pt: 'Fechado', until: '2026-13-45' } }).problems, ['data.until: must be a date (YYYY-MM-DD)']);
  assert.deepEqual(checkSection({ type: 'video', data: {} }, '', { strict: true }).problems, ['data.url: required']);
  assert.deepEqual(checkSection({ type: 'video', data: {} }).problems, [], 'a new, still empty section is allowed (it just doesn’t show)');
  assert.equal(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://vimeo.com/123'), null);
  assert.equal(youtubeId('http://youtu.be/dQw4w9WgXcQ'), null, 'https only');
  // Text is plain: control characters go, markup stays as text (escaped when rendered).
  assert.equal(checkSection({ type: 'cta', data: { title_pt: ' <b>Olá</b>\u0007 ' } }).section!.data.title_pt, '<b>Olá</b>');
  // Every type has at least one variant, and a blank section of each type is valid.
  for (const t of SECTION_TYPES) {
    assert.ok(SECTION_SPECS[t].variants.length >= 1, t);
    const required = ['banner', 'cta', 'video'].includes(t);
    assert.equal(checkSection({ type: t }, '', { strict: true }).problems.length > 0, required, t);
    assert.deepEqual(checkSection({ type: t }).problems, [], `${t}: a blank section can be added`);
  }
  // Client files swap image paths for library names.
  const mapped = mapSectionPhotos(checkSection({ type: 'history', data: { entries: [{ title_pt: 'A', photo: file }] } }).section!, () => 'mapped.webp');
  assert.equal((mapped.data.entries as { photo: string }[])[0].photo, 'mapped.webp');
});

test('section positions are bounded, immutable, and preserve the other sections', () => {
  const page = checkSite({ pages: [{ slug: '', sections: [] }] }).site;
  const pid = page.pages[0].id;
  const first = addSection(page, pid, 'about', 'text');
  const last = addSection(first.site, pid, 'about', 'text');
  const middle = addSection(last.site, pid, 'text_image', 'image_left', 1);
  const moved = moveSection(middle.site, pid, last.section.id, 0);
  assert.deepEqual(middle.site.pages[0].sections, [first.section, middle.section, last.section]);
  assert.deepEqual(moved.pages[0].sections, [last.section, first.section, middle.section]);
  assert.deepEqual(moveSection(moved, pid, last.section.id, 2), middle.site);
  for (const bad of [-1, 0.5, 3, NaN]) {
    assert.throws(() => moveSection(moved, pid, last.section.id, bad), /invalid section position/);
    assert.throws(() => addSection(last.site, pid, 'about', 'text', bad), /invalid section position/);
  }
});

test('family layouts survive adding a section and creating a page from a template', () => {
  const legacy = checkSite({ pages: [{ slug: '', sections: [] }] }).site;
  const studio = switchFamily(legacy, 'studio');
  const { site, section } = addSection(studio, studio.pages[0].id, 'hero', 'type');
  assert.equal(section.variant, 'type');
  const story = addPage(site, { title_pt: 'História', title_en: 'Story', slug: 'historia', template: 'historia' });
  assert.deepEqual(checkSite(story.site).problems, []);
  assert.throws(() => addSection(studio, studio.pages[0].id, 'hero', 'split'), /unknown section type or variant/);
});

test('pages: the home page first, addresses unique and not taken by the app, limits', () => {
  const ok = checkSite({ theme: 'salao', pages: [{ slug: '', sections: [] }, { slug: 'historia', title_pt: 'História', sections: [{ type: 'history', data: {} }] }] });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.site.pages[1].show_in_nav, true);
  const bad = checkSite({ theme: 'disco', pages: [
    { slug: 'inicio', sections: [] }, { slug: 'marcar', title_pt: 'X' }, { slug: 'Nossa Casa', title_pt: 'X' }, { slug: 'x', title_pt: 'X' },
    { slug: 'equipa', title_pt: 'A' }, { slug: 'equipa', title_pt: 'B' }, { slug: 'sem-titulo' },
  ] });
  assert.deepEqual(bad.problems, [
    'design.direction: must be one of organic, soft, dark, editorial, minimal',
    'pages[0].slug: the first page is the home page and has no address',
    'pages[1].slug: this address is used by the site itself',
    'pages[2].slug: use 2 to 40 lowercase letters, digits and hyphens',
    'pages[3].slug: use 2 to 40 lowercase letters, digits and hyphens',
    'pages[5].slug: "equipa" is used twice',
    'pages[6].title_pt: required',
  ]);
  for (const slug of ['admin', 'api', 'reserva', 'pay', 'criar', 'ops']) assert.ok(RESERVED_SLUGS.has(slug), slug);
  assert.deepEqual(checkSite({ pages: Array.from({ length: 11 }, (_, i) => ({ slug: i ? `p${i}x` : '', title_pt: 'P' })) }).problems, ['pages: at most 10']);
});

test('directions: each with its own fonts and readable palettes', () => {
  assert.ok(DIRECTIONS.length >= 3);
  for (const k of DIRECTIONS) {
    assert.ok(DIRECTION_INFO[k].fonts.length >= 2 && DIRECTION_INFO[k].palettes.length >= 3, k);
    for (const f of DIRECTION_INFO[k].fonts) assert.ok(FONT_PAIRS.includes(f), `${k}: ${f}`);
    for (const p of DIRECTION_INFO[k].palettes) assert.ok(PALETTES[p], `${k}: ${p}`);
  }
});

test('colour contrast follows WCAG, and every preset palette is readable', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#ffffff').toFixed(2), '4.48');
  for (const [k, p] of Object.entries(PALETTES)) {
    assert.deepEqual(contrastProblems(p), [], `palette ${k}`);
    assert.ok(contrast('#ffffff', p.accent) >= 4.5, `white on accent, palette ${k}`); // selected time slots
  }
  const bad = contrastProblems({ ink: '#1d3a35', paper: '#6f7a75', accent: '#7a4e63', soft: '#dfe7e1' });
  assert.deepEqual(bad.map((b) => `${b.rule.a}/${b.rule.b}`), ['ink/paper', 'accent/paper']);
});

test('site versions compare by content, ignoring key order and empty fields', () => {
  const site = normalizeSite({});
  assert.ok(sameFields({ name: 'A', content: { city: 'Lisboa', phone: '' }, theme: {}, site }, { name: 'A', content: { city: 'Lisboa' }, theme: {}, site }));
  assert.ok(!sameFields({ name: 'A', content: { city: 'Lisboa' }, theme: {}, site }, { name: 'A', content: { city: 'Porto' }, theme: {}, site }));
});

test('business type wording falls back to the default', () => {
  assert.equal(tb('pt', 'barber', 'book.step_staff'), 'Barbeiro');
  assert.equal(tb('en', 'salon', 'book.step_staff'), 'Stylist');
  assert.equal(tb('pt', 'massage', 'book.step_staff'), t('pt', 'book.step_staff'));
  assert.equal(tb('pt', 'beauty', 'services.title'), t('pt', 'services.title'));
});

test('client files: the Maré template is valid', () => {
  const spec = parseClientSpec(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'clients', 'mare.json'), 'utf8')));
  assert.equal(spec.slug, 'mare');
  assert.equal(spec.services.length, 7);
  assert.equal(spec.services[0].price_cents, 5500);
  const ines = spec.staff.find((s) => s.name === 'Inês Carvalho')!;
  assert.deepEqual(ines.hours.filter(([wd]) => wd === 4), [[4, 720, 1200]]); // Thursday 12:00-20:00
  assert.ok(!ines.services.includes('Massagem pré-natal'));
});

test('client files: the Navalha barbershop demo is valid and uses the dark direction', () => {
  const spec = parseClientSpec(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'clients', 'navalha.json'), 'utf8')));
  assert.equal(spec.business_type, 'barber');
  assert.equal(spec.site.layout.design.direction, 'dark');
  assert.equal(spec.site.layout.pages[0].sections.find((x) => x.type === 'services')!.variant, 'board');
  assert.deepEqual([spec.site.layout.design.palette, spec.site.layout.design.font, spec.site.theme.accent], ['carvao', 'oswald', PALETTES.carvao.accent]);
  assert.equal(spec.owner.password, 'navalha-demo-2026');
  assert.ok(spec.services.every((s) => s.category_en));
});

test('client files: the Esmalte nail salon demo is valid, with two pages', () => {
  const spec = parseClientSpec(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'clients', 'esmalte.json'), 'utf8')));
  assert.equal(spec.business_type, 'nails');
  assert.equal(spec.site.layout.design.direction, 'soft');
  assert.deepEqual(spec.site.layout.pages.map((p) => p.slug), ['', 'historia']);
  assert.ok(spec.site.images.paths.every((p) => p.startsWith('esmalte/')));
  assert.equal(spec.services.length, 7);
});

test('client files: every problem is reported with where it is', () => {
  const bad = {
    slug: 'Casa Lotus', name: 'Casa', business_type: 'spa', status: 'active',
    owner: { email: 'nope', name: 'Ana', password: 'secret-password-1' },
    payments: { provider: 'mock' },
    site: {
      theme: 'magazine', content: { whatsapp: '912 345 678', colour: 'x' }, look: { ink: 'blue', paper: '#6f7a75' },
      pages: [{ slug: '', sections: [{ type: 'slider' }, { type: 'gallery', data: { photos: [{ file: '../../etc/passwd.jpg' }] } }, { type: 'faq', data: { items: [{ q_pt: 'Só pergunta' }] } }] }],
    },
    services: [{ name_pt: 'Corte', duration_min: 30, price_eur: 12.345 }, { name_pt: 'Corte', duration_min: 2, price_eur: 10 }],
    staff: [{ name: 'Rui', services: ['Barba'], hours: { mon: ['9-13'], funday: [] } }],
  };
  let err: SpecError | undefined;
  try { parseClientSpec(bad); } catch (e) { err = e as SpecError; }
  assert.ok(err instanceof SpecError);
  const expected = ['slug:', 'business_type:', 'owner.email:', 'payments.provider:', 'site.content.whatsapp:', 'site.content.colour:',
    'site.look.ink:', 'site.look: text on the background has contrast', 'site.pages[0].sections[0].type:', 'site.direction:',
    'site.pages[0].sections[1].data.photos[0].file:', 'site.pages[0].sections[2].data.items[0].a_pt:', 'owner.password:', 'services[0].price_eur:', 'services[1].name_pt:', 'services[1].duration_min:',
    'staff[0].services:', 'staff[0].hours.mon:', 'staff[0].hours.funday:'];
  for (const p of expected) assert.ok(err.problems.some((x) => x.startsWith(p)), `expected a problem for ${p}\n${err.problems.join('\n')}`);
});

test('uploads are re-encoded: turned upright, without metadata, as WebP at a few widths', async () => {
  const input = await makeJpeg(2400, 1200, { orientation: 6 });
  assert.ok((await sharp(input).metadata()).exif && input.includes('PhoneCo'), 'the test photo has EXIF');
  const photo = await processImage(input);
  assert.deepEqual(photo.copies.map((c) => [c.width, c.height]), [[1200, 2400], [800, 1600], [400, 800]], 'upright, never enlarged, smaller copies');
  for (const c of photo.copies) {
    assert.equal(sniffImage(c.data), 'image/webp');
    assert.equal((await sharp(c.data).metadata()).exif, undefined, 'no EXIF left (GPS, camera)');
    assert.ok(!c.data.includes('PhoneCo') && !c.data.includes('made on a phone'));
  }
  assert.match(photo.color, /^#[0-9a-f]{6}$/);

  const wide = await processImage(await makeJpeg(3000, 1000));
  assert.deepEqual(wide.copies.map((c) => c.width), [1600, 800, 400]);
  const tiny = await processImage(makePng(3, 2, 'GPS 38.71,-9.13'));
  assert.deepEqual(tiny.copies.map((c) => [c.width, c.height]), [[3, 2]]);
  assert.ok(!tiny.copies[0].data.includes('GPS'));

  for (const bad of [Buffer.from('GIF89a......'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from('hello'), Buffer.alloc(0)]) {
    assert.equal(sniffImage(bad), null);
    await assert.rejects(processImage(bad), ImageError);
  }
  await assert.rejects(processImage(pngClaiming(10_000, 10_000)), ImageError, 'more pixels than a container can decode');
  await assert.rejects(processImage((await makeJpeg(200, 200)).subarray(0, 300)), ImageError, 'truncated file refused');
});

test('S3 request signing matches the example in the AWS documentation', () => {
  const h = signRequest({
    method: 'GET', url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'), region: 'us-east-1', service: 's3',
    headers: { range: 'bytes=0-9' }, payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    credentials: { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' },
    now: new Date('2013-05-24T00:00:00Z'),
  });
  assert.equal(h.authorization, 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  const withToken = signRequest({ method: 'PUT', url: new URL('https://b.s3.eu-west-1.amazonaws.com/t/x/a.jpg'), region: 'eu-west-1', service: 's3', body: 'x',
    credentials: { accessKeyId: 'A', secretAccessKey: 'S', sessionToken: 'TOKEN' } });
  assert.equal(withToken['x-amz-security-token'], 'TOKEN');
  assert.match(withToken.authorization, /SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token,/);
});

test('own domains: names are normalised and platform addresses refused', () => {
  assert.equal(normalizeDomain(' CasaLotus.PT. '), 'casalotus.pt');
  assert.equal(normalizeDomain('maré.pt'), 'xn--mar-dma.pt', 'accented names become punycode');
  for (const bad of ['casalotus', 'casa lotus.pt', '-x.pt', 'x-.pt', 'http://x.pt', '10.0.0.1', 'a..pt', 'mare.localhost', 'localhost']) {
    assert.throws(() => normalizeDomain(bad), DomainError, bad);
  }
});

test('HSTS covers subdomains only on the platform domain, never on a business\'s own domain', () => {
  const hsts = (host: string) => securityHeaders({ host, nonce: 'n' } as Ctx, true)['strict-transport-security'];
  assert.equal(hsts('mare.localhost'), 'max-age=31536000; includeSubDomains');
  assert.equal(hsts('casalotus.pt'), 'max-age=31536000');
  assert.equal(securityHeaders({ host: 'casalotus.pt', nonce: 'n' } as Ctx, false)['strict-transport-security'], undefined);
});

test('TOTP: RFC 6238 test vectors, base32 round trip, clock drift and one use per code', async () => {
  const { base32Decode, base32Encode, totpCode, verifyTotp, otpauthUrl } = await import('../src/lib/totp.ts');
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(base32Decode(secret).toString(), '12345678901234567890');
  assert.equal(base32Decode('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq').toString(), '12345678901234567890', 'spaces, dashes and case are ignored');
  for (const [time, code] of [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']] as const) {
    assert.equal(totpCode(secret, Math.floor(time / 30), 8), code, `T=${time}`);
  }
  const now = 1_800_000_000_000;
  const step = Math.floor(now / 30_000);
  const code = totpCode(secret, step);
  assert.equal(verifyTotp(secret, code, 0, now), step);
  assert.equal(verifyTotp(secret, code.slice(0, 3) + ' ' + code.slice(3), 0, now), step, 'a space in the middle is fine');
  assert.equal(verifyTotp(secret, totpCode(secret, step - 1), 0, now), step - 1, 'the previous 30 seconds still count');
  assert.equal(verifyTotp(secret, totpCode(secret, step - 2), 0, now), null, 'a minute old is too old');
  assert.equal(verifyTotp(secret, code, step, now), null, 'a code works once');
  assert.equal(verifyTotp(secret, '12345', 0, now), null);
  assert.match(otpauthUrl('Marca-me', 'ops@localhost', secret), /^otpauth:\/\/totp\/Marca-me%3Aops%40localhost\?secret=GEZD.*&issuer=Marca-me&/);
});

test('towns take the right preposition in Portuguese', async () => {
  const { inTown } = await import('../src/lib/i18n.ts');
  const { fill } = await import('../src/domain/presets.ts');
  assert.equal(inTown('Lisboa'), 'em Lisboa');
  assert.equal(inTown('Porto'), 'no Porto');
  assert.equal(inTown('maia'), 'na maia');
  assert.equal(inTown('Porto', 'en'), 'in Porto');
  assert.equal(fill('Corte e barba em {town}. {name} fica em {town}.', { name: 'Navalha', town: 'Porto' }), 'Corte e barba no Porto. Navalha fica no Porto.');
  assert.equal(fill('Haircuts in {town}.', { name: 'X', town: 'Porto' }), 'Haircuts in Porto.');
});

test('legal Markdown: headings, lists, tables, bold and links; everything else escaped', () => {
  const out = renderMarkdown([
    '## Anexo I', '', 'Texto com **negrito** e [EUR-Lex](https://eur-lex.europa.eu/x) e <script>x</script>.', '',
    '- um', '- dois', '', '2. b', '3. c', '', '1) primeiro', '',
    '| A | B |', '| --- | --- |', '| <b>1</b> | 2 |', '', '[mau](javascript:alert(1))', '', '[acordo](/dpa) e [fora](//evil.example/x)',
  ].join('\n')).value;
  assert.match(out, /<h2>Anexo I<\/h2>/);
  assert.match(out, /<strong>negrito<\/strong>/);
  assert.match(out, /<a href="https:\/\/eur-lex.europa.eu\/x" rel="noopener">EUR-Lex<\/a>/);
  assert.match(out, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(out, /<ul><li>um<\/li><li>dois<\/li><\/ul>/);
  assert.match(out, /<ol start="2"><li>b<\/li><li>c<\/li><\/ol>/);
  assert.match(out, /<ol><li>primeiro<\/li><\/ol>/);
  assert.match(out, /<th>A<\/th><th>B<\/th>.*<td>&lt;b&gt;1&lt;\/b&gt;<\/td>/s);
  assert.doesNotMatch(out, /href="javascript/);
  assert.match(out, /<a href="\/dpa" rel="noopener">acordo<\/a>/, 'a path on the same host');
  assert.doesNotMatch(out, /href="\/\//, 'never a protocol-relative link');
});

test('price list: pasted lines become services; headings set the category; the person checks before saving', async () => {
  const { parsePriceList, MAX_PARSED } = await import('../src/domain/price-list.ts');
  const { PRESETS } = await import('../src/domain/presets.ts');
  const rows = parsePriceList([
    'MÃOS', 'Gel 25€ 60min', 'Manicure simples - 12,50 €', 'Verniz gel ........ 18€ (45 min)', '',
    'Pés', 'Pedicure 1h30 30 euros', 'Corte + barba 1h 20 euros', '€ 15 Retirar gel', 'Spa dos pés: 35',
    'Promoções de Natal!', '1,5h massagem 40€',
  ].join('\n'), PRESETS.unhas.services);
  const brief = rows.map((r) => [r.name_pt, r.price_eur, r.duration_min, r.category, r.duration_given]);
  assert.deepEqual(brief, [
    ['Gel', 25, 60, 'Mãos', true],
    ['Manicure simples', 12.5, rows[1].duration_min, 'Mãos', false],
    ['Verniz gel', 18, 45, 'Mãos', true],
    ['Pedicure', 30, 90, 'Pés', true],
    ['Corte + barba', 20, 60, 'Pés', true],
    ['Retirar gel', 15, rows[5].duration_min, 'Pés', false],
    ['Spa dos pés', 35, rows[6].duration_min, 'Pés', false],
    ['massagem', 40, 90, 'Pés', true],
  ]);
  assert.ok(rows[1].duration_min >= 5, 'a duration not given takes the trade’s default');
  assert.deepEqual(parsePriceList('Olá!\nMarcações por mensagem\n\n', PRESETS.unhas.services), [], 'text without prices gives nothing');
  assert.equal(parsePriceList(Array.from({ length: 40 }, (_, i) => `Serviço ${i} 10€`).join('\n'), PRESETS.unhas.services).length, MAX_PARSED);
  assert.equal(parsePriceList('Coloração 99999€', PRESETS.cabeleireiro.services).length, 0, 'an impossible price is skipped');
});

test('sign-up proposals: three different directions, the trade’s first; nudges re-rank them', async () => {
  const { proposals, NUDGES } = await import('../src/domain/design.ts');
  for (const d of DIRECTIONS) {
    const three = proposals(d);
    assert.equal(three.length, 3);
    assert.equal(new Set(three.map((p) => p.direction)).size, 3, 'three different directions');
    assert.equal(three[0].direction, d, 'the trade’s own direction comes first');
    for (const n of NUDGES) for (const p of proposals(d, [n, n])) {
      assert.ok(DIRECTION_INFO[p.direction].palettes.includes(p.palette), 'only palettes made for that direction');
      assert.deepEqual(contrastProblems(PALETTES[p.palette]), []);
    }
  }
  assert.ok(proposals('organic', ['forte']).some((p) => p.direction === 'dark'), '«mais forte» brings the dark direction in');
  assert.ok(!proposals('dark', ['calmo']).some((p) => p.direction === 'dark'), '«mais calmo» takes it out');
  assert.notDeepEqual(proposals('soft', ['escuro']), proposals('soft'), '«mais escuro» changes the looks');
  assert.notDeepEqual(proposals('soft', ['claro']), proposals('soft', ['escuro']));
});

test('web push: RFC 8291 example encrypts byte for byte; VAPID tokens verify with the public key', async () => {
  const { b64u, encryptPayload, generateVapidKeys, vapidAuthorization, allowedEndpoint } = await import('../src/lib/webpush.ts');
  const { createPublicKey, verify } = await import('node:crypto');
  // RFC 8291, appendix A.
  const body = encryptPayload(Buffer.from('When I grow up, I want to be a watermelon'),
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { asPrivate: b64u.decode('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: b64u.decode('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(b64u.encode(body),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');

  // RFC 8292: a JWT for the endpoint's origin, ES256, checked with the public key the header carries.
  const keys = generateVapidKeys();
  const auth = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, 'mailto:ola@example.com', Date.UTC(2026, 11, 14));
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(auth)!;
  assert.equal(m[4], keys.publicKey);
  const claims = JSON.parse(b64u.decode(m[2]).toString());
  assert.deepEqual(claims, { aud: 'https://fcm.googleapis.com', exp: Date.UTC(2026, 11, 14) / 1000 + 12 * 3600, sub: 'mailto:ola@example.com' });
  const pub = b64u.decode(keys.publicKey);
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u.encode(pub.subarray(1, 33)), y: b64u.encode(pub.subarray(33)) }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, b64u.decode(m[3])));

  // Only real push services: never an internal address.
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/QK', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(allowedEndpoint(ok), ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com.evil.example/x', 'https://localhost/x', 'https://fcm.googleapis.com:8443/x']) assert.ok(!allowedEndpoint(bad), bad);
});

test('QR codes: Reed-Solomon, format and version bits match the standard; sizes, finders and capacity', async () => {
  const { rsRemainder, formatBits, versionBits, qrMatrix, qrSvg, capacity, QrError } = await import('../src/lib/qr.ts');
  // ISO/IEC 18004 annex I: «01234567», version 1-M.
  assert.deepEqual(rsRemainder([0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11], 10),
    [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  assert.equal(formatBits(0), 0b101010000010010, 'level M, mask 0');
  assert.equal(formatBits(2), 0b101111001111100, 'level M, mask 2');
  assert.equal(versionBits(7), 0x07c94);
  assert.equal(versionBits(10), 0x0a4d3);
  assert.deepEqual([1, 2, 7, 10].map(capacity), [14, 26, 122, 213]);
  const { modules, version } = qrMatrix('https://mare.marcame.pt/');
  assert.equal(version, 2);
  assert.equal(modules.length, 25);
  const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  for (const [ox, oy] of [[0, 0], [18, 0], [0, 18]]) {
    assert.deepEqual(finder.map((_, y) => modules[oy + y].slice(ox, ox + 7).map((d) => (d ? '1' : '0')).join('')), finder);
  }
  assert.equal(modules[4 * version + 9][8], true, 'the dark module');
  assert.match(qrSvg('x'), /^<svg [^>]*viewBox="0 0 29 29"/, 'version 1 plus the quiet zone');
  assert.throws(() => qrMatrix('x'.repeat(214)), QrError);
});

test('AI copy refuses unsupported booking and payment claims in both languages', async () => {
  const { textProblem } = await import('../src/ai/validate.ts');
  for (const text of ['Dura vinte minutos.', 'It takes half an hour.', 'Aberto aos domingos.', 'Open every day.', 'Aceitamos MB WAY.', 'A deposit is required.']) {
    assert.ok(textProblem(text), text);
  }
  assert.equal(textProblem('Um espaço para cuidar dos seus caracóis.'), null);
});
