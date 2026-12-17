import { config } from '../config.ts';
import { sql, type Tx } from '../db.ts';

// Only the creation of new appointments is restricted. Existing commitments,
// including outstanding payment links and rescheduling, keep their own rules.
// Unmanaged active sites and demos have no subscription requirement. Arrears
// require individual notice review. A browser redirect never grants access.
export async function bookingsPaused(id: string, tx?: Tx): Promise<boolean> {
  if (!config.billingEnabled) return false;
  const db = tx ?? sql;
  // Serialize the final decision with checkout, trial extensions and Stripe
  // refresh. Read the subscription in a new statement after acquiring the lock.
  if (tx) await tx`select id from tenants where id=${id} for share`;
  const [row] = await db`
    select t.status,t.trial_ends_at > clock_timestamp() as in_trial,b.state,b.overdue_since
    from tenants t left join platform_subscriptions b on b.tenant_id=t.id
    where t.id=${id}`;
  if (!row || row.status==='suspended') return true;
  if (row.status==='demo' || row.overdue_since) return false;
  // A first payment in progress cannot revive an expired trial. Renewals
  // on an already paid site keep working while the invoice is finalised.
  if (row.state==='processing' && row.status==='trial') return !row.in_trial;
  if (row.state && !['pending','canceled'].includes(row.state)) return false;
  if (row.status==='active') return !!row.state;
  return row.in_trial === false || (row.in_trial === null && !!row.state);
}
