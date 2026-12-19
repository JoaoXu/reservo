// DOMAIN-01. Read-only reseller sandbox probe. No production host or purchase endpoint.
import { isMain } from '../src/lib/main.ts';

import { inspectDomains } from '../src/domain/openprovider.ts';

export async function sandboxLogin(input: string, send = fetch): Promise<string> {
  const [username, password, end, extra] = input.split('\n');
  if (!username?.trim() || !password || end !== '' || extra !== undefined) throw Error('Invalid input');
  try {
    const response = await send('https://api.sandbox.openprovider.nl/v1/auth/login', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({username: username.trim(), password}),
    });
    if (response.ok) {
      const result = await response.json();
      const token = result?.data?.token;
      if (result?.code === 0 && typeof token === 'string' && /^[!-~]+$/.test(token)) return token;
    }
  } catch { /* Do not forward authentication errors or raw responses. */ }
  throw Error('Sandbox login failed');
}

if(isMain(import.meta.url)){
  const login = process.argv.length === 4 && process.argv[3] === '--login';
  let authenticated = false;
  try {
    if(process.stdin.isTTY || (!login && process.argv.length!==3)) throw Error('Use stdin');
    let input = '';
    process.stdin.setEncoding('utf8');
    for await (const part of process.stdin) input += part;
    const token = login ? await sandboxLogin(input) : input.trim();
    authenticated = true;
    console.log(JSON.stringify(await inspectDomains(process.argv[2],token)));
  } catch {
    console.error(login && !authenticated
      ? 'Sandbox login failed. Check your sandbox credentials, API access and connection.'
      : 'Sandbox lookup failed. Availability is unknown.');
    process.exitCode=1;
  }
}
