create table if not exists public.user_missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  owner_email text not null,
  mission_key text not null,
  name text not null,
  description text not null default '',
  is_predefined boolean not null default false,
  survivor_count integer not null default 4 check (survivor_count between 2 and 6),
  grid_size integer not null default 6 check (grid_size in (3, 6, 8, 9)),
  mission_data jsonb not null check (jsonb_typeof(mission_data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, mission_key)
);

alter table public.user_missions enable row level security;

drop policy if exists user_missions_select_own on public.user_missions;
create policy user_missions_select_own on public.user_missions
  for select to authenticated
  using (user_id = auth.uid() and owner_email = (auth.jwt() ->> 'email'));

drop policy if exists user_missions_insert_own on public.user_missions;
create policy user_missions_insert_own on public.user_missions
  for insert to authenticated
  with check (user_id = auth.uid() and owner_email = (auth.jwt() ->> 'email'));

drop policy if exists user_missions_update_custom_own on public.user_missions;
create policy user_missions_update_custom_own on public.user_missions
  for update to authenticated
  using (
    user_id = auth.uid()
    and owner_email = (auth.jwt() ->> 'email')
    and is_predefined = false
  )
  with check (
    user_id = auth.uid()
    and owner_email = (auth.jwt() ->> 'email')
    and is_predefined = false
  );

drop policy if exists user_missions_delete_custom_own on public.user_missions;
create policy user_missions_delete_custom_own on public.user_missions
  for delete to authenticated
  using (
    user_id = auth.uid()
    and owner_email = (auth.jwt() ->> 'email')
    and is_predefined = false
  );

revoke all on table public.user_missions from anon, authenticated;
grant select, insert, update, delete on table public.user_missions to authenticated;
