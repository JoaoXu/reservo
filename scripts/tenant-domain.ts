// A business's own domains. The certificate and DNS come from
// deploy/aws/domains.tf; this attaches the domain to the business, checks it
// and makes it primary. In production run it with `make domain ARGS="..."`.
//   npm run tenant:domain -- list <slug>
//   npm run tenant:domain -- add <slug> <domain> [--no-www]
//   npm run tenant:domain -- check <slug>
//   npm run tenant:domain -- primary <domain>
//   npm run tenant:domain -- remove <domain>
//   npm run tenant:domain -- move-platform <old platform domain>
import { parseArgs } from 'node:util';
import { sql, closeDb } from '../src/db.ts';
import { isMain } from '../src/lib/main.ts';
import { DomainError, addDomain, checkDomains, listDomains, movePlatformAddresses, removeDomain, setPrimary } from '../src/domain/domains.ts';

const USAGE = `Usage: npm run tenant:domain -- <command>
  list <slug>                    domains of a business and their status
  add <slug> <domain> [--no-www] attach a domain (and www.) as pending
  check <slug>                   check pending/active domains over HTTPS; passing ones become active
  primary <domain>               use this active domain for links and redirects
  remove <domain>                detach (the platform address becomes primary again if needed)
  move-platform <old-domain>     after PLATFORM_DOMAIN changed: move every <slug>.<old-domain> to the current domain`;

async function tenantId(slug: string | undefined): Promise<string> {
  if (!slug) throw new DomainError(USAGE);
  const [t] = await sql<{ id: string }[]>`select id from tenants where slug = ${slug}`;
  if (!t) throw new DomainError(`No business with slug "${slug}"`);
  return t.id;
}

async function printList(id: string): Promise<void> {
  for (const d of await listDomains(id)) {
    const checked = d.checked_at ? `checked ${d.checked_at.toISOString().slice(0, 16).replace('T', ' ')} UTC` : '';
    console.log(`  ${d.is_primary ? '*' : ' '} ${d.domain.padEnd(36)} ${d.status.padEnd(8)} ${checked}`);
  }
  console.log('  (* = primary)');
}

if (isMain(import.meta.url)) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'no-www': { type: 'boolean' } } });
  const [cmd, a, b] = positionals;
  try {
    switch (cmd) {
      case 'list':
        await printList(await tenantId(a));
        break;
      case 'add': {
        const id = await tenantId(a);
        if (!b) throw new DomainError(USAGE);
        const added = await addDomain(id, b, { www: !values['no-www'] });
        console.log(added.length ? added.map((d) => `  + ${d} (pending)`).join('\n') : '  already attached');
        console.log('Next: add the domain to deploy/aws/domains.tf and apply, then run check.');
        break;
      }
      case 'check': {
        const id = await tenantId(a);
        const results = await checkDomains(id);
        if (!results.length) console.log('  no own domains attached');
        for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.domain}: ${r.detail}`);
        await printList(id);
        if (results.some((r) => !r.ok)) process.exitCode = 1;
        break;
      }
      case 'primary':
        if (!a) throw new DomainError(USAGE);
        await setPrimary(a);
        console.log(`  ${a} is now primary: links use it and the other hosts redirect to it.`);
        break;
      case 'remove':
        if (!a) throw new DomainError(USAGE);
        await removeDomain(a);
        console.log(`  removed ${a}. Remove it from deploy/aws/domains.tf too.`);
        break;
      case 'move-platform':
        if (!a) throw new DomainError(USAGE);
        console.log(`  ${await movePlatformAddresses(a)} platform addresses moved from ${a}.`);
        break;
      default:
        throw new DomainError(USAGE);
    }
  } catch (err) {
    console.error(err instanceof DomainError ? err.message : `Error: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
