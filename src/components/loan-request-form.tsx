"use client";

import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { todayUtc, addUtcDays, validateLoanDates, MAX_START_OFFSET_DAYS, MAX_LOAN_SPAN_DAYS } from "../../convex/lib/loanDates";
import { humanError } from "@/lib/errors";
import { showMyRequests } from "@/lib/workshop-events";

type Props = {
  listing: { _id: Id<"listings">; name: string };
  onClose: () => void;
};

export function LoanRequestForm({ listing, onClose }: Props) {
  const requestLoan = useMutation(api.loans.request);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [errors, setErrors] = useState<{ start?: string; end?: string; form?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const today = todayUtc();
  const endMinimum = startDate && startDate >= today ? startDate : today;
  const startMaximum = addUtcDays(today, MAX_START_OFFSET_DAYS);
  const endMaximum = addUtcDays(startDate && startDate >= today ? startDate : today, MAX_LOAN_SPAN_DAYS);

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      // While a submission is in flight, closing the dialog would hide the
      // outcome and create a loan without the user seeing any confirmation.
      if (event.key === "Escape" && !submitting) onClose();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose, submitting]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!startDate) nextErrors.start = "Choose a start date.";
    if (!endDate) nextErrors.end = "Choose an end date.";
    if (startDate && endDate) {
      const dateError = validateLoanDates(startDate, endDate, new Date());
      if (dateError?.startsWith("Start date")) nextErrors.start = dateError;
      else if (dateError?.startsWith("End date")) nextErrors.end = dateError;
      else if (dateError?.startsWith("Loan period")) nextErrors.end = dateError;
      else if (dateError) {
        nextErrors.start = dateError;
        nextErrors.end = dateError;
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await requestLoan({ listingId: listing._id, startDate, endDate });
      setSucceeded(true);
    } catch (cause) {
      setErrors({ form: humanError(cause, "Could not send the loan request") });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="request-dialog" role="dialog" aria-modal="true" aria-labelledby="request-dialog-title">
        <button className="dialog-close" type="button" onClick={onClose} aria-label="Close request form">×</button>
        <p className="sample-label">Borrow from a neighbor</p>
        <h2 id="request-dialog-title">Request {listing.name}</h2>
        <p className="date-basis">Dates use UTC. Today is {today}. Same-day loans are allowed.</p>
        {succeeded ? (
          <div className="request-success" role="status">
            <h3>Request sent.</h3>
            <p>The owner can now respond in Incoming requests. Track the status in My requests.</p>
            <button className="primary-action" type="button" onClick={() => { showMyRequests(); onClose(); }}>View My requests</button>
          </div>
        ) : (
          <form className="loan-date-form" onSubmit={handleSubmit} noValidate>
            <label>
              Start date (UTC)
              <input
                type="date"
                value={startDate}
                min={today}
                max={startMaximum}
                required
                autoFocus
                aria-describedby="start-date-error"
                onChange={(event) => {
                  const nextStartDate = event.target.value;
                  const endRangeError = nextStartDate && endDate && endDate < nextStartDate
                    ? "End date must be on or after the start date."
                    : undefined;
                  setStartDate(nextStartDate);
                  setErrors((current) => ({
                    ...current,
                    start: undefined,
                    form: undefined,
                    end: endRangeError ?? (
                      current.end === "End date must be on or after the start date."
                        ? undefined
                        : current.end
                    ),
                  }));
                }}
              />
              {errors.start && <span className="field-error" id="start-date-error" role="alert">{errors.start}</span>}
            </label>
            <label>
              End date (UTC)
              <input
                type="date"
                value={endDate}
                min={endMinimum}
                max={endMaximum}
                required
                aria-describedby="end-date-error"
                onChange={(event) => {
                  setEndDate(event.target.value);
                  setErrors((current) => ({ ...current, end: undefined, form: undefined }));
                }}
              />
              {errors.end && <span className="field-error" id="end-date-error" role="alert">{errors.end}</span>}
            </label>
            <p className="field-hint">Start within one year, loans up to {MAX_LOAN_SPAN_DAYS} days. End must be on or after start; manual entry is checked too.</p>
            {errors.form && <p className="form-error" role="alert">{errors.form}</p>}
            <button className="primary-action" type="submit" disabled={submitting}>
              {submitting ? "Sending request…" : "Send loan request"}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
