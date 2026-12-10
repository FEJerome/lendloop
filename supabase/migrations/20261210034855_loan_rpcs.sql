-- Transactional loan RPCs, ported from convex/loans.ts.
--
-- Every function:
-- - is security definer owned by postgres (base tables have no direct write
--   grants), with a fixed empty search_path and fully qualified objects;
-- - derives the caller exclusively from auth.uid(), never from arguments;
-- - validates caller, role, ownership, current state, and resource state;
-- - commits the loan transition and its loan_events audit row atomically.
--
-- Every state-changing function returns the canonical notification payload for
-- the event it created (type/loan_id/listing_name/recipient_profile_id/
-- recipient_display_name/message) so the Next.js server can dispatch outbound
-- notifications without re-reading recipient data through restricted RLS.
-- Recipient rule (interface freeze): requested/returnRequested -> lender,
-- approved/rejected/cancelled/returned -> borrower.

-- True date-window overlap; a handoff (one loan's end_date equals the other's
-- start_date) is allowed, except when both loans are the exact same single day.
-- Mirrors convex/lib/loanDates.ts loanRangesConflict.
create or replace function public.loan_ranges_conflict(
  a_start date, a_end date, b_start date, b_end date
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when not (a_start <= b_end and b_start <= a_end) then false
    when a_start = a_end and b_start = b_end and a_start = b_start then true
    when a_end = b_start or b_end = a_start then false
    else true
  end;
$$;

-- Mirrors convex/notifications.ts loanNotificationMessage, verbatim wording.
create or replace function public.loan_notification_message(
  p_type text, p_listing_name text, p_actor_display_name text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'requested' then p_actor_display_name || ' requested to borrow "' || p_listing_name || '".'
    when 'approved' then 'Your request to borrow "' || p_listing_name || '" was approved.'
    when 'rejected' then 'Your request to borrow "' || p_listing_name || '" was rejected.'
    when 'cancelled' then 'The loan for "' || p_listing_name || '" was cancelled by ' || p_actor_display_name || '.'
    when 'returnRequested' then p_actor_display_name || ' requested to return "' || p_listing_name || '".'
    when 'returned' then 'The loan of "' || p_listing_name || '" was marked as returned.'
  end;
$$;

-- Canonical notification payload for one loan event. Single source of truth
-- for the mutation RPC return values, get_notification_event(), and
-- pending_notification_events(). Returns null when the event does not exist.
create or replace function public.build_loan_notification(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.loan_events%rowtype;
  v_loan public.loans%rowtype;
  v_listing_name text;
  v_actor_name text;
  v_recipient_id uuid;
  v_recipient_name text;
begin
  select e.* into v_event from public.loan_events e where e.id = p_event_id;
  if not found then
    return null;
  end if;
  select l.* into v_loan from public.loans l where l.id = v_event.loan_id;
  if not found then
    return null;
  end if;

  select coalesce((select li.name from public.listings li where li.id = v_loan.listing_id), 'Deleted listing')
    into v_listing_name;
  select coalesce((select p.display_name from public.profiles p where p.id = v_event.actor_id), 'Neighbor')
    into v_actor_name;

  v_recipient_id := case v_event.to_status
    when 'requested' then v_loan.lender_id
    when 'returnRequested' then v_loan.lender_id
    else v_loan.borrower_id
  end;
  select coalesce((select p.display_name from public.profiles p where p.id = v_recipient_id), 'Neighbor')
    into v_recipient_name;

  return jsonb_build_object(
    'event_id', v_event.id,
    'loan_id', v_loan.id,
    'type', v_event.to_status,
    'listing_name', v_listing_name,
    'recipient_profile_id', v_recipient_id,
    'recipient_display_name', v_recipient_name,
    'message', public.loan_notification_message(v_event.to_status, v_listing_name, v_actor_name)
  );
end;
$$;

-- Restore listing availability after a loan leaves an occupying state, unless
-- the listing is soft-deleted or another approved loan occupies it. Locks the
-- listing row so it serializes with concurrent approvals. Mirrors
-- convex/loans.ts restoreAvailabilityIfFree (approved-status occupancy check).
create or replace function public.restore_availability_if_free(p_listing_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings%rowtype;
begin
  select li.* into v_listing from public.listings li where li.id = p_listing_id for update;
  if not found or v_listing.deleted_at is not null then
    return false;
  end if;
  if exists (
    select 1 from public.loans l
    where l.listing_id = p_listing_id and l.status = 'approved'
  ) then
    return false;
  end if;
  if v_listing.status <> 'available' then
    update public.listings set status = 'available' where id = p_listing_id;
  end if;
  return true;
end;
$$;

create or replace function public.request_loan(
  p_listing_id uuid, p_start_date date, p_end_date date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_listing public.listings%rowtype;
  v_loan_id uuid;
  v_event_id uuid;
  v_today date := (now() at time zone 'utc')::date;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;

  -- Date validation mirrors convex/lib/loanDates.ts validateLoanDates.
  -- The `date` parameter type already rejects malformed or impossible dates.
  if p_start_date is null or p_end_date is null then
    raise exception 'Enter real calendar dates in YYYY-MM-DD format.';
  end if;
  if p_start_date < v_today then
    raise exception 'Start date cannot be before today (% UTC).', v_today;
  end if;
  if p_end_date < p_start_date then
    raise exception 'End date must be on or after the start date.';
  end if;
  -- Ceilings ruled by the owner on 2026-12-03: start at most one year out,
  -- span at most 90 days.
  if p_start_date > v_today + 365 then
    raise exception 'Start date cannot be more than one year from today.';
  end if;
  if p_end_date - p_start_date > 90 then
    raise exception 'Loan period cannot exceed 90 days.';
  end if;

  select li.* into v_listing from public.listings li where li.id = p_listing_id;
  if not found or v_listing.deleted_at is not null then
    raise exception 'Listing is not available for a new loan request';
  end if;
  if v_listing.owner_id = v_uid then
    raise exception 'You cannot request your own listing';
  end if;

  if exists (
    select 1 from public.loans l
    where l.listing_id = p_listing_id
      and l.borrower_id = v_uid
      and l.status in ('requested', 'approved', 'returnRequested')
  ) then
    raise exception 'You already have an active request or loan for this listing. Cancel or return it before requesting again.';
  end if;

  if v_listing.status <> 'available' then
    raise exception 'Listing is not available for a new loan request';
  end if;

  insert into public.loans (listing_id, borrower_id, lender_id, start_date, end_date, status, created_at)
  values (p_listing_id, v_uid, v_listing.owner_id, p_start_date, p_end_date, 'requested', now())
  returning id into v_loan_id;

  insert into public.loan_events (loan_id, actor_id, from_status, to_status, created_at)
  values (v_loan_id, v_uid, null, 'requested', now())
  returning id into v_event_id;

  return jsonb_build_object(
    'loan_id', v_loan_id,
    'event_id', v_event_id,
    'notification', public.build_loan_notification(v_event_id)
  );
end;
$$;

create or replace function public.approve_loan(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_listing public.listings%rowtype;
  v_event_id uuid;
  v_conflict record;
  v_conflict_event_id uuid;
  v_rejections jsonb := '[]'::jsonb;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;

  -- Row locks: the loan, then the listing. Locking the listing serializes
  -- concurrent approvals of different pending loans on the same listing; the
  -- second transaction re-reads the listing row after the wait and fails the
  -- availability re-check, so double allocation cannot happen.
  select l.* into v_loan from public.loans l where l.id = p_loan_id for update;
  if not found then
    raise exception 'Loan not found';
  end if;
  if v_loan.lender_id <> v_uid then
    raise exception 'Only the listing owner can approve this loan' using errcode = '42501';
  end if;
  if v_loan.status <> 'requested' then
    raise exception 'Only a requested loan can be approved';
  end if;

  select li.* into v_listing from public.listings li where li.id = v_loan.listing_id for update;
  if not found or v_listing.deleted_at is not null or v_listing.status <> 'available' then
    raise exception 'Listing is no longer available for approval';
  end if;

  update public.loans set status = 'approved', decided_at = v_now where id = v_loan.id;
  update public.listings set status = 'unavailable' where id = v_listing.id;

  insert into public.loan_events (loan_id, actor_id, from_status, to_status, created_at)
  values (v_loan.id, v_uid, 'requested', 'approved', v_now)
  returning id into v_event_id;

  -- Auto-reject other pending requests with truly conflicting windows.
  -- Handoff windows stay queued.
  for v_conflict in
    select l.* from public.loans l
    where l.listing_id = v_loan.listing_id
      and l.status = 'requested'
      and l.id <> v_loan.id
      and public.loan_ranges_conflict(v_loan.start_date, v_loan.end_date, l.start_date, l.end_date)
  loop
    update public.loans set status = 'rejected', decided_at = v_now where id = v_conflict.id;
    insert into public.loan_events (loan_id, actor_id, from_status, to_status, created_at)
    values (v_conflict.id, v_uid, 'requested', 'rejected', v_now)
    returning id into v_conflict_event_id;
    v_rejections := v_rejections || jsonb_build_object(
      'loan_id', v_conflict.id,
      'event_id', v_conflict_event_id,
      'notification', public.build_loan_notification(v_conflict_event_id)
    );
  end loop;

  return jsonb_build_object(
    'loan_id', v_loan.id,
    'event_id', v_event_id,
    'notification', public.build_loan_notification(v_event_id),
    'auto_rejected_count', jsonb_array_length(v_rejections),
    'auto_rejections', v_rejections
  );
end;
$$;

create or replace function public.reject_loan(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_event_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;

  select l.* into v_loan from public.loans l where l.id = p_loan_id for update;
  if not found then
    raise exception 'Loan not found';
  end if;
  if v_loan.lender_id <> v_uid then
    raise exception 'Only the listing owner can reject this loan' using errcode = '42501';
  end if;
  if v_loan.status <> 'requested' then
    raise exception 'Only a requested loan can be rejected';
  end if;

  update public.loans set status = 'rejected', decided_at = now() where id = v_loan.id;

  insert into public.loan_events (loan_id, actor_id, from_status, to_status, created_at)
  values (v_loan.id, v_uid, 'requested', 'rejected', now())
  returning id into v_event_id;

  return jsonb_build_object(
    'loan_id', v_loan.id,
    'event_id', v_event_id,
    'notification', public.build_loan_notification(v_event_id)
  );
end;
$$;

create or replace function public.cancel_loan(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_event_id uuid;
  v_restored boolean := null;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;

  select l.* into v_loan from public.loans l where l.id = p_loan_id for update;
  if not found then
    raise exception 'Loan not found';
  end if;

  if v_loan.status = 'requested' then
    if v_loan.borrower_id <> v_uid then
      raise exception 'Only the borrower can cancel a pending loan' using errcode = '42501';
    end if;
  elsif v_loan.status = 'approved' then
    if v_uid <> v_loan.borrower_id and v_uid <> v_loan.lender_id then
      raise exception 'Only a loan participant can cancel an approved loan' using errcode = '42501';
    end if;
  elsif v_loan.status = 'returnRequested' then
    if v_uid <> v_loan.borrower_id and v_uid <> v_loan.lender_id then
      raise exception 'Only a loan participant can cancel a return-requested loan' using errcode = '42501';
    end if;
  else
    raise exception 'Only a requested, approved, or return-requested loan can be cancelled';
  end if;

  update public.loans set status = 'cancelled' where id = v_loan.id;

  if v_loan.status in ('approved', 'returnRequested') then
    v_restored := public.restore_availability_if_free(v_loan.listing_id);
  end if;

  insert into public.loan_events (loan_id, actor_id, from_status, to_status, created_at)
  values (v_loan.id, v_uid, v_loan.status, 'cancelled', now())
  returning id into v_event_id;

  return jsonb_build_object(
    'loan_id', v_loan.id,
    'event_id', v_event_id,
    'notification', public.build_loan_notification(v_event_id),
    'availability_restored', v_restored
  );
end;
$$;

create or replace function public.request_return(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_event_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;

  select l.* into v_loan from public.loans l where l.id = p_loan_id for update;
  if not found then
    raise exception 'Loan not found';
  end if;
  if v_loan.borrower_id <> v_uid then
    raise exception 'Only the borrower can request a return' using errcode = '42501';
  end if;
  if v_loan.status <> 'approved' then
    raise exception 'Only an approved loan can be requested for return';
  end if;

  update public.loans set status = 'returnRequested' where id = v_loan.id;

  insert into public.loan_events (loan_id, actor_id, from_status, to_status, created_at)
  values (v_loan.id, v_uid, 'approved', 'returnRequested', now())
  returning id into v_event_id;

  return jsonb_build_object(
    'loan_id', v_loan.id,
    'event_id', v_event_id,
    'notification', public.build_loan_notification(v_event_id)
  );
end;
$$;

-- Lender one-step return for a loan whose item is already back.
create or replace function public.mark_returned(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_event_id uuid;
  v_restored boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;

  select l.* into v_loan from public.loans l where l.id = p_loan_id for update;
  if not found then
    raise exception 'Loan not found';
  end if;
  if v_loan.lender_id <> v_uid then
    raise exception 'Only the lender can mark this loan returned' using errcode = '42501';
  end if;
  if v_loan.status <> 'approved' then
    raise exception 'Only an approved loan can be marked returned';
  end if;

  update public.loans set status = 'returned', returned_at = now() where id = v_loan.id;
  v_restored := public.restore_availability_if_free(v_loan.listing_id);

  insert into public.loan_events (loan_id, actor_id, from_status, to_status, created_at)
  values (v_loan.id, v_uid, 'approved', 'returned', now())
  returning id into v_event_id;

  return jsonb_build_object(
    'loan_id', v_loan.id,
    'event_id', v_event_id,
    'notification', public.build_loan_notification(v_event_id),
    'availability_restored', v_restored
  );
end;
$$;

-- Lender confirms a borrower-requested return.
create or replace function public.confirm_returned(p_loan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans%rowtype;
  v_event_id uuid;
  v_restored boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;

  select l.* into v_loan from public.loans l where l.id = p_loan_id for update;
  if not found then
    raise exception 'Loan not found';
  end if;
  if v_loan.lender_id <> v_uid then
    raise exception 'Only the lender can confirm this return' using errcode = '42501';
  end if;
  if v_loan.status <> 'returnRequested' then
    raise exception 'Only a return-requested loan can be confirmed';
  end if;

  update public.loans set status = 'returned', returned_at = now() where id = v_loan.id;
  v_restored := public.restore_availability_if_free(v_loan.listing_id);

  insert into public.loan_events (loan_id, actor_id, from_status, to_status, created_at)
  values (v_loan.id, v_uid, 'returnRequested', 'returned', now())
  returning id into v_event_id;

  return jsonb_build_object(
    'loan_id', v_loan.id,
    'event_id', v_event_id,
    'notification', public.build_loan_notification(v_event_id),
    'availability_restored', v_restored
  );
end;
$$;
