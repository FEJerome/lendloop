-- Profiles are created automatically when a Supabase Auth user is registered.
-- This replaces the Convex lazy `users.ensure` mutation: there is no client-
-- reachable ensure_profile RPC and no window where an authenticated user lacks
-- a profile. The trigger NEVER grants admin or trusted-lender flags; admin
-- promotion is exclusively handled by scripts/bootstrap-admin.mjs (service
-- role, allowlist-driven).

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role, trusted_lender, display_name, created_at)
  values (
    new.id,
    'user',
    false,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(new.email, '@', 1), ''),
      'Neighbor'
    ),
    now()
  );
  return new;
end;
$$;

-- Trigger function: never callable directly.
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
