// Makes the smaller WebP copies and placeholder colour for photos uploaded
// before the server processed images (migration 007). Safe to run again: it
// only picks photos without a colour. In production, from deploy/aws:
//   ./run-task.sh node scripts/media-variants.ts
import { closeDb } from '../src/db.ts';
import { isMain } from '../src/lib/main.ts';
import { backfillVariants } from '../src/domain/media.ts';

if (isMain(import.meta.url)) {
  try {
    const { done, failed } = await backfillVariants();
    console.log(`Photos processed: ${done}, failed: ${failed}`);
    if (failed) process.exitCode = 1;
  } catch (err) {
    console.error('Backfill failed:', err);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
