-- A header button's name is unique within a frame (across every category and every state tile of
-- that frame, case-insensitively), and so is a state tile's name. Each frame is its own copy of the
-- setup, so the same name may exist in different frames. Enforced here, not only in the app:
--   * header_buttons: unique index (created_by, frame, lower(label)); a clash raises 23505.
--   * state tiles: a trigger on reflection_card_overrides raises 'duplicate_state_tile_name' (23505)
--     when another tile of the frame (a renamed one, or a built-in tile still on its default title)
--     already has the name.

-- This migration changes no existing data. If some user already has two header buttons with the same
-- name in one frame, creating the index below FAILS and the whole migration rolls back; nothing is
-- renamed or removed. Check first (read-only):
--   select created_by, frame, lower(label), count(*) from public.header_buttons
--   group by 1, 2, 3 having count(*) > 1;


create unique index if not exists header_buttons_label_per_frame_idx
  on public.header_buttons (created_by, frame, lower(label));

-- Pasting picks a free "(n)" name across the whole frame, not just the category.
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
  while exists (
    select 1 from public.header_buttons
    where created_by = p_user and frame = p_frame and lower(label) = lower(v_candidate)
  ) loop
    v_candidate := v_base || ' (' || v_n || ')';
    v_n := v_n + 1;
  end loop;
  return v_candidate;
end;
$fn$;

-- State tile names.
create or replace function internal.state_tile_name_taken(p_user uuid, p_frame smallint, p_card smallint, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select exists (
    select 1
    from (
      select o.card_number as card, o.name
      from public.reflection_card_overrides o
      where o.created_by = p_user and o.frame = p_frame
      union all
      select rc.number::smallint, rc.title
      from public.reflection_cards rc
      where rc.created_by is null and rc.number between 1 and 18
        and not exists (
          select 1 from public.reflection_card_overrides o2
          where o2.created_by = p_user and o2.frame = p_frame and o2.card_number = rc.number and o2.name is not null
        )
    ) n
    where n.card <> p_card and lower(btrim(n.name)) = lower(btrim(p_name))
  );
$fn$;

create or replace function internal.assert_state_tile_name_free()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if new.name is not null and internal.state_tile_name_taken(new.created_by, new.frame, new.card_number, new.name) then
    raise exception 'duplicate_state_tile_name' using errcode = '23505';
  end if;
  return new;
end;
$fn$;

drop trigger if exists reflection_card_overrides_unique_name on public.reflection_card_overrides;
create trigger reflection_card_overrides_unique_name
  before insert or update of name on public.reflection_card_overrides
  for each row execute function internal.assert_state_tile_name_free();

revoke all on function internal.state_tile_name_taken(uuid, smallint, smallint, text) from public, anon;
grant execute on function internal.state_tile_name_taken(uuid, smallint, smallint, text) to authenticated;
