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
