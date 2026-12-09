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

create or replace function public.heartbeat_game(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = 'public','auth','pg_temp'
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;

  update public.game_players
  set last_seen_at = now()
  where game_id = p_game_id and user_id = auth.uid();

  if not found then raise exception 'not_a_room_member'; end if;
end;
$$;

create or replace function public.takeover_inactive_survivor(
  p_game_id uuid,
  p_survivor_id text
)
returns void
language plpgsql
security definer
set search_path = 'public','auth','pg_temp'
as $$
declare
  v_owner_id uuid;
  v_owner_last_seen timestamptz;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_survivor_id is null or btrim(p_survivor_id) = '' then
    raise exception 'invalid_survivor_id';
  end if;
  if not exists (
    select 1 from public.game_players
    where game_id = p_game_id and user_id = auth.uid()
  ) then raise exception 'not_a_room_member'; end if;

  perform 1
  from public.game_players
  where game_id = p_game_id
  order by user_id
  for update;

  if not exists (
    select 1 from public.game_players
    where game_id = p_game_id and user_id = auth.uid()
  ) then raise exception 'not_a_room_member'; end if;

  select user_id, last_seen_at
  into v_owner_id, v_owner_last_seen
  from public.game_players
  where game_id = p_game_id
    and user_id <> auth.uid()
    and p_survivor_id = any(controlled_survivor_ids)
  order by last_seen_at desc
  limit 1;

  if v_owner_id is null then
    if not exists (
      select 1 from public.game_players
      where game_id = p_game_id
        and user_id = auth.uid()
        and p_survivor_id = any(controlled_survivor_ids)
    ) then raise exception 'survivor_not_assigned'; end if;
  elsif v_owner_last_seen >= now() - interval '60 seconds' then
    raise exception 'owner_still_active';
  end if;

  update public.game_players
  set controlled_survivor_ids = array_remove(controlled_survivor_ids, p_survivor_id)
  where game_id = p_game_id
    and user_id <> auth.uid()
    and p_survivor_id = any(controlled_survivor_ids);

  update public.game_players
  set controlled_survivor_ids =
        array_append(array_remove(controlled_survivor_ids, p_survivor_id), p_survivor_id),
      last_seen_at = now()
  where game_id = p_game_id and user_id = auth.uid();
end;
$$;

revoke all on function public.heartbeat_game(uuid) from public, anon, authenticated;
revoke all on function public.takeover_inactive_survivor(uuid, text) from public, anon, authenticated;
grant execute on function public.heartbeat_game(uuid) to authenticated;
grant execute on function public.takeover_inactive_survivor(uuid, text) to authenticated;
