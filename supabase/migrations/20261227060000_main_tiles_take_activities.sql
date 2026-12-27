-- Main tiles take activities, and activities can be pasted straight onto the main row.
--
-- 1. A form tile (`direct`: opens its one activity's form) that receives another activity becomes a
--    list tile holding both. copy_activity, move_activity and convert_tile_to_activity used to refuse
--    it as a destination. The tile keeps its name, icon, colour and place.
-- 2. convert_activity_to_tile with p_copy = true may copy from another of the user's frames, like
--    copy_activity already does ("copy in one frame, paste in another"). A move stays in one frame.
--
-- Additive: signatures are unchanged and nothing that was accepted before is refused now, so the
-- previous version of the app keeps working against it. No data is changed by this migration.

create or replace function internal.open_tile_as_list(p_tile_id uuid, p_user uuid)
returns void
language sql
set search_path = public, pg_temp
as $fn$
  update public.tiles set direct = false where id = p_tile_id and created_by = p_user and direct;
$fn$;

grant execute on function internal.open_tile_as_list(uuid, uuid) to authenticated;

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
    select 1 from public.tiles where id = p_tile_id and created_by = v_user and frame = v_frame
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

  if p_tile_id is not null then
    perform internal.open_tile_as_list(p_tile_id, v_user);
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
    select 1 from public.tiles where id = p_tile_id and created_by = v_user and frame = v_frame
  ) then
    raise exception 'invalid_tile' using errcode = '22023';
  end if;
  if v_row.tile_id = p_tile_id then
    return;
  end if;

  perform internal.open_tile_as_list(p_tile_id, v_user);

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
    where id = p_target_tile_id and created_by = v_user and frame = v_frame and id <> p_tile_id
  ) then
    raise exception 'invalid_tile' using errcode = '22023';
  end if;

  perform internal.open_tile_as_list(p_target_tile_id, v_user);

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

  -- A copy may come from any of this user's frames; a move stays inside the frame on screen.
  if p_copy then
    perform set_config('app.any_frame', '1', true);
  end if;

  select * into v_src from public.activities
  where id = p_activity_id and created_by = v_user and (p_copy or frame = v_frame);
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
