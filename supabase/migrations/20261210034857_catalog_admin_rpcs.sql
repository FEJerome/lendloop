-- Catalog, profile, loan-view, and admin RPCs.
-- Ported from convex/listings.ts, convex/users.ts, the read side of
-- convex/loans.ts, and convex/admin.ts.
-- All JSON payloads use snake_case keys; the application layer maps them to
-- the canonical camelCase wire forms (interface freeze 2026-12-10).

-- Shared participant loan view, mirrors convex/loans.ts toLoanView.
create or replace function public.loan_view_json(p_loan public.loans, p_counterparty_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_listing jsonb;
  v_counterparty_name text;
begin
  select case when li.id is null then null else jsonb_build_object(
    'id', li.id,
    'name', li.name,
    'category', li.category,
    'condition', li.condition,
    'description', li.description,
    'status', li.status
  ) end
  into v_listing
  from (select 1) s
  left join public.listings li on li.id = p_loan.listing_id;

  select coalesce((select p.display_name from public.profiles p where p.id = p_counterparty_id), 'Neighbor')
  into v_counterparty_name;

  return jsonb_build_object(
    'id', p_loan.id,
    'listing_id', p_loan.listing_id,
    'start_date', p_loan.start_date,
    'end_date', p_loan.end_date,
    'status', p_loan.status,
    'listing', v_listing,
    'counterparty_name', v_counterparty_name
  );
end;
$$;

-- users.current: null for anonymous callers, profile fields otherwise.
create or replace function public.get_my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    return null;
  end if;
  select p.* into v_profile from public.profiles p where p.id = v_uid;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'role', v_profile.role,
    'trusted_lender', v_profile.trusted_lender,
    'display_name', v_profile.display_name
  );
end;
$$;

-- listings.create: authenticated listing creation with the Convex validations.
create or replace function public.create_listing(
  p_name text, p_category text, p_condition text, p_description text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := trim(p_name);
  v_description text := trim(p_description);
  v_listing_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;
  if v_name is null or length(v_name) < 2 or length(v_name) > 80 then
    raise exception 'Tool name must be between 2 and 80 characters';
  end if;
  if v_description is null or length(v_description) < 10 or length(v_description) > 300 then
    raise exception 'Description must be between 10 and 300 characters';
  end if;
  if p_category not in ('DIY & repair', 'Garden', 'Kitchen', 'Outdoor') then
    raise exception 'Invalid category';
  end if;
  if p_condition not in ('new', 'like_new', 'good', 'well_used') then
    raise exception 'Invalid condition';
  end if;

  insert into public.listings (owner_id, name, category, condition, description, status, created_at)
  values (v_uid, v_name, p_category, p_condition, v_description, 'available', now())
  returning id into v_listing_id;

  return jsonb_build_object('listing_id', v_listing_id);
end;
$$;

-- listings.listMine: full rows for the caller's own listings, newest first.
-- This is the only non-service path that exposes owner_id/deleted_at, scoped
-- to the caller's own rows.
create or replace function public.list_my_listings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', li.id,
      'owner_id', li.owner_id,
      'name', li.name,
      'category', li.category,
      'condition', li.condition,
      'description', li.description,
      'status', li.status,
      'deleted_at', li.deleted_at,
      'created_at', li.created_at
    ) order by li.created_at desc, li.id desc)
    from public.listings li
    where li.owner_id = v_uid
  ), '[]'::jsonb);
end;
$$;

-- loans.listBorrowing: loans where the caller is the borrower.
create or replace function public.list_my_borrowing()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;
  return coalesce((
    select jsonb_agg(public.loan_view_json(l, l.lender_id) order by l.created_at desc, l.id desc)
    from public.loans l
    where l.borrower_id = v_uid
  ), '[]'::jsonb);
end;
$$;

-- loans.listIncoming: loans where the caller is the lender.
create or replace function public.list_incoming_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'User profile is not initialized';
  end if;
  return coalesce((
    select jsonb_agg(public.loan_view_json(l, l.borrower_id) order by l.created_at desc, l.id desc)
    from public.loans l
    where l.lender_id = v_uid
  ), '[]'::jsonb);
end;
$$;

-- admin.listLoans
create or replace function public.admin_list_loans()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', l.id,
      'listing_id', l.listing_id,
      'start_date', l.start_date,
      'end_date', l.end_date,
      'status', l.status,
      'created_at', l.created_at,
      'listing_name', coalesce(li.name, 'Deleted listing'),
      'borrower_name', coalesce(bp.display_name, 'Neighbor'),
      'lender_name', coalesce(lp.display_name, 'Neighbor')
    ) order by l.created_at desc, l.id desc)
    from public.loans l
    left join public.listings li on li.id = l.listing_id
    left join public.profiles bp on bp.id = l.borrower_id
    left join public.profiles lp on lp.id = l.lender_id
  ), '[]'::jsonb);
end;
$$;

-- admin.listListings
create or replace function public.admin_list_listings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', li.id,
      'name', li.name,
      'category', li.category,
      'condition', li.condition,
      'status', li.status,
      'deleted_at', li.deleted_at,
      'created_at', li.created_at,
      'owner_name', coalesce(p.display_name, 'Neighbor')
    ) order by li.created_at desc, li.id desc)
    from public.listings li
    left join public.profiles p on p.id = li.owner_id
  ), '[]'::jsonb);
end;
$$;

-- admin.listUsers
create or replace function public.admin_list_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'display_name', p.display_name,
      'role', p.role,
      'trusted_lender', p.trusted_lender,
      'created_at', p.created_at
    ) order by p.created_at desc, p.id desc)
    from public.profiles p
  ), '[]'::jsonb);
end;
$$;

-- admin.softDeleteListing: idempotent; retains loan and audit history.
create or replace function public.admin_soft_delete_listing(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  select li.* into v_listing from public.listings li where li.id = p_listing_id for update;
  if not found then
    raise exception 'Listing not found';
  end if;
  if v_listing.deleted_at is not null then
    -- Idempotent: a repeat soft delete is a no-op.
    return jsonb_build_object('listing_id', v_listing.id, 'already_deleted', true);
  end if;
  update public.listings set deleted_at = now() where id = v_listing.id;
  return jsonb_build_object('listing_id', v_listing.id, 'already_deleted', false);
end;
$$;

-- admin.setTrustedLender
create or replace function public.admin_set_trusted_lender(p_user_id uuid, p_trusted boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  select p.* into v_target from public.profiles p where p.id = p_user_id for update;
  if not found then
    raise exception 'User not found';
  end if;
  if v_target.trusted_lender is distinct from p_trusted then
    update public.profiles set trusted_lender = p_trusted where id = p_user_id;
  end if;
  return jsonb_build_object('user_id', v_target.id, 'trusted_lender', p_trusted);
end;
$$;

-- admin.getSettings: a missing row defaults to daily, no seed row required.
create or replace function public.admin_get_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.app_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  select s.* into v_settings from public.app_settings s where s.key = 'global';
  if not found then
    return jsonb_build_object('overdue_reminder_mode', 'daily');
  end if;
  return jsonb_build_object(
    'overdue_reminder_mode', v_settings.overdue_reminder_mode,
    'updated_at', v_settings.updated_at
  );
end;
$$;

-- admin.setOverdueReminderMode: upserts the singleton row.
create or replace function public.admin_set_overdue_reminder_mode(p_mode text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_mode not in ('daily', 'once') then
    raise exception 'Invalid overdue reminder mode';
  end if;
  insert into public.app_settings (key, overdue_reminder_mode, updated_by, updated_at)
  values ('global', p_mode, v_uid, v_now)
  on conflict (key) do update
  set overdue_reminder_mode = excluded.overdue_reminder_mode,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at;
  return jsonb_build_object('overdue_reminder_mode', p_mode, 'updated_at', v_now);
end;
$$;
