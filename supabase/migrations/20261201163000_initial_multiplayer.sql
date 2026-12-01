create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  version bigint not null default 1,
  state jsonb not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint games_room_code_format check (room_code ~ '^[A-Z0-9]{6}$')
);

create table if not exists public.game_players (
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  player_name text not null,
  controlled_survivor_ids text[] not null default '{}',
  last_seen_at timestamptz not null default now(),
  primary key (game_id, user_id)
);

alter table public.games enable row level security;
alter table public.game_players enable row level security;

create or replace function public.is_room_member(p_game_id uuid)
returns boolean language sql security definer
set search_path = 'public','auth','pg_temp'
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.game_players
    where game_id = p_game_id and user_id = auth.uid()
  );
$$;

create or replace function public.create_game(p_room_code text, p_player_name text, p_state jsonb)
returns uuid language plpgsql security definer set search_path = 'public','auth','pg_temp' as $$
declare
  v_game_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_room_code !~ '^[A-Z0-9]{6}$' then raise exception 'invalid_room_code'; end if;

  insert into public.games (room_code, state, created_by)
  values (upper(p_room_code), p_state, auth.uid())
  returning id into v_game_id;

  insert into public.game_players (game_id, user_id, player_name)
  values (v_game_id, auth.uid(), btrim(p_player_name));

  return v_game_id;
exception
  when unique_violation then raise exception 'room_code_in_use';
end;
$$;

create or replace function public.join_game(p_room_code text, p_player_name text)
returns uuid language plpgsql security definer set search_path = 'public','auth','pg_temp' as $$
declare
  v_game_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  select id into v_game_id
  from public.games
  where room_code = upper(p_room_code);
  if v_game_id is null then raise exception 'room_not_found'; end if;

  insert into public.game_players (game_id, user_id, player_name)
  values (v_game_id, auth.uid(), btrim(p_player_name))
  on conflict (game_id, user_id) do update
  set player_name = excluded.player_name,
      last_seen_at = now();

  return v_game_id;
end;
$$;

create or replace function public.claim_survivor(
  p_game_id uuid,
  p_survivor_id text,
  p_claim boolean
) returns void language plpgsql security definer set search_path = 'public','auth','pg_temp' as $$
declare
  v_current text[];
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if not exists (
    select 1 from public.game_players
    where game_id = p_game_id and user_id = auth.uid()
  ) then raise exception 'not_a_room_member'; end if;

  if p_claim and exists (
    select 1 from public.game_players
    where game_id = p_game_id
      and user_id <> auth.uid()
      and p_survivor_id = any(controlled_survivor_ids)
  ) then raise exception 'survivor_already_claimed'; end if;

  select controlled_survivor_ids into v_current
  from public.game_players
  where game_id = p_game_id and user_id = auth.uid();

  update public.game_players
  set controlled_survivor_ids =
        case
          when p_claim then array_append(array_remove(coalesce(v_current, '{}'), p_survivor_id), p_survivor_id)
          else array_remove(coalesce(v_current, '{}'), p_survivor_id)
        end,
      last_seen_at = now()
  where game_id = p_game_id and user_id = auth.uid();
end;
$$;

create or replace function public.update_game_state(
  p_game_id uuid,
  p_expected_version bigint,
  p_state jsonb
) returns table(id uuid, room_code text, version bigint, state jsonb, updated_at timestamptz)
language plpgsql security definer set search_path = 'public','auth','pg_temp' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if not exists (
    select 1 from public.game_players
    where game_id = p_game_id and user_id = auth.uid()
  ) then raise exception 'not_a_room_member'; end if;

  return query
  update public.games g
  set state = p_state,
      version = g.version + 1,
      updated_at = now()
  where g.id = p_game_id and g.version = p_expected_version
  returning g.id, g.room_code, g.version, g.state, g.updated_at;

  if not found then raise exception 'conflict_or_forbidden'; end if;
end;
$$;

create or replace function public.leave_game(p_game_id uuid)
returns void language plpgsql security definer set search_path = 'public','auth','pg_temp' as $$
begin
  delete from public.game_players
  where game_id = p_game_id and user_id = auth.uid();
end;
$$;

create policy games_select_member on public.games
  for select to authenticated using (public.is_room_member(id));

create policy game_players_select_member on public.game_players
  for select to authenticated using (public.is_room_member(game_id));

revoke all on table public.games from anon, authenticated;
revoke all on table public.game_players from anon, authenticated;
grant select on public.games to authenticated;
grant select on public.game_players to authenticated;

revoke all on function public.create_game(text, text, jsonb) from public;
revoke all on function public.join_game(text, text) from public;
revoke all on function public.claim_survivor(uuid, text, boolean) from public;
revoke all on function public.update_game_state(uuid, bigint, jsonb) from public;
revoke all on function public.leave_game(uuid) from public;

grant execute on function public.create_game(text, text, jsonb) to authenticated;
grant execute on function public.join_game(text, text) to authenticated;
grant execute on function public.claim_survivor(uuid, text, boolean) to authenticated;
grant execute on function public.update_game_state(uuid, bigint, jsonb) to authenticated;
grant execute on function public.leave_game(uuid) to authenticated;

alter publication supabase_realtime add table public.games;
