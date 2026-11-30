-- Pause: a Jira-style workflow board. A user owns any number of categories (rows of
-- the board), each with its own ordered stages (columns) and tickets. Every ticket
-- also has a mandatory "type of work".
--
-- Rules that must always hold live here, not only in the client:
--   * ownership (RLS on every table, and composite foreign keys that stop a row from
--     pointing at another user's category / stage / type),
--   * a ticket's stage always belongs to the ticket's category,
--   * sizes and limits,
--   * dates (end never before start) and the derived date arithmetic.
--
-- Deliberately NOT frame-scoped: the board belongs to the user, not to a frame. The
-- x-frame header sent with every request is simply ignored here.

-- ---------------------------------------------------------------- settings
create table public.pause_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  ticket_prefix text not null default 'PAUSE' check (ticket_prefix ~ '^[A-Za-z0-9]{1,10}$'),
  next_ticket_number integer not null default 1 check (next_ticket_number >= 1),
  -- User-renamed labels for ticket fields ("Assigned to" -> "Delegated to", ...).
  field_labels jsonb not null default '{}'::jsonb check (jsonb_typeof(field_labels) = 'object'),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- work types
create table public.pause_work_types (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create unique index pause_work_types_name_uniq on public.pause_work_types (user_id, lower(btrim(name)));

-- ---------------------------------------------------------------- categories
create table public.pause_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create unique index pause_categories_name_uniq on public.pause_categories (user_id, lower(btrim(name)));

-- ---------------------------------------------------------------- stages
create table public.pause_stages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  unique (id, category_id, user_id),
  foreign key (category_id, user_id) references public.pause_categories (id, user_id) on delete cascade
);
create unique index pause_stages_name_uniq on public.pause_stages (category_id, lower(btrim(name)));

-- ---------------------------------------------------------------- tickets
create table public.pause_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ticket_number integer not null,
  category_id uuid not null,
  stage_id uuid not null,
  work_type_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  summary text not null default '' check (char_length(summary) <= 10000),
  assigned_by text check (assigned_by is null or char_length(assigned_by) <= 100),
  assigned_to text check (assigned_to is null or char_length(assigned_to) <= 100),
  logged_on date not null default current_date,
  expected_start date,
  estimated_days integer check (estimated_days is null or estimated_days between 0 and 3650),
  expected_end date,
  actual_start date,
  actual_end date,
  -- Real effort in days: how long it really took. Derived, never typed.
  real_days integer generated always as (actual_end - actual_start) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, ticket_number),
  -- The stage must be one of THIS ticket's category's stages, and all three must be the same user's.
  foreign key (stage_id, category_id, user_id)
    references public.pause_stages (id, category_id, user_id) on delete restrict,
  foreign key (work_type_id, user_id)
    references public.pause_work_types (id, user_id) on delete restrict,
  check (expected_end is null or expected_start is null or expected_end >= expected_start),
  check (actual_end is null or actual_start is null or actual_end >= actual_start)
);
create index pause_tickets_stage_idx on public.pause_tickets (stage_id);
create index pause_tickets_work_type_idx on public.pause_tickets (work_type_id);
create index pause_tickets_category_idx on public.pause_tickets (user_id, category_id);

-- ---------------------------------------------------------------- triggers
create or replace function public.pause_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger pause_tickets_touch before update on public.pause_tickets
  for each row execute function public.pause_touch_updated_at();
create trigger pause_settings_touch before update on public.pause_settings
  for each row execute function public.pause_touch_updated_at();

-- New rows go to the end of their list unless a position is given; and lists are capped.
create or replace function public.pause_before_insert_ordered() returns trigger
language plpgsql set search_path = '' as $$
declare
  next_pos integer;
  current_count integer;
begin
  if tg_table_name = 'pause_categories' then
    select coalesce(max(sort_order), 0) + 1, count(*) into next_pos, current_count
      from public.pause_categories where user_id = new.user_id;
    if current_count >= 50 then raise exception 'You can have at most 50 categories.' using errcode = 'check_violation'; end if;
  elsif tg_table_name = 'pause_stages' then
    select coalesce(max(sort_order), 0) + 1, count(*) into next_pos, current_count
      from public.pause_stages where category_id = new.category_id;
    if current_count >= 30 then raise exception 'A category can have at most 30 stages.' using errcode = 'check_violation'; end if;
  else
    select coalesce(max(sort_order), 0) + 1, count(*) into next_pos, current_count
      from public.pause_work_types where user_id = new.user_id;
    if current_count >= 50 then raise exception 'You can have at most 50 types of work.' using errcode = 'check_violation'; end if;
  end if;
  if new.sort_order is null then new.sort_order := next_pos; end if;
  return new;
end $$;

create trigger pause_categories_order before insert on public.pause_categories
  for each row execute function public.pause_before_insert_ordered();
create trigger pause_stages_order before insert on public.pause_stages
  for each row execute function public.pause_before_insert_ordered();
create trigger pause_work_types_order before insert on public.pause_work_types
  for each row execute function public.pause_before_insert_ordered();

-- Unique, never-reused ticket number per user (displayed as PREFIX-number).
create or replace function public.pause_assign_ticket_number() returns trigger
language plpgsql set search_path = '' as $$
declare
  n integer;
begin
  insert into public.pause_settings (user_id) values (new.user_id) on conflict (user_id) do nothing;
  update public.pause_settings set next_ticket_number = next_ticket_number + 1
    where user_id = new.user_id returning next_ticket_number - 1 into n;
  new.ticket_number := n;
  return new;
end $$;

create trigger pause_tickets_number before insert on public.pause_tickets
  for each row execute function public.pause_assign_ticket_number();

-- The date arithmetic. Expected end = expected start + estimated days; with a start and an
-- end but no estimate, the estimate is their difference. (The client mirrors this to show it live.)
create or replace function public.pause_derive_ticket_dates() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.expected_start is not null and new.estimated_days is not null and new.expected_end is null then
    new.expected_end := new.expected_start + new.estimated_days;
  elsif new.expected_start is not null and new.expected_end is not null and new.estimated_days is null then
    new.estimated_days := new.expected_end - new.expected_start;
  end if;
  return new;
end $$;

create trigger pause_tickets_derive before insert or update on public.pause_tickets
  for each row execute function public.pause_derive_ticket_dates();

-- ---------------------------------------------------------------- RLS
do $$
declare t text;
begin
  foreach t in array array['pause_settings','pause_work_types','pause_categories','pause_stages','pause_tickets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "read own" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "insert own" on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "update own" on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "delete own" on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- reorder / starter RPCs
create or replace function public.pause_reorder_categories(p_ids uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.pause_categories) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from unnest(p_ids) i where not exists (select 1 from public.pause_categories c where c.id = i)) then
    raise exception 'The category list is out of date. Reload and try again.' using errcode = 'check_violation';
  end if;
  update public.pause_categories c set sort_order = o.pos
    from unnest(p_ids) with ordinality as o(id, pos) where c.id = o.id;
end $$;

create or replace function public.pause_reorder_stages(p_category_id uuid, p_ids uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.pause_stages where category_id = p_category_id) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from unnest(p_ids) i where not exists
        (select 1 from public.pause_stages s where s.id = i and s.category_id = p_category_id)) then
    raise exception 'The stage list is out of date. Reload and try again.' using errcode = 'check_violation';
  end if;
  update public.pause_stages s set sort_order = o.pos
    from unnest(p_ids) with ordinality as o(id, pos) where s.id = o.id and s.category_id = p_category_id;
end $$;

create or replace function public.pause_reorder_work_types(p_ids uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.pause_work_types) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from unnest(p_ids) i where not exists (select 1 from public.pause_work_types w where w.id = i)) then
    raise exception 'The type list is out of date. Reload and try again.' using errcode = 'check_violation';
  end if;
  update public.pause_work_types w set sort_order = o.pos
    from unnest(p_ids) with ordinality as o(id, pos) where w.id = o.id;
end $$;

-- A starting board for an empty account: three categories, a six-stage flow, three types of work.
create or replace function public.pause_create_starter_board() returns void
language plpgsql set search_path = '' as $$
declare
  cat_id uuid;
  cat_name text;
  stage_name text;
  type_name text;
begin
  if exists (select 1 from public.pause_categories) or exists (select 1 from public.pause_work_types) then
    raise exception 'Your board already has content.' using errcode = 'check_violation';
  end if;
  foreach cat_name in array array['Easy','Medium','Hard'] loop
    insert into public.pause_categories (name) values (cat_name) returning id into cat_id;
    foreach stage_name in array array['Drafted','Groomed','Ready for development','In development','Test','Done'] loop
      insert into public.pause_stages (category_id, name) values (cat_id, stage_name);
    end loop;
  end loop;
  foreach type_name in array array['Technical','Creative','Innovative'] loop
    insert into public.pause_work_types (name) values (type_name);
  end loop;
end $$;

revoke all on function public.pause_reorder_categories(uuid[]), public.pause_reorder_stages(uuid, uuid[]),
  public.pause_reorder_work_types(uuid[]), public.pause_create_starter_board() from public, anon;
grant execute on function public.pause_reorder_categories(uuid[]), public.pause_reorder_stages(uuid, uuid[]),
  public.pause_reorder_work_types(uuid[]), public.pause_create_starter_board() to authenticated;

revoke all on function public.pause_touch_updated_at(), public.pause_before_insert_ordered(),
  public.pause_assign_ticket_number(), public.pause_derive_ticket_dates() from public, anon, authenticated;
