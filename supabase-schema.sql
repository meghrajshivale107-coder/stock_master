-- Smart Dukaan AI: private cloud storage per authenticated shop owner.
-- Run this entire script in Supabase Dashboard > SQL Editor > New query.

create table if not exists public.shop_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{"products":[],"sales":[],"pn":1,"sn":1001,"udhaar":[],"un":1,"buys":[],"bn":1}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.shop_data enable row level security;

-- Each signed-in user can read only their own shop record.
drop policy if exists "Users can read own shop data" on public.shop_data;
create policy "Users can read own shop data"
on public.shop_data for select to authenticated
using (auth.uid() = user_id);

-- Each signed-in user can create only a row belonging to their own account.
drop policy if exists "Users can insert own shop data" on public.shop_data;
create policy "Users can insert own shop data"
on public.shop_data for insert to authenticated
with check (auth.uid() = user_id);

-- Each signed-in user can update only their own shop record.
drop policy if exists "Users can update own shop data" on public.shop_data;
create policy "Users can update own shop data"
on public.shop_data for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- No delete policy is intentionally added from the browser client.
