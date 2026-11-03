// Creates a founder account for /ops, or resets its password and two-factor
// key, and prints a single-use setup link valid one hour. The email must be
// in FOUNDER_EMAILS. In production: ./run-task.sh node scripts/ops-founder.ts <email>
// (the link is in the task's log).
//   npm run ops:founder -- <email>
import { closeDb } from '../src/db.ts';
import { isMain } from '../src/lib/main.ts';
import { startFounderSetup } from '../src/domain/ops.ts';
import { platformBaseUrl } from '../src/domain/signup.ts';

if (isMain(import.meta.url)) {
  const email = process.argv[2];
  try {
    if (!email) throw new Error('Usage: npm run ops:founder -- <email>');
    const token = await startFounderSetup(email);
    console.log(`Setup link for ${email.toLowerCase()} (valid 1 hour, works once; signs this founder out everywhere):`);
    console.log(`  ${platformBaseUrl()}/ops/configurar/${token}`);
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
