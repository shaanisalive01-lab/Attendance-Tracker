-- Paste into Supabase > SQL Editor and run once.
-- One row of app data per user, plus an add-only log of proof fingerprints. Row level security keeps every user to their own rows.

create table if not exists public.app_state (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null check (pg_column_size(data) < 1000000),
  updated_at timestamptz not null default now()
);

create table if not exists public.proofs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  class_date date not null,
  slot_id text not null check (length(slot_id) <= 80),
  subject text not null check (length(subject) <= 80),
  record_hash text not null check (record_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

-- Times come from the server, whatever the phone sends.
create or replace function public.stamp_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
create or replace function public.stamp_created_at() returns trigger language plpgsql as $$
begin new.created_at := clock_timestamp(); return new; end $$;

drop trigger if exists app_state_stamp on public.app_state;
create trigger app_state_stamp before insert or update on public.app_state for each row execute function public.stamp_updated_at();
drop trigger if exists proofs_stamp on public.proofs;
create trigger proofs_stamp before insert on public.proofs for each row execute function public.stamp_created_at();

alter table public.app_state enable row level security;
alter table public.proofs enable row level security;

drop policy if exists "own state read" on public.app_state;
drop policy if exists "own state insert" on public.app_state;
drop policy if exists "own state update" on public.app_state;
create policy "own state read" on public.app_state for select using (auth.uid() = user_id);
create policy "own state insert" on public.app_state for insert with check (auth.uid() = user_id);
create policy "own state update" on public.app_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- No update or delete policy on proofs: once stamped, a record cannot be edited or removed from the app.
drop policy if exists "own proofs read" on public.proofs;
drop policy if exists "own proofs insert" on public.proofs;
create policy "own proofs read" on public.proofs for select using (auth.uid() = user_id);
create policy "own proofs insert" on public.proofs for insert with check (auth.uid() = user_id);

grant select, insert, update on public.app_state to authenticated;
grant select, insert on public.proofs to authenticated;
revoke all on public.app_state, public.proofs from anon;
