import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatchAccessMail, drainAccessMail } from '../src/lib/access-mail.ts';
import { log } from '../src/lib/log.ts';

test('shutdown waits for both access mail paths even when one fails', async t => {
  const errors: string[] = [];
  t.mock.method(log, 'error', (message: string) => errors.push(message));
  let finish!: () => void;
  dispatchAccessMail('sign-in', new Promise<void>(resolve => { finish = resolve; }));
  dispatchAccessMail('recovery', Promise.reject(new Error('private data')));
  let done = false;
  const drain = drainAccessMail().then(() => { done = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, ['recovery email dispatch failed']);
  assert.equal(done, false);
  finish();
  await drain;
  assert.equal(done, true);
  await drainAccessMail();
});
