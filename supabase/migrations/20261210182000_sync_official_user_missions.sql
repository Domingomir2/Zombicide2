drop policy if exists user_missions_update_predefined_own on public.user_missions;
create policy user_missions_update_predefined_own on public.user_missions
  for update to authenticated
  using (
    user_id = auth.uid()
    and owner_email = (auth.jwt() ->> 'email')
    and is_predefined = true
  )
  with check (
    user_id = auth.uid()
    and owner_email = (auth.jwt() ->> 'email')
    and is_predefined = true
  );

create or replace function public.prevent_user_mission_predefined_flag_change()
returns trigger
language plpgsql
set search_path = 'pg_catalog'
as $$
begin
  if old.is_predefined is distinct from new.is_predefined then
    raise exception 'user_mission_predefined_flag_is_immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists user_missions_predefined_flag_immutable on public.user_missions;
create trigger user_missions_predefined_flag_immutable
  before update of is_predefined on public.user_missions
  for each row execute function public.prevent_user_mission_predefined_flag_change();
