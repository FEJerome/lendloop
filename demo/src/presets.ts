import type { DateRange } from "./machine";

export interface WindowPreset {
  id: "next3" | "nextWeek" | "weekend";
  range: DateRange;
}

function toUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addUtcDays(base: Date, days: number): Date {
  const next = new Date(base);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/**
 * Preset loan windows computed from the real current UTC day, mirroring the
 * production date contract's UTC basis while replacing the calendar picker.
 */
export function buildWindowPresets(now: Date = new Date()): WindowPreset[] {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  // Upcoming Saturday to Sunday. If today is Saturday, the window starts today.
  const day = today.getUTCDay(); // 0 = Sunday, 6 = Saturday
  const daysToSaturday = (6 - day + 7) % 7;
  const saturday = addUtcDays(today, daysToSaturday);

  return [
    {
      id: "next3",
      range: { startDate: toUtcDateString(today), endDate: toUtcDateString(addUtcDays(today, 2)) },
    },
    {
      id: "nextWeek",
      range: { startDate: toUtcDateString(addUtcDays(today, 7)), endDate: toUtcDateString(addUtcDays(today, 13)) },
    },
    {
      id: "weekend",
      range: { startDate: toUtcDateString(saturday), endDate: toUtcDateString(addUtcDays(saturday, 1)) },
    },
  ];
}
