-- Direct tiles: a main-row tile that holds exactly ONE activity and opens that activity's form
-- straight away (no list). Made from an activity ("make a main tile"), and turned back into an
-- ordinary activity inside another tile with convert_tile_to_activity. A normal tile (one that
-- opens a list) can never become a direct tile or the other way round: only these two functions
-- change `direct`, and only on a tile they created / are removing.
--
-- convert_activity_to_tile: p_copy = false MOVES the activity (its logged history goes with it);
--   p_copy = true copies its forms only (history never copies: a copy of a logged entry would
--   overlap the original). The new tile is named after the activity ("Name (n)" if a tile already
--   has that label) and takes its icon and colour.

alter table public.tiles add column if not exists direct boolean not null default false;

-- A direct tile holds one top-level activity, whoever tries to add another.
create or replace function internal.assert_direct_tile_single()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if new.tile_id is not null
     and new.parent_id is null
     and exists (select 1 from public.tiles t where t.id = new.tile_id and t.direct)
     and exists (
       select 1 from public.activities a
       where a.tile_id = new.tile_id and a.parent_id is null and a.id <> new.id
     )
  then
    raise exception 'direct_tile_holds_one_activity' using errcode = '23514';
  end if;
  return new;
end;
$fn$;

drop trigger if exists activities_direct_tile_single on public.activities;
create trigger activities_direct_tile_single
  before insert or update of tile_id, parent_id on public.activities
  for each row execute function internal.assert_direct_tile_single();

create or replace function internal.unique_tile_label(p_label text, p_user uuid, p_frame smallint)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_base text := coalesce(nullif(btrim(regexp_replace(p_label, '\s*\(\d+\)\s*$', '')), ''), p_label);
  v_n integer := 1;
  v_candidate text := p_label;
begin
  while exists (select 1 from public.tiles where created_by = p_user and frame = p_frame and label = v_candidate) loop
    v_candidate := v_base || ' (' || v_n || ')';
    v_n := v_n + 1;
  end loop;
  return v_candidate;
end;
$fn$;

create or replace function public.convert_activity_to_tile(
  p_activity_id uuid,
  p_copy boolean default false,
  p_tile_id uuid default null
) returns uuid
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_frame smallint := internal.current_frame();
  v_src public.activities;
  v_tile uuid := coalesce(p_tile_id, gen_random_uuid());
  v_icon text;
  v_sort integer;
  v_label text;
  v_final_id uuid;
  v_final_name text;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from public.tiles where id = v_tile and created_by = v_user) then
    return v_tile; -- a retried request: already done
  end if;

  select * into v_src from public.activities
  where id = p_activity_id and created_by = v_user and frame = v_frame;
  if not found then
    raise exception 'activity_not_found_or_not_owned' using errcode = 'P0002';
  end if;
  if v_src.parent_id is not null then
    raise exception 'only_top_level_activities_can_become_tiles' using errcode = '22023';
  end if;

  select coalesce(v_src.icon_key, t.icon_key, 'circle') into v_icon
  from (select 1) x left join public.tiles t on t.id = v_src.tile_id;

  select coalesce(max(sort_order), -1) + 1 into v_sort
  from public.tiles where created_by = v_user and frame = v_frame;

  -- The tile is created first (empty), then the activity lands in it.
  v_label := internal.unique_tile_label(v_src.name, v_user, v_frame);
  insert into public.tiles (id, created_by, label, icon_key, sort_order, color, direct, frame)
  values (v_tile, v_user, v_label, v_icon, v_sort, v_src.color, true, v_frame);

  if p_copy then
    v_final_id := gen_random_uuid();
    perform internal.copy_activity_node(
      p_activity_id, v_tile, null, v_final_id,
      internal.unique_copy_name(v_src.name, v_user, v_frame, null), v_user, v_frame
    );
  else
    select coalesce(max(sort_order), -1) + 1 into v_sort
    from public.activities where created_by = v_user and tile_id = v_tile and parent_id is null and frame = v_frame;
    update public.activities set tile_id = v_tile, sort_order = v_sort where id = p_activity_id;
  end if;

  return v_tile;
end;
$fn$;

-- SECURITY DEFINER like delete_tile: deleting a tile row is not allowed to the caller directly. Every
-- check is explicit and scoped to auth.uid().
create or replace function public.convert_tile_to_activity(p_tile_id uuid, p_target_tile_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_frame smallint := internal.current_frame();
  v_act uuid;
  v_sort integer;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.tiles where id = p_tile_id and created_by = v_user and frame = v_frame and direct
  ) then
    raise exception 'tile_not_found_or_not_direct' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.tiles
    where id = p_target_tile_id and created_by = v_user and frame = v_frame and not direct and id <> p_tile_id
  ) then
    raise exception 'invalid_tile' using errcode = '22023';
  end if;

  for v_act in
    select id from public.activities where tile_id = p_tile_id and parent_id is null and created_by = v_user
  loop
    select coalesce(max(sort_order), -1) + 1 into v_sort
    from public.activities where created_by = v_user and tile_id = p_target_tile_id and parent_id is null and frame = v_frame;
    update public.activities set tile_id = p_target_tile_id, sort_order = v_sort where id = v_act and created_by = v_user;
  end loop;

  delete from public.tiles where id = p_tile_id and created_by = v_user;
end;
$fn$;

grant execute on function public.convert_activity_to_tile(uuid, boolean, uuid) to authenticated;
revoke execute on function public.convert_tile_to_activity(uuid, uuid) from public, anon;
grant execute on function public.convert_tile_to_activity(uuid, uuid) to authenticated;
grant execute on function internal.unique_tile_label(text, uuid, smallint) to authenticated;

-- Copy and move never put a second activity into a direct tile, nor land in one at all.
create or replace function public.copy_activity(
  p_source_id uuid,
  p_tile_id uuid default null,
  p_parent_id uuid default null,
  p_new_id uuid default null
) returns uuid
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_frame smallint := internal.current_frame();
  v_src_name text;
  v_name text;
  v_id uuid := coalesce(p_new_id, gen_random_uuid());
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if (p_tile_id is null) = (p_parent_id is null) then
    raise exception 'exactly_one_of_tile_or_parent_required' using errcode = '22023';
  end if;

  perform set_config('app.any_frame', '1', true);

  if exists (select 1 from public.activities where id = v_id and created_by = v_user) then
    return v_id;
  end if;

  select name into v_src_name from public.activities where id = p_source_id and created_by = v_user;
  if v_src_name is null then
    raise exception 'activity_not_found_or_not_owned' using errcode = 'P0002';
  end if;

  if p_tile_id is not null and not exists (
    select 1 from public.tiles where id = p_tile_id and created_by = v_user and frame = v_frame and not direct
  ) then
    raise exception 'invalid_tile' using errcode = '22023';
  end if;
  if p_parent_id is not null and not exists (
    select 1 from public.activities where id = p_parent_id and created_by = v_user and frame = v_frame
  ) then
    raise exception 'invalid_parent' using errcode = '22023';
  end if;
  if p_parent_id is not null and p_parent_id = p_source_id then
    raise exception 'invalid_parent' using errcode = '22023';
  end if;

  v_name := internal.unique_copy_name(v_src_name, v_user, v_frame, p_parent_id);
  return internal.copy_activity_node(p_source_id, p_tile_id, p_parent_id, v_id, v_name, v_user, v_frame);
end;
$fn$;

create or replace function public.move_activity(p_id uuid, p_tile_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_frame smallint := internal.current_frame();
  v_row public.activities;
  v_sort integer;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into v_row from public.activities
  where id = p_id and created_by = v_user and frame = v_frame;
  if not found then
    raise exception 'activity_not_found_or_not_owned' using errcode = 'P0002';
  end if;
  if v_row.parent_id is not null then
    raise exception 'only_top_level_activities_can_move' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.tiles where id = p_tile_id and created_by = v_user and frame = v_frame and not direct
  ) then
    raise exception 'invalid_tile' using errcode = '22023';
  end if;
  if v_row.tile_id = p_tile_id then
    return;
  end if;

  select coalesce(max(sort_order), -1) + 1 into v_sort
  from public.activities
  where created_by = v_user and tile_id = p_tile_id and parent_id is null and frame = v_frame;

  begin
    update public.activities set tile_id = p_tile_id, sort_order = v_sort where id = p_id;
  exception when unique_violation then
    raise exception 'duplicate_top_level_name' using errcode = '23505';
  end;
end;
$fn$;
