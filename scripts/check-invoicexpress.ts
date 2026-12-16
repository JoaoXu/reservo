// Read-only verification. Never print provider responses, URLs or fetch errors.
import { text } from 'node:stream/consumers';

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
  // The defaults for a new document hold the series ID its type needs. The IDs
  // listed by /sequences are different and wrong for creating documents.
  async function defaults(collection: 'invoice_receipts' | 'credit_notes', label: string) {
    const url = new URL('https://api-v3.app.invoicexpress.com/api/v3/' + collection + '/new');
    url.searchParams.set('api_key',key.trim());
    const res = await request(url, {method:'GET', redirect:'error', signal:AbortSignal.timeout(12000),
      headers:{accept:'application/json'}}).catch(() => null);
    if (!res) throw new CheckFailure('InvoiceXpress connection failed.');
    if (!res.ok) throw new CheckFailure('InvoiceXpress returned HTTP ' + res.status);
    const data = await res.json().catch(() => null);
    const list = (name: 'sequences' | 'taxes' | 'exemption_reasons'): Row[] => {
      const rows = data?.[name];
      if (!Array.isArray(rows) || rows.some((r: unknown) => !r || typeof r !== 'object'))
        throw new CheckFailure('Unexpected InvoiceXpress format for ' + label + ' defaults.');
      return rows;
    };
    const sequence = uniqueId(list('sequences').filter(s => s.serie === 'MARCAME'), 'MARCAME ' + label + ' series');
    const zeroTax = uniqueId(list('taxes').filter(t => t.name === 'Isento' && t.region === 'PT' && t.code === 'ISE'
      && /^0(?:\.0+)?$/.test(String(t.value))), 'Portuguese Isento rate for ' + label + 's');
    if (!list('exemption_reasons').some(r => r.code === 'M10'))
      throw new CheckFailure('Exemption M10 is not available for ' + label + 's.');
    return {sequence, zeroTax};
  }
  const receipt = await defaults('invoice_receipts','receipt');
  const credit = await defaults('credit_notes','credit note');
  if (receipt.sequence === credit.sequence)
    throw new CheckFailure('Receipts and credit notes must have different series IDs.');
  if (receipt.zeroTax !== credit.zeroTax)
    throw new CheckFailure('Receipts and credit notes must use the same Isento tax.');
  return {sequence:receipt.sequence, creditSequence:credit.sequence, zeroTax:receipt.zeroTax};
}

if (import.meta.main) {
  try {
    // Read stdin as a stream: a synchronous read fails with EAGAIN when the
    // other end of the pipe (the AWS CLI) has not written anything yet.
    const key = process.stdin.isTTY ? process.env.INVOICEXPRESS_API_KEY ?? '' : await text(process.stdin);
    const {sequence, creditSequence, zeroTax} = await checkInvoiceXpress(key);
    console.log('Read-only API check passed. Issuance settings unchanged.');
    console.log('INVOICEXPRESS_SEQUENCE_ID=' + sequence);
    console.log('INVOICEXPRESS_CREDIT_SEQUENCE_ID=' + creditSequence);
    console.log('INVOICEXPRESS_ZERO_TAX_ID=' + zeroTax);
  } catch (e) {
    console.error(e instanceof CheckFailure ? e.message : 'InvoiceXpress check failed.');
    process.exitCode = 1;
  }
}
