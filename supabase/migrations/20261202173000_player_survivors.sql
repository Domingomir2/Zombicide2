create table if not exists public.player_survivors (
  user_id uuid not null references auth.users(id) on delete cascade,
  survivor_id text not null,
  survivor_name text not null,
  xp integer not null default 0 check (xp >= 0),
  max_actions integer not null default 3 check (max_actions > 0),
  equipped jsonb not null default '[null, null]'::jsonb
    check (jsonb_typeof(equipped) = 'array'),
  backpack jsonb not null default '[null, null, null]'::jsonb
    check (jsonb_typeof(backpack) = 'array'),
  unlocked_skills jsonb not null default '[]'::jsonb
    check (jsonb_typeof(unlocked_skills) = 'array'),
  updated_at timestamptz not null default now(),
  primary key (user_id, survivor_id)
);

alter table public.player_survivors enable row level security;

drop policy if exists player_survivors_select_own on public.player_survivors;
create policy player_survivors_select_own on public.player_survivors
  for select to authenticated using (user_id = auth.uid());

drop policy if exists player_survivors_insert_own on public.player_survivors;
create policy player_survivors_insert_own on public.player_survivors
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists player_survivors_update_own on public.player_survivors;
create policy player_survivors_update_own on public.player_survivors
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists player_survivors_delete_own on public.player_survivors;
create policy player_survivors_delete_own on public.player_survivors
  for delete to authenticated using (user_id = auth.uid());

revoke all on table public.player_survivors from anon, authenticated;
grant select, insert, update, delete on table public.player_survivors to authenticated;

create or replace function public.upsert_player_survivor(
  p_survivor_id text,
  p_survivor_name text,
  p_xp integer,
  p_max_actions integer,
  p_equipped jsonb,
  p_backpack jsonb,
  p_unlocked_skills jsonb
) returns void
language plpgsql
security invoker
set search_path = public, auth, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;
  if nullif(btrim(p_survivor_id), '') is null
    or nullif(btrim(p_survivor_name), '') is null
    or p_xp is null
    or p_xp < 0
    or p_max_actions is null
    or p_max_actions <= 0
    or coalesce(jsonb_typeof(p_equipped), '') <> 'array'
    or coalesce(jsonb_typeof(p_backpack), '') <> 'array'
    or coalesce(jsonb_typeof(p_unlocked_skills), '') <> 'array'
  then
    raise exception 'invalid_survivor_profile';
  end if;

  insert into public.player_survivors (
    user_id,
    survivor_id,
    survivor_name,
    xp,
    max_actions,
    equipped,
    backpack,
    unlocked_skills,
    updated_at
  ) values (
    auth.uid(),
    btrim(p_survivor_id),
    btrim(p_survivor_name),
    p_xp,
    p_max_actions,
    p_equipped,
    p_backpack,
    p_unlocked_skills,
    now()
  )
  on conflict (user_id, survivor_id) do update
  set survivor_name = excluded.survivor_name,
      xp = excluded.xp,
      max_actions = excluded.max_actions,
      equipped = excluded.equipped,
      backpack = excluded.backpack,
      unlocked_skills = excluded.unlocked_skills,
      updated_at = now();
end;
$$;

create or replace function public.delete_player_survivor(p_survivor_id text)
returns void
language plpgsql
security invoker
set search_path = public, auth, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  delete from public.player_survivors
  where user_id = auth.uid()
    and survivor_id = p_survivor_id;
end;
$$;

revoke all on function public.upsert_player_survivor(text, text, integer, integer, jsonb, jsonb, jsonb) from public;
grant execute on function public.upsert_player_survivor(text, text, integer, integer, jsonb, jsonb, jsonb) to authenticated;

revoke all on function public.delete_player_survivor(text) from public;
grant execute on function public.delete_player_survivor(text) to authenticated;
