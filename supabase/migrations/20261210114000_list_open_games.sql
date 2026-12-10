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
