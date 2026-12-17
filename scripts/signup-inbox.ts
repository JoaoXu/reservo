// Run the real wizard against the local DB and capture its simulated email in
// memory. No code-reading endpoint, fixed codes or changes to the application.
import { once } from 'node:events';
import { config } from '../src/config.ts';
import { log } from '../src/lib/log.ts';
import { createAppServer } from '../src/server.ts';

export async function withSignupInbox(run: (base: string, takeCode: () => string) => Promise<void>) {
  if (config.isProd || config.notify.emailProvider !== 'log' || config.platformDomain !== 'localhost' ||
    !['127.0.0.1','localhost','[::1]'].includes(new URL(config.databaseUrl).hostname)) throw Error('Use local Postgres and the development email provider.');
  const server = createAppServer();
  const original = log.info;
  let code = '';
  try {
    log.info = (msg, fields) => {
      if (msg !== 'email (not sent)') return original(msg,fields);
      code = /^\d{6}$/m.exec(String(fields?.text))?.[0] ?? '';
    };
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('No local port');
    await run('http://app.localhost:' + address.port, () => {
      if (!code) throw Error('Expected a local verification email');
      const value = code;
      code = '';
      return value;
    });
  } finally {
    log.info = original;
    server.close();
  }
}
