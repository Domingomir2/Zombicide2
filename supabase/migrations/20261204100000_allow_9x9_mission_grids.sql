alter table public.user_missions
  drop constraint if exists user_missions_grid_size_check;

alter table public.user_missions
  add constraint user_missions_grid_size_check
  check (grid_size in (3, 6, 8, 9));
