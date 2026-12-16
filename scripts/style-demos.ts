// Moves the three seeded demos (Maré, Navalha, Esmalte) to the current design
// families without reseeding. Shows what would change; --apply does it.
//   node --env-file-if-exists=.env scripts/style-demos.ts [--apply]
//   production: ./run-task.sh node scripts/style-demos.ts [--apply]
// The looks are in scripts/demo-styles.ts.
import { closeDb } from '../src/db.ts';
import { config } from '../src/config.ts';
import { DemoStyleError, styleDemos } from './demo-styles.ts';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
try {
  const unknown = args.filter((a) => a !== '--apply' && a !== '--refresh-pages');
  if (unknown.length) throw new DemoStyleError([`unknown option: ${unknown.join(' ')}`]);
  const reports = await styleDemos({ apply, refresh: args.includes('--refresh-pages') });
  console.log(`${apply ? 'Applied' : 'Dry run'} on ${config.platformDomain}`);
  for (const r of reports) {
    console.log(`${r.name}: ${r.changes.length ? '' : 'already up to date'}`);
    for (const c of r.changes) console.log(`  ${c}`);
    for (const w of r.warnings) console.log(`  warning: ${w}`);
  }
  if (!apply && reports.some((r) => r.changes.length)) console.log('Nothing was saved. Add --apply to make these changes.');
} catch (err) {
  if (!(err instanceof DemoStyleError)) throw err;
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
