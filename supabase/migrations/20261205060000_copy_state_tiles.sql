-- Copy a state tile (a reflection card) into the frame on screen, with the header buttons inside
-- it. The source may be any of the user's cards in any frame: built-in 1-18 or custom 19+.
--
-- The copy is a NEW custom card: it takes the source's name (override or built-in title) and its
-- own uploaded image, if any (a built-in card's artwork ships with the app, not the database, so
-- a copy of a built-in card starts without an image). The name gets " (n)" only when a card of
-- that frame already has it. It joins the group p_group_id of the frame's layout (the first group
-- when none is given). Every header-button group inside the source tile is recreated inside the
-- copy, and every button in it copied by copy_header_button (structure only, or with its logged
-- data when p_with_log). p_with_log also copies the tile's own notes. The timeline mapping of
-- activities to the tile is history on the timeline and is never copied.

create or replace function internal.unique_state_tile_name(p_name text, p_user uuid, p_frame smallint)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
declare
  v_base text := coalesce(nullif(btrim(regexp_replace(p_name, '\s*\(\d+\)\s*$', '')), ''), p_name);
  v_n integer := 1;
  v_candidate text := p_name;
begin
  while exists (
    select 1
    from (
      select coalesce(o.name, rc.title) as name
      from public.reflection_cards rc
      left join public.reflection_card_overrides o
        on o.created_by = p_user and o.frame = p_frame and o.card_number = rc.number
      where rc.number between 1 and 18 and rc.created_by is null
      union all
      select o.name
      from public.reflection_custom_cards c
      join public.reflection_card_overrides o
        on o.created_by = c.created_by and o.frame = c.frame and o.card_number = c.card_number
      where c.created_by = p_user and c.frame = p_frame
    ) n
    where lower(n.name) = lower(v_candidate)
  ) loop
    v_candidate := left(v_base, 30 - length(' (' || v_n || ')')) || ' (' || v_n || ')';
    v_n := v_n + 1;
  end loop;
  return v_candidate;
end;
$fn$;

create or replace function public.copy_state_tile(
  p_source_card smallint,
  p_source_frame smallint,
  p_group_id uuid default null,
  p_with_log boolean default false
) returns smallint
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_frame smallint := internal.current_frame();
  v_name text;
  v_image text;
  v_new smallint;
  v_groups jsonb;
  v_target uuid;
  v_order smallint[];
  v_grp record;
  v_new_group uuid;
  v_btn record;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_source_frame is null or p_source_frame not between 1 and 4 then
    raise exception 'invalid_frame' using errcode = '22023';
  end if;

  -- The source must be a card this user has in that frame.
  if not (
    (p_source_card between 1 and 18)
    or exists (
      select 1 from public.reflection_custom_cards c
      where c.created_by = v_user and c.frame = p_source_frame and c.card_number = p_source_card
    )
  ) then
    raise exception 'card_not_found' using errcode = 'P0002';
  end if;

  select coalesce(o.name, (select rc.title from public.reflection_cards rc where rc.number = p_source_card and rc.created_by is null limit 1)),
         o.image_data
    into v_name, v_image
  from (select 1) x
  left join public.reflection_card_overrides o
    on o.created_by = v_user and o.frame = p_source_frame and o.card_number = p_source_card;
  if v_name is null then
    raise exception 'card_not_found' using errcode = 'P0002';
  end if;
  v_name := internal.unique_state_tile_name(v_name, v_user, v_frame);

  perform pg_advisory_xact_lock(hashtextextended('reflection_custom_card:' || v_user::text || ':' || v_frame::text, 0));
  select coalesce(max(card_number), 18) + 1 into v_new
  from public.reflection_custom_cards where created_by = v_user and frame = v_frame;
  if v_new > 498 then
    raise exception 'too_many_cards' using errcode = '22023';
  end if;

  insert into public.reflection_custom_cards (created_by, card_number, frame) values (v_user, v_new, v_frame);
  insert into public.reflection_card_overrides (created_by, card_number, name, image_data, frame)
  values (v_user, v_new, v_name, v_image, v_frame);

  -- Place it in the frame's layout.
  select groups into v_groups from public.reflection_card_groups where created_by = v_user and frame = v_frame;
  if v_groups is not null then
    v_target := coalesce(
      (select (g ->> 'id')::uuid from jsonb_array_elements(v_groups) g where (g ->> 'id')::uuid = p_group_id),
      (select (g ->> 'id')::uuid from jsonb_array_elements(v_groups) with ordinality t(g, ord) order by ord limit 1)
    );
    select jsonb_agg(
             case when (g ->> 'id')::uuid = v_target
                  then jsonb_set(g, '{cards}', (g -> 'cards') || to_jsonb(v_new))
                  else g end
             order by ord)
      into v_groups
    from jsonb_array_elements(v_groups) with ordinality t(g, ord);

    select coalesce(array_agg(c.card::smallint order by g.ord, c.ord), '{}')
      into v_order
    from jsonb_array_elements(v_groups) with ordinality as g(grp, ord),
         jsonb_array_elements_text(g.grp -> 'cards') with ordinality as c(card, ord);

    update public.reflection_card_groups set groups = v_groups, updated_at = now()
     where created_by = v_user and frame = v_frame;
    insert into public.reflection_card_order (created_by, card_order, frame)
    values (v_user, v_order, v_frame)
    on conflict (created_by, frame) do update set card_order = excluded.card_order, updated_at = now();
  else
    update public.reflection_card_order set card_order = card_order || v_new, updated_at = now()
     where created_by = v_user and frame = v_frame;
  end if;

  -- The header buttons inside the tile, group by group.
  for v_grp in
    select * from public.header_button_groups
    where user_id = v_user and frame = p_source_frame and tile_card = p_source_card
    order by sort_order, created_at
  loop
    insert into public.header_button_groups (user_id, name, sort_order, tile_card, frame)
    values (v_user, v_grp.name, v_grp.sort_order, v_new, v_frame)
    returning id into v_new_group;

    for v_btn in
      select id from public.header_buttons
      where created_by = v_user and frame = p_source_frame and group_id = v_grp.id
      order by sort_order
    loop
      perform public.copy_header_button(v_btn.id, v_new_group, v_new, p_with_log, null);
    end loop;
  end loop;

  if p_with_log then
    insert into public.reflection_card_notes (id, created_by, card_number, note_encrypted, created_at, frame)
    select gen_random_uuid(), v_user, v_new, n.note_encrypted, n.created_at, v_frame
    from public.reflection_card_notes n
    where n.created_by = v_user and n.frame = p_source_frame and n.card_number = p_source_card;
  end if;

  return v_new;
end;
$fn$;

revoke execute on function public.copy_state_tile(smallint, smallint, uuid, boolean) from public, anon;
grant execute on function public.copy_state_tile(smallint, smallint, uuid, boolean) to authenticated;
grant execute on function internal.unique_state_tile_name(text, uuid, smallint) to authenticated;
