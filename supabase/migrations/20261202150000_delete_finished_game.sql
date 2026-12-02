create or replace function public.delete_finished_game(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = 'public', 'auth', 'pg_temp'
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  delete from public.games g
  where g.id = p_game_id
    and g.state ->> 'currentPhase' in ('VICTORY', 'DEFEAT')
    and exists (
      select 1
      from public.game_players gp
      where gp.game_id = g.id
        and gp.user_id = auth.uid()
    );

  if not found then
    raise exception 'not_a_finished_game_or_member';
  end if;
end;
$$;

revoke all on function public.delete_finished_game(uuid) from public;
grant execute on function public.delete_finished_game(uuid) to authenticated;
