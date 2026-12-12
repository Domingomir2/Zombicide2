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
