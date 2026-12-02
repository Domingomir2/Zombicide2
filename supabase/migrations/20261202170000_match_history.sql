create table if not exists public.match_history (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null unique,
  room_code text not null,
  mission_name text not null default 'Sector 01',
  outcome text not null check (outcome in ('VICTORY', 'DEFEAT')),
  turns_played integer not null check (turns_played >= 0),
  total_zombies_killed integer not null check (total_zombies_killed >= 0),
  mvp_survivor_name text not null,
  summary jsonb not null check (jsonb_typeof(summary) = 'array'),
  recorded_by uuid not null references auth.users(id),
  completed_at timestamptz not null default now()
);

alter table public.match_history enable row level security;

create policy match_history_select_authenticated on public.match_history
  for select to authenticated using (true);

revoke all on table public.match_history from anon, authenticated;
grant select on table public.match_history to authenticated;

create or replace function public.record_match_history(
  p_game_id uuid,
  p_mission_name text,
  p_outcome text,
  p_turns_played integer,
  p_total_zombies_killed integer,
  p_mvp_survivor_name text,
  p_summary jsonb
) returns void
language plpgsql
security definer
set search_path = 'public', 'auth', 'pg_temp'
as $$
declare
  v_room_code text;
  v_current_phase text;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  select g.room_code, g.state ->> 'currentPhase'
  into v_room_code, v_current_phase
  from public.games g
  where g.id = p_game_id
    and exists (
      select 1
      from public.game_players gp
      where gp.game_id = g.id
        and gp.user_id = auth.uid()
    );

  if v_room_code is null then
    raise exception 'forbidden_or_not_found';
  end if;

  if v_current_phase not in ('VICTORY', 'DEFEAT') or p_outcome <> v_current_phase then
    raise exception 'match_not_finished';
  end if;

  insert into public.match_history (
    game_id,
    room_code,
    mission_name,
    outcome,
    turns_played,
    total_zombies_killed,
    mvp_survivor_name,
    summary,
    recorded_by
  ) values (
    p_game_id,
    v_room_code,
    coalesce(nullif(btrim(p_mission_name), ''), 'Sector 01'),
    p_outcome,
    p_turns_played,
    p_total_zombies_killed,
    coalesce(nullif(btrim(p_mvp_survivor_name), ''), 'Sin MVP'),
    p_summary,
    auth.uid()
  )
  on conflict (game_id) do nothing;
end;
$$;

revoke all on function public.record_match_history(uuid, text, text, integer, integer, text, jsonb) from public;
grant execute on function public.record_match_history(uuid, text, text, integer, integer, text, jsonb) to authenticated;
