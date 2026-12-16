// Read-only verification. Never print provider responses, URLs or fetch errors.
import { readFileSync } from 'node:fs';

class CheckFailure extends Error {}

type Row = Record<string, unknown>;
function uniqueId(rows: Row[], label: string) {
  const id = rows[0]?.id;
  if (rows.length !== 1 || typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1)
    throw new CheckFailure('Expected one ' + label + ' with a numeric ID. Check the account and API response format.');
  return id;
}

export async function checkInvoiceXpress(key: string, request = fetch) {
  if (!key.trim()) throw new CheckFailure('Missing InvoiceXpress API key.');
  async function list(resource: 'sequences' | 'taxes'): Promise<Row[]> {
    const url = new URL('https://api-v3.app.invoicexpress.com/api/v3/' + resource);
    if (resource === 'sequences') url.searchParams.set('archived', 'false');
    url.searchParams.set('api_key', key.trim());
    const res = await request(url, {method:'GET', redirect:'error', signal:AbortSignal.timeout(12000),
      headers:{accept:'application/json'}}).catch(() => null);
    if (!res) throw new CheckFailure('InvoiceXpress connection failed.');
    if (!res.ok) throw new CheckFailure('InvoiceXpress returned HTTP ' + res.status);
    const data = await res.json().catch(() => null);
    if (!Array.isArray(data?.[resource]) || data[resource].some((r: unknown) => !r || typeof r !== 'object'))
      throw new CheckFailure('Unexpected InvoiceXpress list format.');
    if (resource === 'sequences' && Number(data.totals?.pages) > 1)
      throw new CheckFailure('Multiple pages of series require manual verification.');
    return data[resource];
  }
  const series = await list('sequences');
  const sequence = uniqueId(series.filter(s => (s.serie_name ?? s.name) === 'MARCAME'
    && !s.archived && (!s.register_status || s.register_status === 'registered')), 'active MARCAME series');
  const taxes = await list('taxes');
  const zeroTax = uniqueId(taxes.filter(t => t.name === 'Isento' && t.region === 'PT' && t.code === 'ISE'
    && /^0(?:\.0+)?$/.test(String(t.value))), 'Portuguese Isento rate');
  return {sequence, zeroTax};
}

if (import.meta.main) {
  try {
    const key = process.stdin.isTTY ? process.env.INVOICEXPRESS_API_KEY ?? '' : readFileSync(0,'utf8');
    const {sequence, zeroTax} = await checkInvoiceXpress(key);
    console.log('Read-only API check passed. Issuance settings unchanged.');
    console.log('INVOICEXPRESS_SEQUENCE_ID=' + sequence);
    console.log('INVOICEXPRESS_ZERO_TAX_ID=' + zeroTax);
  } catch (e) {
    console.error(e instanceof CheckFailure ? e.message : 'InvoiceXpress check failed.');
    process.exitCode = 1;
  }
}
