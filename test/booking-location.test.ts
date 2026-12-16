// What a customer is told about where the appointment happens.
// Offline: no network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeVisitText } from '../src/domain/booking-location.ts';
import type { TenantContent } from '../src/domain/tenants.ts';

const saved: TenantContent = { address: 'Rua Secreta 9', postal_code: '3000-351', city: 'Coimbra' };

test('home visits with a town: named in both languages, with the Portuguese article', () => {
  const c = { ...saved, mobile: true };
  assert.equal(homeVisitText(c, 'pt'), 'Atendemos ao domicílio em Coimbra.');
  assert.equal(homeVisitText(c, 'en'), 'We come to your home in Coimbra.');
  assert.equal(homeVisitText({ ...c, city: ' Porto ' }, 'pt'), 'Atendemos ao domicílio no Porto.');
  assert.equal(homeVisitText({ ...c, city: ' Porto ' }, 'en'), 'We come to your home in Porto.');
});

test('home visits without a town: a clean sentence, no gap before the full stop', () => {
  for (const city of [undefined, '', '  ']) {
    const c = { ...saved, city, mobile: true };
    assert.equal(homeVisitText(c, 'pt'), 'Atendemos ao domicílio.', JSON.stringify(city));
    assert.equal(homeVisitText(c, 'en'), 'We come to your home.', JSON.stringify(city));
  }
});

test('visits at the studio: null, private addresses included (those customers get the address)', () => {
  for (const flags of [{}, { mobile: false }, { address_private: true }, { mobile: false, address_private: true }]) {
    for (const l of ['pt', 'en'] as const) assert.equal(homeVisitText({ ...saved, ...flags }, l), null, JSON.stringify(flags));
  }
});

test('home visits win over a private address', () => {
  const c = { ...saved, mobile: true, address_private: true };
  assert.equal(homeVisitText(c, 'pt'), 'Atendemos ao domicílio em Coimbra.');
  assert.equal(homeVisitText(c, 'en'), 'We come to your home in Coimbra.');
});
