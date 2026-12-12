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
