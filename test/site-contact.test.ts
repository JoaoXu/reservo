// Public contact details: what the site may show, the map link and Instagram.
// Offline: no network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIES } from '../src/domain/families.ts';
import { blankSection } from '../src/domain/sections.ts';
import { switchFamily } from '../src/domain/site-edit.ts';
import { checkSite } from '../src/domain/sites.ts';
import { publicAddress, type SiteConfig, type Tenant, type TenantContent } from '../src/domain/tenants.ts';
import type { Ctx } from '../src/http/core.ts';
import { businessTab } from '../src/web/admin/site.ts';
import { contactJsonLd, instagramHandle, instagramLink, instagramToSave, mapLink, mapQuery } from '../src/web/contact.ts';
import { photos, renderPage, type RenderCtx } from '../src/web/sections.ts';

const OWN_MAP = 'https://maps.app.goo.gl/abc123';
const saved: TenantContent = { address: 'Rua Secreta 9', postal_code: '3000-351', city: 'Coimbra', map_url: OWN_MAP };
const search = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

const older = checkSite({ pages: [{ slug: '', sections: [blankSection('hero'), blankSection('hours_location')] }] }).site;
const sites: [string, SiteConfig][] = [['earlier design', older], ...FAMILIES.map((f): [string, SiteConfig] => [f, switchFamily(older, f, {})])];
const tenantWith = (content: TenantContent) => ({
  id: '00000000-0000-4000-8000-000000000001', slug: 'teste', name: 'Estúdio Teste', status: 'active', business_type: 'salon',
  timezone: 'Europe/Lisbon', default_locale: 'pt', content, theme: {}, site: {},
}) as unknown as Tenant;
function render(site: SiteConfig, content: TenantContent, editing = false): string {
  const rc: RenderCtx = { tenant: tenantWith(content), site, l: 'pt', services: [], staff: [], hours: new Map(), openings: [], pics: photos(new Map()), editing };
  return renderPage(site.pages[0], rc).body.value;
}
const linkTo = (out: string, href: string): string | undefined => out.match(/<a [^>]*>/g)?.find((x) => x.includes(`href="${href.replaceAll('&', '&amp;')}"`));

test('home visits and private addresses: no street, postcode or map anywhere, previews included', () => {
  for (const flags of [{ mobile: true }, { address_private: true }, { mobile: true, address_private: true }]) {
    const c = { ...saved, ...flags };
    assert.deepEqual(publicAddress(c), { address: '', postal_code: '', map_url: '' });
    assert.equal(mapLink(c), '');
    assert.equal(mapLink({ ...c, map_url: '' }), '', 'and none is generated');
    assert.deepEqual(contactJsonLd(c), { address: { '@type': 'PostalAddress', addressLocality: 'Coimbra', addressCountry: 'PT' } });
    for (const [name, site] of sites) {
      for (const editing of [false, true]) {
        const out = render(site, c, editing);
        assert.match(out, /Coimbra/, `${name}: still says the town`);
        assert.doesNotMatch(out, /Rua Secreta|3000-351|maps\.app|google\.com\/maps/, name);
      }
    }
  }
});

test('a public address: shown with the owner’s map link, or a generated one, without a referrer', () => {
  for (const [name, site] of sites) {
    const own = render(site, saved);
    assert.match(own, /Rua Secreta 9/, name);
    assert.match(linkTo(own, OWN_MAP) ?? '', /rel="noopener noreferrer"/, name);
    const made = render(site, { ...saved, map_url: '' });
    assert.match(linkTo(made, search('Rua Secreta 9, 3000-351 Coimbra')) ?? '', /rel="noopener noreferrer"/, name);
  }
  assert.deepEqual(contactJsonLd(saved), { address: { '@type': 'PostalAddress', streetAddress: 'Rua Secreta 9', postalCode: '3000-351', addressLocality: 'Coimbra', addressCountry: 'PT' } });
});

test('map search: the town and postcode appear once', () => {
  const q = (address: string, postal_code = '', city = '') => mapQuery({ address, postal_code, city });
  assert.equal(q('Avenida Sá da Bandeira 77, Coimbra', '3000-351', 'Coimbra'), 'Avenida Sá da Bandeira 77, 3000-351 Coimbra');
  assert.equal(q('Rua da Rosa 120, Bairro Alto', '1200-389', 'Lisboa'), 'Rua da Rosa 120, Bairro Alto, 1200-389 Lisboa');
  assert.equal(q('Rua X 5, 3000-351 coimbra', '3000-351', 'Coimbra'), 'Rua X 5, 3000-351 Coimbra');
  assert.equal(q('Rua X 5 3000-351 Coimbra', '3000-351', 'Coimbra'), 'Rua X 5, 3000-351 Coimbra');
  assert.equal(q('Praça do Giraldo 1, Evora', '', 'Évora'), 'Praça do Giraldo 1, Évora');
  assert.equal(q('Rua do Porto 5', '', 'Porto'), 'Rua do Porto 5, Porto', 'a town inside a street name stays');
  assert.equal(q('Rua X 1200', '1200', 'Lisboa'), 'Rua X 1200, 1200 Lisboa', 'a door number stays');
});

test('map search: none when the address can’t be found from what is there', () => {
  for (const c of [{}, { city: 'Lisboa' }, { address: 'Lisboa', city: 'Lisboa' }, { address: '-', city: 'Lisboa' }, { address: 'Rua Direita 1' }]) {
    assert.equal(mapLink(c), '', JSON.stringify(c));
  }
});

test('map links saved earlier: web addresses are kept as they are, others fall back to the address', () => {
  assert.equal(mapLink({ map_url: OWN_MAP }), OWN_MAP, 'even without an address');
  assert.equal(mapLink({ ...saved, map_url: 'http://maps.google.com/?q=Rua+X' }), 'http://maps.google.com/?q=Rua+X');
  for (const map_url of ['javascript:alert(1)', 'data:text/html,x', 'maps.app.goo.gl/abc', '/admin']) {
    assert.equal(mapLink({ ...saved, map_url }), search('Rua Secreta 9, 3000-351 Coimbra'), map_url);
    assert.equal(mapLink({ map_url }), '', map_url);
  }
});

test('Instagram: usernames and profile links become one username', () => {
  for (const v of ['mare.lisboa', '@mare.lisboa', ' @ mare.lisboa ', 'https://www.instagram.com/mare.lisboa/', 'https://instagram.com/mare.lisboa?igsh=abc%3D',
    'http://m.instagram.com/mare.lisboa', 'instagram.com/mare.lisboa', 'www.instagram.com/@mare.lisboa', 'https://instagram.com/_u/mare.lisboa', '@https://www.instagram.com/mare.lisboa/']) {
    assert.equal(instagramHandle(v), 'mare.lisboa', v);
  }
  for (const v of ['salao.pt', '@salao.pt', 'studio.com', '@www.salao.pt', 'https://instagram.com/salao.pt', 'instagram.com/www.salao.pt']) {
    assert.equal(instagramHandle(v), v.replace(/^@|^.*\//, ''), `${v}: dots are part of the username`);
  }
  for (const v of ['@mare.lisboa', 'http://m.instagram.com/mare.lisboa', 'instagram.com/_u/mare.lisboa/']) {
    assert.equal(instagramLink(v), 'https://www.instagram.com/mare.lisboa', `${v}: always the same host`);
  }
});

test('Instagram: links with more path, a login, a port or another host are refused', () => {
  for (const v of ['instagram.com/mare/p/abc', 'https://www.instagram.com/mare/p/abc/', 'instagram.com/mare/reels', 'instagram.com/mare/tagged/', 'instagram.com/_u/mare/p/abc', 'instagram.com/_u', 'instagram.com/_u/p', 'instagram.com/_u/_u/mare',
    'https://ana@instagram.com/mare', 'https://ana:segredo@www.instagram.com/mare', 'ana@instagram.com/mare', 'https://instagram.com:8443/mare', 'https://instagr.am/mare', 'https://help.instagram.com/mare', '@www.instagram.com']) {
    assert.equal(instagramHandle(v), '', v);
    assert.equal(instagramLink(v), '', v);
  }
});

test('Instagram: an invalid value saved before is kept while unchanged, and refused when typed anew', () => {
  const old = 'https://example.pt/mare';
  assert.equal(instagramToSave(old, old), old);
  assert.equal(instagramToSave(old, ` ${old} `), ` ${old} `, 'the form trims what it sends');
  assert.equal(instagramLink(old), '', 'kept, but never linked');
  for (const saved of [undefined, '', '@mare', 'https://example.pt/outro']) assert.equal(instagramToSave(old, saved), null, String(saved));
  assert.equal(instagramToSave('', old), '', 'it can be cleared');
  assert.equal(instagramToSave('instagram.com/mare/', old), '@mare');
  assert.equal(instagramToSave('salao.pt', undefined), '@salao.pt');
});

test('Instagram: other websites, posts and invalid names are left out of links and metadata', () => {
  for (const v of ['', null, undefined, '@', 'https://example.pt/mare', 'https://example.pt', 'www.example.pt', 'instagram.com', 'https://instagram.com/',
    'https://instagram.com.example.pt/mare', 'https://instagram.com@example.pt/mare', 'https://notinstagram.com/mare', 'https://www.instagram.com/p/Cabc123/', 'https://www.instagram.com/reel/Cabc123/',
    'javascript:alert(1)', 'javascript://instagram.com/mare', 'mare lisboa', 'mare..lisboa', '.mare', 'mare.', 'a'.repeat(31)]) {
    assert.equal(instagramHandle(v), '', String(v));
    assert.equal(instagramLink(v), '', String(v));
  }
  assert.deepEqual(contactJsonLd({ instagram: 'https://example.pt/mare' }), {});
  assert.deepEqual(contactJsonLd({ instagram: 'https://instagram.com/mare/' }), { sameAs: ['https://www.instagram.com/mare'] });
  for (const [name, site] of sites) {
    assert.ok(linkTo(render(site, { instagram: 'https://www.instagram.com/mare/' }), 'https://www.instagram.com/mare'), name);
    assert.doesNotMatch(render(site, { instagram: 'https://example.pt/mare' }), /example\.pt|>Instagram</, name);
  }
});

test('the business form explains visibility, the map fallback and Instagram formats in both languages', () => {
  const form = (locale: 'pt' | 'en', errors: Record<string, string> = {}) => businessTab({ locale } as unknown as Ctx, tenantWith(saved), errors).value;
  const pt = form('pt'), en = form('en');
  assert.match(pt, /o site mostra só a localidade/); assert.match(en, /the site shows only the town/);
  assert.match(pt, /Se deixar vazio, o site usa a sua morada/); assert.match(en, /If you leave this empty, the site uses your address/);
  assert.match(pt, /@nome ou cole o link do perfil/); assert.match(en, /@name or paste your profile link/);
  for (const out of [pt, en]) {
    const hints = [...out.matchAll(/<small>([^<]*)<\/small>|<p class="muted">([^<]*)<\/p>|<label class="check"><input [^>]*>([^<]*)<\/label>/g)].map((m) => m[1] ?? m[2] ?? m[3]);
    assert.equal(hints.length, 6);
    for (const hint of hints) assert.doesNotMatch(hint, /[;:]/);
    const mobile = out.match(/name="mobile"[^>]*>([^<]*)/)?.[1] ?? '';
    assert.match(mobile, /site/);
    assert.doesNotMatch(mobile, /confirma/i, 'says only what the public page shows');
  }
  assert.match(form('pt', { instagram: 'invalid' }), /name="instagram"[\s\S]*?field-error/);
});
