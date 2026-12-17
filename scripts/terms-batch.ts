// One-off operation. No automatic expansion to newly eligible addresses.
import { closeDb } from '../src/db.ts';
import { config } from '../src/config.ts';
import { isMain } from '../src/lib/main.ts';
import { sha256 } from '../src/lib/crypto.ts';
import { proposedTerms } from '../src/web/signup.ts';
import { jobTermsNotices, noticeDate, noticeReport, noticeReviewRows, noticeScope } from '../src/domain/terms-notice.ts';

export async function termsBatch(args:string[]) {
  const [mode,approval] = args;
  const date = noticeDate();
  if (!date || !['preview','pilot','remaining'].includes(mode) ||
      args.length !== (mode==='preview'?1:2)) throw Error('Invalid batch or no proposal date');
  const report = await noticeReport();
  const audience = report.filter(r=>r.eligible);
  const rows = await noticeReviewRows();
  const selected = rows.filter(t=>audience.some(r=>r.id===t.id));
  const pilots = selected.filter(t=>t.verified);
  if (report.some(r=>!r.eligible && !r.internalTest) || audience.length!==5 ||
      selected.length!==5 || pilots.length!==1 || new Set(selected.map(t=>t.email?.toLowerCase())).size!==2)
    throw Error('Audience changed');
  const scopes = selected.map(t=>noticeScope(t,date)).sort();
  const digest = sha256(JSON.stringify([new Date().toISOString().slice(0,10),date,proposedTerms(),scopes]));
  const pilot = audience.find(t=>t.id===pilots[0].id)!;
  const ready = pilot.posted && pilot.mail==='delivered';
  if (mode==='preview') return { date, digest, ready, eligible:audience.length };
  if (!config.noticeDispatch || approval!==digest) throw Error('Missing or stale batch approval');
  if (mode==='remaining' && !ready) throw Error('Pilot delivery outstanding');
  const first = noticeScope(pilots[0],date);
  const batch = mode==='pilot' ? [first] : scopes.filter(s=>s!==first);
  return { accepted:await jobTermsNotices(undefined,batch) };
}

if (isMain(import.meta.url)) {
  try { console.log(JSON.stringify(await termsBatch(process.argv.slice(2)))); }
  catch { console.error('Notice batch stopped. Check configuration, audience, approval and delivery before retrying.'); process.exitCode=1; }
  finally { await closeDb(); }
}
