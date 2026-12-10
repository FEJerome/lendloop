-- Automation RPCs, ported from convex/automation.ts.
-- All functions in this file are granted to service_role ONLY (see
-- *_function_grants.sql): n8n and the Next.js automation endpoints call them
-- with the service key after HMAC verification. They never run as end users.

-- Signed-read source for the n8n overdue workflow. Overdue = still borrowed
-- (approved or returnRequested) with end_date before today (UTC), computed at
-- read time. A missing settings row defaults to daily.
create or replace function public.overdue_digest()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mode text;
  v_today date := (now() at time zone 'utc')::date;
  v_overdue jsonb;
begin
  select coalesce((
    select s.overdue_reminder_mode from public.app_settings s where s.key = 'global'
  ), 'daily') into v_mode;

  select coalesce(jsonb_agg(row_payload order by row_end_date, row_loan_id), '[]'::jsonb)
  into v_overdue
  from (
    select
      jsonb_build_object(
        'loan_id', l.id,
        'listing_name', coalesce(li.name, 'Deleted listing'),
        'borrower_display_name', coalesce(bp.display_name, 'Neighbor'),
        'lender_display_name', coalesce(lp.display_name, 'Neighbor'),
        'end_date', l.end_date,
        'last_reminder_at', l.last_reminder_at
      ) as row_payload,
      l.end_date as row_end_date,
      l.id as row_loan_id
    from public.loans l
    left join public.listings li on li.id = l.listing_id
    left join public.profiles bp on bp.id = l.borrower_id
    left join public.profiles lp on lp.id = l.lender_id
    where l.status in ('approved', 'returnRequested')
      and l.end_date < v_today
  ) rows_;

  return jsonb_build_object(
    'mode', v_mode,
    'now', now(),
    'overdue', v_overdue
  );
end;
$$;

-- Idempotent write-back for one overdue reminder. The deterministic receipt
-- key `overdue:{loanId}:{utcDate}` plus the unique constraint is the dedupe
-- guard; a repeat delivery is a no-op success and never moves
-- last_reminder_at twice. Mirrors convex recordReminderReceipt.
create or replace function public.record_overdue_reminder_receipt(
  p_loan_id uuid, p_utc_date date, p_result text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_receipt_id uuid;
  v_now timestamptz := now();
begin
  if p_utc_date is null then
    raise exception 'utcDate must be a YYYY-MM-DD date';
  end if;
  if not exists (select 1 from public.loans l where l.id = p_loan_id) then
    raise exception 'Loan not found';
  end if;

  v_key := 'overdue:' || p_loan_id::text || ':' || p_utc_date::text;

  insert into public.automation_receipts (key, workflow_type, loan_id, processed_at, result)
  values (v_key, 'overdue_reminder', p_loan_id, v_now, p_result)
  on conflict (key) do nothing
  returning id into v_receipt_id;

  if v_receipt_id is null then
    select r.id into v_receipt_id from public.automation_receipts r where r.key = v_key;
    return jsonb_build_object('key', v_key, 'inserted', false, 'receipt_id', v_receipt_id);
  end if;

  update public.loans set last_reminder_at = v_now where id = p_loan_id;

  return jsonb_build_object('key', v_key, 'inserted', true, 'receipt_id', v_receipt_id);
end;
$$;

-- Read-only pre-check for n8n: does the receipt `notify:{eventId}` exist?
create or replace function public.notification_receipt_exists(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'exists', exists (
      select 1 from public.automation_receipts r
      where r.key = 'notify:' || p_event_id::text
    )
  );
$$;

-- Idempotent write-back for one request-notification delivery. The receipt
-- key `notify:{eventId}` makes webhook replays and n8n retries no-ops.
-- Mirrors convex recordNotificationReceipt.
create or replace function public.record_notification_receipt(
  p_event_id uuid, p_loan_id uuid, p_result text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_receipt_id uuid;
begin
  if not exists (select 1 from public.loans l where l.id = p_loan_id) then
    raise exception 'Loan not found';
  end if;

  v_key := 'notify:' || p_event_id::text;

  insert into public.automation_receipts (key, workflow_type, loan_id, processed_at, result)
  values (v_key, 'request_notification', p_loan_id, now(), p_result)
  on conflict (key) do nothing
  returning id into v_receipt_id;

  if v_receipt_id is null then
    select r.id into v_receipt_id from public.automation_receipts r where r.key = v_key;
    return jsonb_build_object('key', v_key, 'inserted', false, 'receipt_id', v_receipt_id);
  end if;

  return jsonb_build_object('key', v_key, 'inserted', true, 'receipt_id', v_receipt_id);
end;
$$;

-- Compensation polling source: canonical notification payloads for loan
-- events that still have no `notify:{eventId}` receipt and are older than
-- p_min_age (default 10 minutes, so the immediate dispatch path wins races).
-- Ordered oldest first, limited by p_limit. No outbox table: loan_events is
-- the source of truth and automation_receipts the dedupe guard.
create or replace function public.pending_notification_events(
  p_limit integer default 100,
  p_min_age interval default '10 minutes'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  select coalesce(jsonb_agg(public.build_loan_notification(row_event_id) order by row_created_at), '[]'::jsonb)
  into v_result
  from (
    select e.id as row_event_id, e.created_at as row_created_at
    from public.loan_events e
    where e.created_at <= now() - p_min_age
      and not exists (
        select 1 from public.automation_receipts r
        where r.key = 'notify:' || e.id::text
      )
    order by e.created_at asc
    limit greatest(p_limit, 0)
  ) pending;
  return v_result;
end;
$$;

-- Single-event read for the immediate dispatch path and targeted recovery.
create or replace function public.get_notification_event(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payload jsonb;
begin
  v_payload := public.build_loan_notification(p_event_id);
  if v_payload is null then
    raise exception 'Notification event not found';
  end if;
  return v_payload;
end;
$$;
