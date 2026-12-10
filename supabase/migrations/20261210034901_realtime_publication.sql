-- Realtime: loans changes are published as an invalidation signal for the
-- frontend (which keeps a polling fallback). RLS is unchanged: subscribers
-- only receive change events for rows their own SELECT policy admits
-- (participants and admins), so publication membership leaks nothing.
alter publication supabase_realtime add table public.loans;
