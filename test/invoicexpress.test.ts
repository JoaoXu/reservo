import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { checkInvoiceXpress } from '../scripts/check-invoicexpress.ts';

const RECEIPTS = '/api/v3/invoice_receipts/new';
const CREDITS = '/api/v3/credit_notes/new';
const series = { id:11, serie:'MARCAME', selected:true };
const tax = { id:24, name:'Isento', region:'PT', code:'ISE', value:0, default_tax:1 };
const receipt = { sequences:[series], taxes:[tax], exemption_reasons:[{code:'M01'},{code:'M10'}] };
const credit = { ...receipt, sequences:[{...series,id:12}] };

function fixture(receipts: unknown, credits: unknown, seen: string[] = []): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin,'https://api-v3.app.invoicexpress.com');
    assert.deepEqual([...url.searchParams],[['api_key','fixture']]);
    assert.equal(init?.method,'GET');
    assert.equal(init?.redirect,'error');
    assert.ok([RECEIPTS,CREDITS].includes(url.pathname));
    seen.push(url.pathname);
    return Response.json(url.pathname === RECEIPTS ? receipts : credits);
  };
}

test('InvoiceXpress check only reads receipt and credit note defaults', async () => {
  const seen: string[] = [];
  const other = {id:1,serie:'INVOICEXPRESSDEMO',selected:false};
  const iva = {id:2,name:'IVA23',region:'PT',code:'NOR',value:23,default_tax:0};
  assert.deepEqual(await checkInvoiceXpress(' fixture\n',
    fixture({...receipt,sequences:[other,series],taxes:[iva,tax]},credit,seen)),
    {sequence:11,creditSequence:12,zeroTax:24});
  assert.deepEqual(seen,[RECEIPTS,CREDITS]);
});

test('InvoiceXpress check rejects ambiguous or mismatched settings for either document', async () => {
  const rejects = async (change: object, expected: RegExp) => {
    await assert.rejects(checkInvoiceXpress('fixture',fixture({...receipt,...change},credit)),expected);
    await assert.rejects(checkInvoiceXpress('fixture',fixture(receipt,{...credit,...change})),expected);
  };
  for (const taxes of [[],[tax,tax],[{...tax,value:null}],[{...tax,region:'ES'}],[{...tax,code:'NOR'}],[{...tax,value:23}],[{...tax,id:'24'}]])
    await rejects({taxes},/Isento rate/);
  for (const sequences of [[],[series,{...series,id:13}],[{...series,serie:'INVOICEXPRESSDEMO'}],[{...series,id:'11'}],[{...series,id:0}]])
    await rejects({sequences},/MARCAME/);
  for (const exemption_reasons of [[],[{code:'M01'}]])
    await rejects({exemption_reasons},/M10/);
  for (const list of ['sequences','taxes','exemption_reasons'])
    for (const value of [undefined,{},[null]]) await rejects({[list]:value},/Unexpected InvoiceXpress format/);
});

test('InvoiceXpress check requires distinct series and one shared tax', async () => {
  await assert.rejects(checkInvoiceXpress('fixture',fixture(receipt,receipt)),/different series/);
  await assert.rejects(checkInvoiceXpress('fixture',fixture(receipt,{...credit,taxes:[{...tax,id:25}]})),/same Isento tax/);
});

test('InvoiceXpress check discards URLs and error bodies', async () => {
  await assert.rejects(checkInvoiceXpress('fixture',async url=>{throw Error(String(url))}),{message:'InvoiceXpress connection failed.'});
  await assert.rejects(checkInvoiceXpress('fixture',async ()=>new Response('fixture',{status:401})),{message:'InvoiceXpress returned HTTP 401'});
  await assert.rejects(checkInvoiceXpress('fixture',async ()=>new Response('fixture')),{message:'Unexpected InvoiceXpress format for receipt defaults.'});
});

test('InvoiceXpress check waits for a key that reaches stdin late', async () => {
  // Replaces fetch in the child process, so nothing leaves the machine.
  const stub = `const pages=${JSON.stringify({[RECEIPTS]:receipt,[CREDITS]:credit})};
    globalThis.fetch=async input=>{
      const url=new URL(input);
      if(url.searchParams.get('api_key')!=='fixture')throw Error('wrong key');
      return Response.json(pages[url.pathname]);
    };`;
  const child = spawn(process.execPath, ['--import','data:text/javascript,'+encodeURIComponent(stub),
    fileURLToPath(new URL('../scripts/check-invoicexpress.ts',import.meta.url))], {stdio:['pipe','pipe','inherit']});
  child.stdin.on('error',() => {}); // The child exits early when the check is broken.
  const output = text(child.stdout);
  const closed = once(child,'close');
  await sleep(1000);
  child.stdin.end('fixture\n');
  const [code] = await closed;
  assert.equal(await output,[
    'Read-only API check passed. Issuance settings unchanged.',
    'INVOICEXPRESS_SEQUENCE_ID=11',
    'INVOICEXPRESS_CREDIT_SEQUENCE_ID=12',
    'INVOICEXPRESS_ZERO_TAX_ID=24',
    '',
  ].join('\n'));
  assert.equal(code,0);
});
