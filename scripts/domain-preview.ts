// Local demo server only. Run against an already seeded local demo database.
import { config } from '../src/config.ts';
import { createAppServer } from '../src/server.ts';
import { inspectDomains } from '../src/domain/openprovider.ts';
import { setSandboxLookup } from '../src/web/admin/domain-search.ts';
import { sandboxLogin } from './check-openprovider.ts';

if(config.isProd || process.stdin.isTTY || !['localhost','127.0.0.1'].includes(new URL(config.databaseUrl).hostname)) throw Error('Use the local sandbox launcher');
async function login() {
  let input='';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input+=chunk;
  return sandboxLogin(input);
}
const token=await login();
setSandboxLookup(label=>inspectDomains(label,token));
createAppServer().listen(config.port,'127.0.0.1',()=>{
  console.log(`Open http://localhost:${config.port}/admin/settings?s=domains after signing in to the local demo. Ctrl+C to stop.`);
});
