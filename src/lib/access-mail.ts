import { log } from './log.ts';

// Return the same HTTP response without waiting on mailbox-specific work.
// During graceful shutdown the server's existing deadline bounds this wait.
const pending = new Set<Promise<void>>();

export function dispatchAccessMail(kind: 'sign-in' | 'recovery', delivery: Promise<unknown>) {
  const task = delivery.then(
    () => {},
    () => log.error(kind + ' email dispatch failed'),
  ).finally(() => pending.delete(task));
  pending.add(task);
}

export async function drainAccessMail() {
  await Promise.all(pending);
}
