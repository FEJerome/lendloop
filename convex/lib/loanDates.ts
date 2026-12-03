const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function todayUtc(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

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
  _id: string;
  listingId: string;
  status: string;
};

/** Other pending requests for the SAME listing that conflict with the target window. */
export function findConflictingRequests<T extends ConflictLoan>(loans: T[], target: T): T[] {
  return loans.filter((other) => other._id !== target._id
    && other.listingId === target.listingId
    && other.status === "requested"
    && loanRangesConflict(target, other));
}
