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

drop policy if exists user_missions_update_predefined_own on public.user_missions;

create or replace function public.prevent_user_mission_predefined_flag_change()
returns trigger
language plpgsql
set search_path = 'pg_catalog'
as $$
begin
  if old.is_predefined is distinct from new.is_predefined then
    raise exception 'user_mission_predefined_flag_is_immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists user_missions_predefined_flag_immutable on public.user_missions;
create trigger user_missions_predefined_flag_immutable
  before update of is_predefined on public.user_missions
  for each row execute function public.prevent_user_mission_predefined_flag_change();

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

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  granted_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;

drop policy if exists app_admins_select_self on public.app_admins;
create policy app_admins_select_self on public.app_admins
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.app_admins from anon, authenticated;
grant select on table public.app_admins to authenticated;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.app_admins
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_super_admin() from public, anon, authenticated;
grant execute on function public.is_super_admin() to authenticated;

create table if not exists public.survivor_catalog (
  id text primary key check (btrim(id) <> ''),
  name text not null check (btrim(name) <> ''),
  role_title text not null default '',
  story text,
  max_hp integer not null check (max_hp between 1 and 10),
  starting_weapon_id text,
  pack_id text not null default 'STANDARD' check (btrim(pack_id) <> ''),
  passive_traits jsonb not null default '[]'::jsonb
    check (jsonb_typeof(passive_traits) = 'array'),
  skill_tree jsonb not null default '{"BLUE":[],"YELLOW":[],"ORANGE":[],"RED":[]}'::jsonb
    check (jsonb_typeof(skill_tree) = 'object'),
  avatar_image text,
  is_custom boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.survivor_catalog enable row level security;

drop policy if exists survivor_catalog_select_authenticated on public.survivor_catalog;
create policy survivor_catalog_select_authenticated on public.survivor_catalog
  for select to authenticated using (true);

drop policy if exists survivor_catalog_insert_super_admin on public.survivor_catalog;
create policy survivor_catalog_insert_super_admin on public.survivor_catalog
  for insert to authenticated with check (public.is_super_admin());

drop policy if exists survivor_catalog_update_super_admin on public.survivor_catalog;
create policy survivor_catalog_update_super_admin on public.survivor_catalog
  for update to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists survivor_catalog_delete_super_admin on public.survivor_catalog;
create policy survivor_catalog_delete_super_admin on public.survivor_catalog
  for delete to authenticated using (public.is_super_admin());

revoke all on table public.survivor_catalog from anon, authenticated;
grant select, insert, update, delete on table public.survivor_catalog to authenticated;

create table if not exists public.zombie_catalog (
  id text primary key check (btrim(id) <> ''),
  base_type text not null check (base_type in ('WALKER', 'RUNNER', 'FATTY', 'ABOMINATION')),
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  max_hp integer not null default 1 check (max_hp between 1 and 10),
  actions_per_turn integer not null default 1 check (actions_per_turn between 1 and 4),
  min_damage_required integer not null default 1 check (min_damage_required between 1 and 5),
  xp_reward integer not null default 1 check (xp_reward between 0 and 20),
  spawn_weight integer not null default 10 check (spawn_weight between 0 and 100),
  special_abilities jsonb not null default '[]'::jsonb
    check (jsonb_typeof(special_abilities) = 'array'),
  avatar_image text,
  badge_color text not null default '#ef4444'
    check (badge_color ~ '^#[0-9A-Fa-f]{6}$'),
  is_built_in boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.zombie_catalog enable row level security;

drop policy if exists zombie_catalog_select_authenticated on public.zombie_catalog;
create policy zombie_catalog_select_authenticated on public.zombie_catalog
  for select to authenticated using (true);

drop policy if exists zombie_catalog_insert_super_admin on public.zombie_catalog;
create policy zombie_catalog_insert_super_admin on public.zombie_catalog
  for insert to authenticated with check (public.is_super_admin());

drop policy if exists zombie_catalog_update_super_admin on public.zombie_catalog;
create policy zombie_catalog_update_super_admin on public.zombie_catalog
  for update to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists zombie_catalog_delete_custom_super_admin on public.zombie_catalog;
create policy zombie_catalog_delete_custom_super_admin on public.zombie_catalog
  for delete to authenticated
  using (public.is_super_admin() and is_built_in = false);

revoke all on table public.zombie_catalog from anon, authenticated;
grant select, insert, update, delete on table public.zombie_catalog to authenticated;

create or replace function public.admin_upsert_official_mission(
  p_mission_key text,
  p_name text,
  p_description text,
  p_survivor_count integer,
  p_grid_size integer,
  p_mission_data jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_admin_email text;
begin
  if not public.is_super_admin() then
    raise exception 'forbidden_super_admin_only';
  end if;
  if p_mission_key is null or btrim(p_mission_key) = ''
     or p_name is null or btrim(p_name) = ''
     or p_description is null
     or p_survivor_count is null
     or p_survivor_count not between 2 and 6
     or p_grid_size is null
     or p_grid_size not in (3, 6, 8, 9)
     or p_mission_data is null
     or jsonb_typeof(p_mission_data) <> 'object' then
    raise exception 'invalid_official_mission';
  end if;

  select email
  into v_admin_email
  from public.app_admins
  where user_id = auth.uid();

  update public.user_missions
  set name = p_name,
      description = p_description,
      survivor_count = p_survivor_count,
      grid_size = p_grid_size,
      mission_data = p_mission_data,
      updated_at = now()
  where mission_key = p_mission_key
    and is_predefined = true;

  insert into public.user_missions (
    user_id,
    owner_email,
    mission_key,
    name,
    description,
    is_predefined,
    survivor_count,
    grid_size,
    mission_data,
    updated_at
  )
  values (
    auth.uid(),
    v_admin_email,
    p_mission_key,
    p_name,
    p_description,
    true,
    p_survivor_count,
    p_grid_size,
    p_mission_data,
    now()
  )
  on conflict (user_id, mission_key) do update
  set name = excluded.name,
      description = excluded.description,
      survivor_count = excluded.survivor_count,
      grid_size = excluded.grid_size,
      mission_data = excluded.mission_data,
      updated_at = now()
  where public.user_missions.is_predefined = true;

  if not exists (
    select 1
    from public.user_missions
    where user_id = auth.uid()
      and mission_key = p_mission_key
      and is_predefined = true
  ) then
    raise exception 'official_mission_key_conflict';
  end if;
end;
$$;

revoke all on function public.admin_upsert_official_mission(text, text, text, integer, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_upsert_official_mission(text, text, text, integer, integer, jsonb)
  to authenticated;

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

create or replace function public.list_open_games()
returns table (
  game_id uuid,
  room_code text,
  mission_name text,
  turn_number int,
  total_survivors int,
  claimed_survivors int,
  available_slots int,
  host_name text,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = 'public','auth','pg_temp'
as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  return query
  select
    g.id,
    g.room_code,
    coalesce(g.state -> 'missionMeta' ->> 'name', 'Misión Táctica'),
    coalesce((g.state ->> 'turnNumber')::int, 1),
    capacity.total_survivors,
    capacity.claimed_survivors,
    (capacity.total_survivors - capacity.claimed_survivors)::int,
    coalesce(host.player_name, 'Anfitrión'),
    g.updated_at
  from public.games g
  cross join lateral (
    select
      jsonb_array_length(coalesce(g.state -> 'survivors', '[]'::jsonb))::int
        as total_survivors,
      coalesce((
        select sum(coalesce(array_length(gp.controlled_survivor_ids, 1), 0))
        from public.game_players gp
        where gp.game_id = g.id
      ), 0)::int as claimed_survivors
  ) capacity
  left join lateral (
    select gp.player_name
    from public.game_players gp
    where gp.game_id = g.id and gp.user_id = g.created_by
    limit 1
  ) host on true
  where coalesce(g.state ->> 'currentPhase', 'PLAYER_PHASE')
      in ('PLAYER_PHASE', 'ZOMBIE_PHASE')
    and capacity.total_survivors > capacity.claimed_survivors
  order by g.updated_at desc
  limit 20;
end;
$$;

revoke all on function public.list_open_games() from public, anon, authenticated;
grant execute on function public.list_open_games() to authenticated;

create or replace function public.admin_list_all_games()
returns table (
  game_id uuid,
  room_code text,
  mission_name text,
  current_phase text,
  turn_number int,
  total_survivors int,
  claimed_survivors int,
  host_name text,
  player_names text[],
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if not public.is_super_admin() then
    raise exception 'forbidden_super_admin_only';
  end if;

  return query
  select
    g.id,
    g.room_code,
    coalesce(
      g.state -> 'missionMeta' ->> 'name',
      g.state -> 'mission' ->> 'name',
      'Misión Táctica'
    ),
    coalesce(g.state ->> 'currentPhase', 'PLAYER_PHASE'),
    coalesce((g.state ->> 'turnNumber')::int, 1),
    coalesce(jsonb_array_length(g.state -> 'survivors'), 0)::int,
    players.claimed_survivors,
    players.host_name,
    players.player_names,
    g.created_at,
    g.updated_at
  from public.games g
  cross join lateral (
    select
      coalesce(sum(coalesce(array_length(gp.controlled_survivor_ids, 1), 0)), 0)::int
        as claimed_survivors,
      coalesce(
        max(gp.player_name) filter (where gp.user_id = g.created_by),
        'Anfitrión'
      ) as host_name,
      coalesce(
        array_agg(gp.player_name order by gp.last_seen_at desc)
          filter (where gp.last_seen_at >= now() - interval '60 seconds'),
        array[]::text[]
      ) as player_names
    from public.game_players gp
    where gp.game_id = g.id
  ) players
  order by g.updated_at desc;
end;
$$;

create or replace function public.admin_delete_game(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if not public.is_super_admin() then
    raise exception 'forbidden_super_admin_only';
  end if;

  delete from public.games where id = p_game_id;
  if not found then
    raise exception 'game_not_found';
  end if;
end;
$$;

revoke all on function public.admin_list_all_games() from public, anon, authenticated;
revoke all on function public.admin_delete_game(uuid) from public, anon, authenticated;
grant execute on function public.admin_list_all_games() to authenticated;
grant execute on function public.admin_delete_game(uuid) to authenticated;

create or replace function public.admin_join_game(
  p_game_id uuid,
  p_player_name text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if not public.is_super_admin() then
    raise exception 'forbidden_super_admin_only';
  end if;

  if not exists (select 1 from public.games where id = p_game_id) then
    raise exception 'game_not_found';
  end if;

  insert into public.game_players (
    game_id,
    user_id,
    player_name,
    controlled_survivor_ids,
    last_seen_at
  )
  values (
    p_game_id,
    auth.uid(),
    coalesce(nullif(btrim(p_player_name), ''), 'Superusuario'),
    '{}'::text[],
    now()
  )
  on conflict (game_id, user_id) do update
  set player_name = excluded.player_name,
      controlled_survivor_ids = '{}'::text[],
      last_seen_at = now();
end;
$$;

revoke all on function public.admin_join_game(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_join_game(uuid, text) to authenticated;
