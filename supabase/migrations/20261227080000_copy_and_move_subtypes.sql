-- Subtypes (activities inside an activity) can be copied, pasted and moved like activities.
--
-- 1. copy_activity could already name a parent, but failed for an activity with form fields or an
--    automatic disappear rule (a subtype has neither: it uses its parent's), and copying something
--    underneath itself at a deeper level never ended. Both fixed. A subtype copied out to a tile
--    now gets the form it was logged with: its top-level activity's fields.
-- 2. move_subtype (new): to another activity, or out into a tile as an activity of its own.
-- 3. convert_activity_to_tile accepts a subtype too.
--
-- Past logs are untouched: a log belongs to the top-level activity and keeps the subtype's name as
-- text, so it stays where it was recorded.
--
-- Additive: signatures are unchanged and nothing that was accepted before is refused now, except the
-- endless copy. No data is changed by this migration.

-- Whether p_id is p_ancestor or sits anywhere inside it.
create or replace function internal.is_within_activity(p_id uuid, p_ancestor uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  with recursive up(id, parent_id) as (
    select a.id, a.parent_id from public.activities a where a.id = p_id
    union
    select p.id, p.parent_id from public.activities p join up on p.id = up.parent_id
  )
  select exists (select 1 from up where id = p_ancestor);
$fn$;

-- The activity whose form is used to log p_id: itself, or the one its subtypes hang from.
create or replace function internal.top_level_activity(p_id uuid, p_user uuid)
returns uuid
language sql
stable
set search_path = public, pg_temp
as $fn$
  with recursive up(id, parent_id) as (
    select a.id, a.parent_id from public.activities a where a.id = p_id and a.created_by = p_user
    union
    select p.id, p.parent_id from public.activities p join up on p.id = up.parent_id where p.created_by = p_user
  )
  select id from up where parent_id is null;
$fn$;

-- Gives p_to (top-level) exactly the form of p_from: its fields, their options, and the parameter
-- options it selected (matched by type and label when p_to is in another frame).
create or replace function internal.copy_activity_form(p_from uuid, p_to uuid, p_user uuid, p_frame smallint)
returns void
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_field record;
  v_new_field uuid;
begin
  delete from public.activity_field_options
  where field_id in (select id from public.activity_fields where activity_id = p_to);
  delete from public.activity_fields where activity_id = p_to;

  for v_field in
    select * from public.activity_fields where activity_id = p_from and created_by = p_user order by sort_order
  loop
    v_new_field := gen_random_uuid();
    insert into public.activity_fields (id, activity_id, created_by, kind, label, sort_order, hidden, legacy_key, frame)
    values (v_new_field, p_to, p_user, v_field.kind, v_field.label, v_field.sort_order, v_field.hidden, v_field.legacy_key, p_frame);
    insert into public.activity_field_options (field_id, label, sort_order, hidden)
    select v_new_field, o.label, o.sort_order, o.hidden
    from public.activity_field_options o where o.field_id = v_field.id;
  end loop;

  delete from public.activity_parameter_selections where activity_id = p_to and created_by = p_user;
  insert into public.activity_parameter_selections (activity_id, option_id, created_by)
  select p_to, dest.id, p_user
  from public.activity_parameter_selections s
  join public.parameter_options src on src.id = s.option_id
  join public.parameter_options dest
    on dest.created_by = p_user
   and dest.frame = p_frame
   and dest.parameter_type = src.parameter_type
   and dest.label = src.label
  where s.activity_id = p_from and s.created_by = p_user
  on conflict do nothing;
end;
$fn$;

-- A subtype becomes an activity at the end of a tile, with the form it was logged with until now.
create or replace function internal.subtype_to_activity(p_id uuid, p_tile_id uuid, p_user uuid, p_frame smallint)
returns void
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_form uuid := internal.top_level_activity(p_id, p_user);
  v_sort integer;
begin
  select coalesce(max(sort_order), -1) + 1 into v_sort
  from public.activities
  where created_by = p_user and tile_id = p_tile_id and parent_id is null and frame = p_frame;

  begin
    update public.activities set parent_id = null, tile_id = p_tile_id, sort_order = v_sort where id = p_id;
  exception when unique_violation then
    raise exception 'duplicate_top_level_name' using errcode = '23505';
  end;
  perform internal.copy_activity_form(v_form, p_id, p_user, p_frame);
end;
$fn$;

create or replace function internal.copy_activity_node(
  p_source uuid,
  p_tile uuid,
  p_parent uuid,
  p_new_id uuid,
  p_name text,
  p_user uuid,
  p_frame smallint
) returns uuid
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_src public.activities;
  v_sort integer;
  v_child record;
  v_form uuid; -- whose form fields the copy gets: null for a subtype, which uses its parent's
begin
  select * into v_src from public.activities where id = p_source and created_by = p_user;
  if not found then
    raise exception 'activity_not_found_or_not_owned' using errcode = 'P0002';
  end if;

  if p_parent is null then
    v_form := internal.top_level_activity(p_source, p_user);
  end if;

  select coalesce(max(sort_order), -1) + 1 into v_sort
  from public.activities
  where created_by = p_user
    and tile_id is not distinct from p_tile
    and parent_id is not distinct from p_parent
    and frame = p_frame;

  insert into public.activities (
    id, name, tile_id, parent_id, icon_key, entry_mode, created_by, sort_order, hidden,
    disappear_mode, disappear_limit, color, note_label, second_note_label, frame
  ) values (
    p_new_id, p_name, p_tile, p_parent, v_src.icon_key, v_src.entry_mode, p_user, v_sort, v_src.hidden,
    case when p_parent is null then v_src.disappear_mode else 'manual' end,
    case when p_parent is null then v_src.disappear_limit end, v_src.color, v_src.note_label, v_src.second_note_label, p_frame
  );

  if v_form is not null then
    perform internal.copy_activity_form(v_form, p_new_id, p_user, p_frame);
  end if;

  for v_child in
    select id, name from public.activities where parent_id = p_source and created_by = p_user order by sort_order
  loop
    perform internal.copy_activity_node(v_child.id, null, p_new_id, gen_random_uuid(), v_child.name, p_user, p_frame);
  end loop;

  return p_new_id;
end;
$fn$;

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
  -- Never underneath itself, at any depth: the copy would contain itself.
  if p_parent_id is not null and internal.is_within_activity(p_parent_id, p_source_id) then
    raise exception 'invalid_parent' using errcode = '22023';
  end if;

  if p_tile_id is not null then
    perform internal.open_tile_as_list(p_tile_id, v_user);
  end if;

  v_name := internal.unique_copy_name(v_src_name, v_user, v_frame, p_parent_id);
  return internal.copy_activity_node(p_source_id, p_tile_id, p_parent_id, v_id, v_name, v_user, v_frame);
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
  v_top public.activities;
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
  -- A subtype without its own icon takes the one of the activity it was in.
  select * into v_top from public.activities where id = internal.top_level_activity(v_src.id, v_user);

  select coalesce(v_src.icon_key, v_top.icon_key, t.icon_key, 'circle') into v_icon
  from (select 1) x left join public.tiles t on t.id = v_top.tile_id;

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
  elsif v_src.parent_id is not null then
    perform internal.subtype_to_activity(p_activity_id, v_tile, v_user, v_frame);
  else
    select coalesce(max(sort_order), -1) + 1 into v_sort
    from public.activities where created_by = v_user and tile_id = v_tile and parent_id is null and frame = v_frame;
    update public.activities set tile_id = v_tile, sort_order = v_sort where id = p_activity_id;
  end if;

  return v_tile;
end;
$fn$;

-- Moves a subtype, with everything inside it, to the end of another activity (p_parent_id) or of a
-- tile (p_tile_id). A top-level activity is accepted only into a parent and only while it has no
-- logs, because a log needs its top-level activity: that is how a move out is undone.
create or replace function public.move_subtype(p_id uuid, p_tile_id uuid default null, p_parent_id uuid default null)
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
  if (p_tile_id is null) = (p_parent_id is null) then
    raise exception 'exactly_one_of_tile_or_parent_required' using errcode = '22023';
  end if;

  select * into v_row from public.activities
  where id = p_id and created_by = v_user and frame = v_frame
  for update;
  if not found then
    raise exception 'activity_not_found_or_not_owned' using errcode = 'P0002';
  end if;

  if p_tile_id is not null then
    if not exists (select 1 from public.tiles where id = p_tile_id and created_by = v_user and frame = v_frame) then
      raise exception 'invalid_tile' using errcode = '22023';
    end if;
    if v_row.parent_id is null then
      raise exception 'only_subtypes_can_move' using errcode = '22023';
    end if;
    perform internal.open_tile_as_list(p_tile_id, v_user);
    perform internal.subtype_to_activity(p_id, p_tile_id, v_user, v_frame);
    return;
  end if;

  if not exists (select 1 from public.activities where id = p_parent_id and created_by = v_user and frame = v_frame)
    or internal.is_within_activity(p_parent_id, p_id) then
    raise exception 'invalid_parent' using errcode = '22023';
  end if;
  if v_row.parent_id = p_parent_id then
    return;
  end if;
  if v_row.parent_id is null then
    if public.activity_has_history(p_id) then
      raise exception 'activity_has_history' using errcode = 'P0001';
    end if;
    delete from public.activity_field_options where field_id in (select id from public.activity_fields where activity_id = p_id);
    delete from public.activity_fields where activity_id = p_id;
  end if;

  select coalesce(max(sort_order), -1) + 1 into v_sort from public.activities where parent_id = p_parent_id;
  begin
    update public.activities
    set parent_id = p_parent_id, tile_id = null, sort_order = v_sort, disappear_mode = 'manual', disappear_limit = null
    where id = p_id;
  exception when unique_violation then
    raise exception 'duplicate_sibling_name' using errcode = '23505';
  end;
end;
$fn$;

revoke all on function public.move_subtype(uuid, uuid, uuid) from public, anon;
grant execute on function public.move_subtype(uuid, uuid, uuid) to authenticated;
grant execute on function internal.is_within_activity(uuid, uuid) to authenticated;
grant execute on function internal.top_level_activity(uuid, uuid) to authenticated;
grant execute on function internal.copy_activity_form(uuid, uuid, uuid, smallint) to authenticated;
grant execute on function internal.subtype_to_activity(uuid, uuid, uuid, smallint) to authenticated;
