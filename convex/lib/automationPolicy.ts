/**
 * Overdue-reminder policy filtering, shared between the Convex-side contract
 * tests and the n8n overdue workflow (which embeds the same rules in its
 * filter node). Keep the n8n copy in automation/workflows/ in sync.
 *
 * Source of truth is the loan's `lastReminderAt` (patched only together with
 * an idempotent receipt insert); receipts protect retries and races, this
 * filter keeps the common case cheap.
 */

export type OverdueReminderMode = "daily" | "once";

function sameUtcDay(aMs: number, bMs: number): boolean {
  return new Date(aMs).toISOString().slice(0, 10) === new Date(bMs).toISOString().slice(0, 10);
}

/**
 * `daily`: at most one reminder per loan per UTC date while overdue.
 * `once`: at most one reminder for the loan's entire overdue period.
 */
export function shouldSendReminder(
  mode: OverdueReminderMode,
  lastReminderAt: number | undefined,
  nowMs: number,
): boolean {
  if (lastReminderAt === undefined) return true;
  if (mode === "once") return false;
  return !sameUtcDay(lastReminderAt, nowMs);
}
