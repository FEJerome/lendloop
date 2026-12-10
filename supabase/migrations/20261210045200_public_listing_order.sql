-- Ordered public shelf without widening the six-column public grant.
-- PostgREST cannot ORDER BY created_at when the caller lacks SELECT privilege
-- on that column. This narrowly scoped RPC returns only the approved public
-- fields while applying newest-first ordering inside the database.

create or replace function public.list_public_listings(p_category text default null)
returns table (
  id uuid,
  name text,
  category text,
  condition text,
  description text,
  status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.name, l.category, l.condition, l.description, l.status
  from public.listings l
  where l.deleted_at is null
    and l.status = 'available'
    and (p_category is null or l.category = p_category)
  order by l.created_at desc, l.id desc
$$;

revoke all on function public.list_public_listings(text) from public, service_role;
grant execute on function public.list_public_listings(text) to anon, authenticated;
