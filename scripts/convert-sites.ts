// One-time step of the redesign release: stores every business's site in
// schema 2 (see convertToSchema2 in src/domain/sites.ts). Safe to run again:
// converted sites are skipped. Sites look the same before and after.
//   node scripts/convert-sites.ts            (production: ./run-task.sh node scripts/convert-sites.ts)
import { sql } from '../src/db.ts';
import { convertToSchema2 } from '../src/domain/sites.ts';

const tenants = await sql<{ id: string; slug: string }[]>`select id, slug from tenants order by created_at`;
let published = 0, drafts = 0;
for (const t of tenants) {
  const r = await convertToSchema2(t.id, 'conversion');
  if (r.published) published++;
  if (r.draft) drafts++;
  if (r.published || r.draft) console.log(`${t.slug}: ${r.published ? 'published as schema 2' : ''}${r.published && r.draft ? ', ' : ''}${r.draft ? 'draft converted' : ''}`);
}
console.log(`Converted ${published} published sites and ${drafts} drafts (of ${tenants.length} businesses).`);
await sql.end();
