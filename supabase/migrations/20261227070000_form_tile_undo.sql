-- Undo for "this form tile became a list". Moving or pasting an activity onto a form tile
-- (`direct`) turns it into a list; taking the activity away again leaves a list of one. This puts the
-- form tile back.
--
-- Additive: a new function only. No data is changed by this migration.

create or replace function public.restore_form_tile(p_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.tiles where id = p_id and created_by = v_user) then
    raise exception 'tile_not_found_or_not_owned' using errcode = 'P0002';
  end if;
  -- A form tile opens its one activity's form: hidden activities count, they still live here.
  if (select count(*) from public.activities where tile_id = p_id and parent_id is null) <> 1 then
    raise exception 'direct_tile_holds_one' using errcode = '22023';
  end if;
  update public.tiles set direct = true where id = p_id and created_by = v_user;
end;
$fn$;

revoke all on function public.restore_form_tile(uuid) from public, anon;
grant execute on function public.restore_form_tile(uuid) to authenticated;
