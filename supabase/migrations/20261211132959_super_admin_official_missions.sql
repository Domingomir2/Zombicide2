drop policy if exists user_missions_update_predefined_own on public.user_missions;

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
