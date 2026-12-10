-- Row-level security and table grants.
--
-- Model summary (docs/supabase-database.md has the full matrix):
-- - The public shelf reads `listings` through a six-column grant plus an RLS
--   policy limited to available, non-deleted rows. Private columns such as
--   owner_id are not readable by anon/authenticated at the permission layer;
--   there is deliberately no public view.
-- - All writes go through security-definer RPCs; no INSERT/UPDATE/DELETE is
--   granted to anon/authenticated on any table, so the state machine cannot be
--   bypassed by direct table writes.
-- - `service_role` keeps full DML for server-side automation/bootstrap only.

-- Admin check used by RLS policies and admin RPCs. Security definer so it can
-- read profiles without tripping profiles RLS (no recursion: profiles policies
-- never reference loans/loan_events/app_settings/automation_receipts).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public, anon, service_role;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.loans enable row level security;
alter table public.loan_events enable row level security;
alter table public.app_settings enable row level security;
alter table public.automation_receipts enable row level security;

-- Defense in depth on top of api.auto_expose_new_tables = false.
revoke all on public.profiles from anon, authenticated, service_role;
revoke all on public.listings from anon, authenticated, service_role;
revoke all on public.loans from anon, authenticated, service_role;
revoke all on public.loan_events from anon, authenticated, service_role;
revoke all on public.app_settings from anon, authenticated, service_role;
revoke all on public.automation_receipts from anon, authenticated, service_role;

-- Public shelf: exactly the six approved columns, available + non-deleted rows.
-- Clients must select these columns explicitly; `select=*` fails by grant.
create policy listings_public_read on public.listings
  for select to anon, authenticated
  using (status = 'available' and deleted_at is null);

grant select (id, name, category, condition, description, status)
  on public.listings to anon, authenticated;

-- Profiles: a signed-in user reads only their own row. Counterparty names are
-- joined server-side inside RPC view payloads, never via direct table reads.
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

grant select (id, role, trusted_lender, display_name, created_at)
  on public.profiles to authenticated;

-- Loans: participants and admins only. All transitions go through RPCs.
create policy loans_participant_read on public.loans
  for select to authenticated
  using (borrower_id = auth.uid() or lender_id = auth.uid() or public.is_admin());

grant select on public.loans to authenticated;

-- Loan events: participants of the parent loan and admins only. The subquery
-- hits loans RLS as the invoker, so it cannot leak other users' loans.
create policy loan_events_participant_read on public.loan_events
  for select to authenticated
  using (
    exists (
      select 1
      from public.loans
      where loans.id = loan_events.loan_id
        and (loans.borrower_id = auth.uid() or loans.lender_id = auth.uid())
    )
    or public.is_admin()
  );

grant select on public.loan_events to authenticated;

-- Settings and receipts: admin-only read. Automation write-backs use
-- service-role RPCs, not direct inserts.
create policy app_settings_admin_read on public.app_settings
  for select to authenticated
  using (public.is_admin());

grant select on public.app_settings to authenticated;

create policy automation_receipts_admin_read on public.automation_receipts
  for select to authenticated
  using (public.is_admin());

grant select on public.automation_receipts to authenticated;

-- Service role: full DML for narrowly scoped server-side automation and the
-- admin bootstrap script. The service key must never reach the browser.
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.listings to service_role;
grant select, insert, update, delete on public.loans to service_role;
grant select, insert, update, delete on public.loan_events to service_role;
grant select, insert, update, delete on public.app_settings to service_role;
grant select, insert, update, delete on public.automation_receipts to service_role;
