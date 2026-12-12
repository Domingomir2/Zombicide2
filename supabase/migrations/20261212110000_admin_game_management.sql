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
