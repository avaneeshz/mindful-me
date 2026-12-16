-- Copy a header button (any kind) into a group of the frame on screen, with everything inside it:
-- note fields (and their options), note types, checklist items. The source may be in any of the
-- user's frames. The copy gets a fresh key, so it never shares logged data with the original.
--
-- p_with_log = false (default): the structure only. true: also the original's logged data, copied
-- (never moved) under the new button: note entries (notes buttons), daily values (day-value
-- buttons), ticked checklist items (checklist buttons). Quick-log (activity) buttons have no data
-- of their own — their time lives on the timeline, which can't be duplicated (no overlaps) — so
-- p_with_log does nothing for them.
--
-- The copy is named "Label (n)" only when its group already has that label. A quick-log button
-- points at an activity: in another frame it is matched by name; if the frame has no such
-- activity the copy is refused (activity_missing_in_frame).

create or replace function internal.unique_button_label(
  p_label text, p_user uuid, p_frame smallint, p_group uuid
) returns text
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_base text := coalesce(nullif(btrim(regexp_replace(p_label, '\s*\(\d+\)\s*$', '')), ''), p_label);
  v_n integer := 1;
  v_candidate text := p_label;
begin
  if p_group is null then
    return p_label;
  end if;
  while exists (
    select 1 from public.header_buttons
    where created_by = p_user and frame = p_frame and group_id = p_group and label = v_candidate
  ) loop
    v_candidate := v_base || ' (' || v_n || ')';
    v_n := v_n + 1;
  end loop;
  return v_candidate;
end;
$fn$;

create or replace function public.copy_header_button(
  p_source_id uuid,
  p_group_id uuid default null,
  p_tile_card smallint default null,
  p_with_log boolean default false,
  p_new_id uuid default null
) returns uuid
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_frame smallint := internal.current_frame();
  v_src public.header_buttons;
  v_id uuid := coalesce(p_new_id, gen_random_uuid());
  v_key text;
  v_group uuid;
  v_label text;
  v_activity uuid;
  v_sort integer;
  v_field record;
  v_new_field uuid;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  perform set_config('app.any_frame', '1', true);

  if exists (select 1 from public.header_buttons where id = v_id and created_by = v_user) then
    return v_id; -- a retried paste: already done
  end if;

  select * into v_src from public.header_buttons where id = p_source_id and created_by = v_user;
  if not found then
    raise exception 'header_button_not_found_or_not_owned' using errcode = 'P0002';
  end if;

  if p_tile_card is not null and not internal.owns_reflection_card(p_tile_card) then
    raise exception 'invalid_tile_card' using errcode = '22023';
  end if;

  if p_group_id is not null then
    if not exists (
      select 1 from public.header_button_groups g
      where g.id = p_group_id and g.user_id = v_user and g.frame = v_frame
        and g.tile_card is not distinct from p_tile_card
    ) then
      raise exception 'invalid_header_button_group' using errcode = '22023';
    end if;
    v_group := p_group_id;
  else
    select g.id into v_group from public.header_button_groups g
    where g.user_id = v_user and g.frame = v_frame and g.tile_card is not distinct from p_tile_card
    order by g.sort_order, g.created_at limit 1;
  end if;

  v_activity := v_src.activity_id;
  if v_src.category = 'activity' then
    select a.id into v_activity from public.activities a
    where a.created_by = v_user and a.frame = v_frame and a.parent_id is null
      and a.name = (select name from public.activities where id = v_src.activity_id)
    order by (a.id = v_src.activity_id) desc
    limit 1;
    if v_activity is null then
      raise exception 'activity_missing_in_frame' using errcode = '22023';
    end if;
  end if;

  v_key := case when v_src.category in ('notes', 'day_value')
                then 'user_' || replace(gen_random_uuid()::text, '-', '')
                else null end;
  v_label := internal.unique_button_label(v_src.label, v_user, v_frame, v_group);

  select coalesce(max(sort_order), 0) + 1 into v_sort from public.header_buttons where created_by = v_user;

  insert into public.header_buttons (
    id, created_by, category, key, label, sort_order, activity_id, entry_mode, quick_log_type,
    quick_log_type_label, day_value_unit, day_value_target, group_id, tile_card, frame
  ) values (
    v_id, v_user, v_src.category, v_key, v_label, v_sort, v_activity, v_src.entry_mode, v_src.quick_log_type,
    v_src.quick_log_type_label, v_src.day_value_unit, v_src.day_value_target, v_group, p_tile_card, v_frame
  );

  for v_field in
    select * from public.header_button_note_fields where header_button_id = p_source_id order by sort_order
  loop
    v_new_field := gen_random_uuid();
    insert into public.header_button_note_fields (id, header_button_id, field_key, label, sort_order, field_kind)
    values (v_new_field, v_id, v_field.field_key, v_field.label, v_field.sort_order, v_field.field_kind);
    insert into public.header_button_field_options (note_field_id, label, sort_order)
    select v_new_field, o.label, o.sort_order from public.header_button_field_options o where o.note_field_id = v_field.id;
  end loop;

  insert into public.header_button_note_types (header_button_id, value, sort_order)
  select v_id, value, sort_order from public.header_button_note_types where header_button_id = p_source_id;

  insert into public.header_button_checklist_items (header_button_id, item_key, label, sort_order)
  select v_id, item_key, label, sort_order from public.header_button_checklist_items where header_button_id = p_source_id;

  if p_with_log then
    if v_src.category = 'notes' then
      insert into public.note_entries (user_id, button_key, note_encrypted, gift_type, gift_types, created_at, frame)
      select v_user, v_key, n.note_encrypted, n.gift_type, n.gift_types, n.created_at, v_frame
      from public.note_entries n
      where n.user_id = v_user and n.button_key = v_src.key and n.frame = v_src.frame and n.deleted_at is null;
    elsif v_src.category = 'day_value' then
      insert into public.daily_values (user_id, metric_key, local_date, value, frame)
      select v_user, v_key, d.local_date, d.value, v_frame
      from public.daily_values d
      where d.user_id = v_user and d.metric_key = v_src.key and d.frame = v_src.frame;
    elsif v_src.category = 'checklist' then
      insert into public.supplement_completions (user_id, item_key, local_date, done, note_encrypted, completed_at, header_button_id, frame)
      select v_user, s.item_key, s.local_date, s.done, s.note_encrypted, s.completed_at, v_id, v_frame
      from public.supplement_completions s
      where s.user_id = v_user and s.header_button_id = p_source_id;
    end if;
  end if;

  return v_id;
end;
$fn$;

grant execute on function public.copy_header_button(uuid, uuid, smallint, boolean, uuid) to authenticated;
grant execute on function internal.unique_button_label(text, uuid, smallint, uuid) to authenticated;
