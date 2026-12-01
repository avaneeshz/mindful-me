-- The workflow board was first created under the working name "pause" and renamed to
-- POS (Product Operating System) before it ever shipped to production. This removes
-- the pause_* objects wherever they exist (the test project); on any database that
-- never had them it is a no-op. The pos_* objects come from 20261130060000_pos_board.sql.
drop table if exists public.pause_tickets, public.pause_stages, public.pause_categories,
  public.pause_work_types, public.pause_settings cascade;
drop function if exists public.pause_reorder_categories(uuid[]);
drop function if exists public.pause_reorder_stages(uuid, uuid[]);
drop function if exists public.pause_reorder_work_types(uuid[]);
drop function if exists public.pause_create_starter_board();
drop function if exists public.pause_touch_updated_at();
drop function if exists public.pause_before_insert_ordered();
drop function if exists public.pause_assign_ticket_number();
drop function if exists public.pause_derive_ticket_dates();
