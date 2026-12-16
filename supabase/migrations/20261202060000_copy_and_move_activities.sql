-- Copy and move activities.
--
-- copy_activity: a deep copy of one activity (its sub-activities, its own fields and field
--   options, colour, icon, note titles, hidden flag, disappear rule and the parameter options it
--   selected) into a tile or under another activity. FORMS ONLY: logged history (scheduled
--   activities) is never copied, because a copy of a logged entry would overlap the original.
--   The source may live in ANY of the user's frames; the copy lands in the frame named by the
--   request's x-frame header, so this is how "copy in one frame, paste in another" works.
--   The copy's name gets " (n)" only when the destination already has that name.
-- move_activity: moves a top-level activity to another tile of the same frame. History follows
--   it (scheduled entries reference the activity id, which does not change).
--
-- Both are SECURITY INVOKER and check ownership explicitly; names stay unique (the unique indexes
-- on activities remain the backstop).

create or replace function internal.copy_name_free(
  p_name text, p_user uuid, p_frame smallint, p_parent uuid
) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select not exists (
    select 1 from public.activities a
    where a.created_by = p_user
      and a.name = p_name
      and (
        (p_parent is null and a.parent_id is null and a.frame = p_frame)
        or a.parent_id = p_parent
      )
  );
$fn$;

-- "Yoga" -> "Yoga" if free, else "Yoga (1)", "Yoga (2)"... A trailing " (n)" on the source name is
-- not stacked ("Yoga (1)" copies to "Yoga (2)", never "Yoga (1) (1)").
create or replace function internal.unique_copy_name(
  p_name text, p_user uuid, p_frame smallint, p_parent uuid
) returns text
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_base text := coalesce(nullif(btrim(regexp_replace(p_name, '\s*\(\d+\)\s*$', '')), ''), p_name);
  v_n integer := 1;
  v_candidate text;
begin
  if internal.copy_name_free(p_name, p_user, p_frame, p_parent) then
    return p_name;
  end if;
  loop
    v_candidate := v_base || ' (' || v_n || ')';
    if internal.copy_name_free(v_candidate, p_user, p_frame, p_parent) then
      return v_candidate;
    end if;
    v_n := v_n + 1;
  end loop;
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
  v_field record;
  v_new_field uuid;
  v_child record;
begin
  select * into v_src from public.activities where id = p_source and created_by = p_user;
  if not found then
    raise exception 'activity_not_found_or_not_owned' using errcode = 'P0002';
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
    v_src.disappear_mode, v_src.disappear_limit, v_src.color, v_src.note_label, v_src.second_note_label, p_frame
  );

  -- The insert trigger seeds the standard fields; replace them with an exact copy of the source's.
  delete from public.activity_field_options
  where field_id in (select id from public.activity_fields where activity_id = p_new_id);
  delete from public.activity_fields where activity_id = p_new_id;

  for v_field in
    select * from public.activity_fields where activity_id = p_source and created_by = p_user order by sort_order
  loop
    v_new_field := gen_random_uuid();
    insert into public.activity_fields (id, activity_id, created_by, kind, label, sort_order, hidden, legacy_key, frame)
    values (v_new_field, p_new_id, p_user, v_field.kind, v_field.label, v_field.sort_order, v_field.hidden, v_field.legacy_key, p_frame);
    insert into public.activity_field_options (field_id, label, sort_order, hidden)
    select v_new_field, o.label, o.sort_order, o.hidden
    from public.activity_field_options o where o.field_id = v_field.id;
  end loop;

  -- Parameter options the source selected: the same option inside one frame, the option with the
  -- same type and label when copying into another frame (skipped when that frame has none).
  insert into public.activity_parameter_selections (activity_id, option_id, created_by)
  select p_new_id, dest.id, p_user
  from public.activity_parameter_selections s
  join public.parameter_options src on src.id = s.option_id
  join public.parameter_options dest
    on dest.created_by = p_user
   and dest.frame = p_frame
   and dest.parameter_type = src.parameter_type
   and dest.label = src.label
  where s.activity_id = p_source and s.created_by = p_user
  on conflict do nothing;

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

  -- The source may sit in any of this user's frames; the destination is checked against the
  -- request's own frame below.
  perform set_config('app.any_frame', '1', true);

  if exists (select 1 from public.activities where id = v_id and created_by = v_user) then
    return v_id; -- a retried paste: already done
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
  -- Never copy an activity underneath itself.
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
  v_constraint text;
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
  if not exists (select 1 from public.tiles where id = p_tile_id and created_by = v_user and frame = v_frame) then
    raise exception 'invalid_tile' using errcode = '22023';
  end if;
  if v_row.tile_id = p_tile_id then
    return;
  end if;

  select coalesce(max(sort_order), -1) + 1 into v_sort
  from public.activities
  where created_by = v_user and tile_id = p_tile_id and parent_id is null and frame = v_frame;

  -- Top-level names are unique per frame (not per tile), so a move never clashes; the index stays
  -- the backstop.
  begin
    update public.activities set tile_id = p_tile_id, sort_order = v_sort where id = p_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    raise exception 'duplicate_top_level_name' using errcode = '23505';
  end;
end;
$fn$;

grant execute on function public.copy_activity(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.move_activity(uuid, uuid) to authenticated;
grant execute on function internal.unique_copy_name(text, uuid, smallint, uuid) to authenticated;
grant execute on function internal.copy_name_free(text, uuid, smallint, uuid) to authenticated;
grant execute on function internal.copy_activity_node(uuid, uuid, uuid, uuid, text, uuid, smallint) to authenticated;
