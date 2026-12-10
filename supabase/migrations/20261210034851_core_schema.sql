-- LendLoop core schema: six tables ported from convex/schema.ts.
-- Column names use PostgreSQL snake_case; the application layer maps to the
-- Convex-compatible camelCase field names (see docs/supabase-database.md).
-- Date-only loan fields use the PostgreSQL `date` type, which enforces real
-- calendar dates; the YYYY-MM-DD wire format maps 1:1 onto it.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'user' check (role in ('admin', 'user')),
  trusted_lender boolean not null default false,
  display_name text not null,
  created_at timestamptz not null default now()
);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id),
  name text not null,
  category text not null check (category in ('DIY & repair', 'Garden', 'Kitchen', 'Outdoor')),
  condition text not null check (condition in ('new', 'like_new', 'good', 'well_used')),
  description text not null,
  status text not null default 'available' check (status in ('available', 'unavailable')),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index listings_by_owner on public.listings (owner_id);
create index listings_by_status_category on public.listings (status, category);
create index listings_by_category on public.listings (category);

create table public.loans (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id),
  borrower_id uuid not null references public.profiles (id),
  lender_id uuid not null references public.profiles (id),
  start_date date not null,
  end_date date not null,
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'returnRequested', 'rejected', 'cancelled', 'returned')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  returned_at timestamptz,
  last_reminder_at timestamptz,
  -- No self-borrowing, enforced at the database layer as well as in request_loan().
  constraint loans_no_self_borrow check (borrower_id <> lender_id),
  constraint loans_valid_date_range check (end_date >= start_date)
);

create index loans_by_borrower on public.loans (borrower_id);
create index loans_by_lender on public.loans (lender_id);
create index loans_by_listing on public.loans (listing_id);
create index loans_by_listing_status on public.loans (listing_id, status);
create index loans_by_status_end_date on public.loans (status, end_date);

-- Backstop for "one active loan per borrower per listing": request_loan()
-- re-checks this in the transaction, and this partial unique index keeps the
-- invariant even under concurrent requests or a defective code path.
create unique index loans_one_active_per_borrower
  on public.loans (listing_id, borrower_id)
  where status in ('requested', 'approved', 'returnRequested');

create table public.loan_events (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id),
  actor_id uuid not null references public.profiles (id),
  from_status text check (from_status in ('requested', 'approved', 'returnRequested', 'rejected', 'cancelled', 'returned')),
  to_status text not null check (to_status in ('requested', 'approved', 'returnRequested', 'rejected', 'cancelled', 'returned')),
  created_at timestamptz not null default now()
);

create index loan_events_by_loan on public.loan_events (loan_id);

-- Singleton settings row. The primary key itself enforces the singleton.
create table public.app_settings (
  key text primary key default 'global' check (key = 'global'),
  overdue_reminder_mode text not null default 'daily' check (overdue_reminder_mode in ('daily', 'once')),
  updated_by uuid not null references public.profiles (id),
  updated_at timestamptz not null default now()
);

create table public.automation_receipts (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  workflow_type text not null check (workflow_type in ('request_notification', 'overdue_reminder')),
  loan_id uuid not null references public.loans (id),
  processed_at timestamptz not null default now(),
  result text
);

create index automation_receipts_by_loan on public.automation_receipts (loan_id);
