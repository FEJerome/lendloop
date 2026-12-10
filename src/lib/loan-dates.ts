// Pure loan-date and conflict logic for the Supabase/Next.js implementation.
// Verbatim port of the Convex slice's convex/lib/loanDates.ts: the same rules
// (UTC date-only values, one-year start ceiling, 90-day span ceiling, handoff
// windows, same-single-day conflicts) apply in the browser form, and the
// PostgreSQL RPCs re-validate the same rules server-side. Frontend validation
// is guidance, never the enforcement boundary.

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function todayUtc(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function addUtcDays(dateOnly: string, days: number): string {
  const parsed = new Date(`${dateOnly}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export const MAX_START_OFFSET_DAYS = 365;
export const MAX_LOAN_SPAN_DAYS = 90;

export function isRealDateOnly(value: string): boolean {
  if (!DATE_ONLY_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateLoanDates(startDate: string, endDate: string, now = new Date()): string | null {
  if (!isRealDateOnly(startDate) || !isRealDateOnly(endDate)) {
    return "Enter real calendar dates in YYYY-MM-DD format.";
  }
  const today = todayUtc(now);
  if (startDate < today) {
    return `Start date cannot be before today (${today} UTC).`;
  }
  if (endDate < startDate) {
    return "End date must be on or after the start date.";
  }
  // User-ruled ceilings (2026-12-03): starts at most one year out, loans at most 90 days.
  if (startDate > addUtcDays(today, MAX_START_OFFSET_DAYS)) {
    return "Start date cannot be more than one year from today.";
  }
  const spanDays = (Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) / 86_400_000;
  if (spanDays > MAX_LOAN_SPAN_DAYS) {
    return `Loan period cannot exceed ${MAX_LOAN_SPAN_DAYS} days.`;
  }
  return null;
}

export type LoanDateRange = { startDate: string; endDate: string };

/**
 * Two loan windows conflict when their date ranges truly overlap.
 * A handoff (one loan's endDate equals the other's startDate) is allowed,
 * except when both loans are for the exact same single day.
 */
export function loanRangesConflict(a: LoanDateRange, b: LoanDateRange): boolean {
  const overlap = a.startDate <= b.endDate && b.startDate <= a.endDate;
  if (!overlap) return false;
  const sameSingleDay = a.startDate === a.endDate
    && b.startDate === b.endDate
    && a.startDate === b.startDate;
  if (sameSingleDay) return true;
  const handoff = a.endDate === b.startDate || b.endDate === a.startDate;
  return !handoff;
}

export type ConflictLoan = LoanDateRange & {
  id: string;
  listingId: string;
  status: string;
};

/** Other pending requests for the SAME listing that conflict with the target window. */
export function findConflictingRequests<T extends ConflictLoan>(loans: T[], target: T): T[] {
  return loans.filter((other) => other.id !== target.id
    && other.listingId === target.listingId
    && other.status === "requested"
    && loanRangesConflict(target, other));
}
