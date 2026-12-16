import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkInvoiceXpress } from '../scripts/check-invoicexpress.ts';

const series = { id: 11, serie_name:'MARCAME', register_status:'registered' };
const tax = { id: 24, name:'Isento', value:'0.00', region:'PT', code:'ISE' };
function fixture(sequences: object[], taxes: object[]): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin,'https://api-v3.app.invoicexpress.com');
    assert.equal(url.searchParams.get('api_key'),'fixture');
    assert.equal(init?.method,'GET');
    assert.equal(init?.redirect,'error');
    if (url.pathname === '/api/v3/sequences') {
      assert.equal(url.searchParams.get('archived'),'false');
      return Response.json({sequences});
    }
    assert.equal(url.pathname,'/api/v3/taxes');
    return Response.json({taxes});
  };
}
test('InvoiceXpress check only reads series and taxes', async () => {
  assert.deepEqual(await checkInvoiceXpress('fixture', fixture([{id:1,serie_name:'INVOICEXPRESSDEMO'},series],[tax])),
    {sequence:11,zeroTax:24});
});
test('InvoiceXpress check rejects ambiguous or mismatched settings', async () => {
  for (const taxes of [[tax,tax],[{...tax,value:null}],[{...tax,region:'ES'}],[{...tax,code:'NOR'}],[{...tax,value:23}]])
    await assert.rejects(checkInvoiceXpress('fixture',fixture([series],taxes)),/Isento/);
  for (const s of [{...series,archived:true},{...series,register_status:'partially_registered'},{...series,serie_name:'INVOICEXPRESSDEMO'}])
    await assert.rejects(checkInvoiceXpress('fixture',fixture([s],[tax])),/MARCAME/);
});
test('InvoiceXpress check discards URLs and error bodies', async () => {
  await assert.rejects(checkInvoiceXpress('fixture',async url=>{throw Error(String(url))}),{message:'InvoiceXpress connection failed.'});
  await assert.rejects(checkInvoiceXpress('fixture',async ()=>new Response('fixture',{status:401})),{message:'InvoiceXpress returned HTTP 401'});
});
