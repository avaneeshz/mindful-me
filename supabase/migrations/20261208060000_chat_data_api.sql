-- Chat Data API: a read-only export of everything a user logged, for an
-- external chatbot that must never see the codebase or the database.
--
-- Shape of the feature
--   * The chatbot holds a personal, read-only, expiring, revocable token
--     (public.chat_api_tokens). Only a SHA-256 hash of it is stored.
--   * The `chat-api` edge function hashes the presented token, asks
--     `public.chat_api_authorize` who it belongs to (and counts the request
--     against a per-minute limit), then calls `public.chat_export_days`.
--   * The three public.chat_* entry points are executable by service_role ONLY.
--     No signed-in browser user, and no token holder, can call them directly.
--
-- Rule 4: ownership, expiry, revocation and the rate limit are enforced here
-- in Postgres, not only in the edge function.
-- Rule 10: free text is decrypted server-side with the existing decrypt
-- functions and scoped to ONE user id taken from the token, never from a
-- request parameter.
-- Rule 6 of CLAUDE.md: times are exported as ISO 8601 with the user's own UTC
-- offset, together with the IANA time zone.
--
-- Purely additive: no existing table, column, policy or function is touched.

-- ===========================================================================
-- 1. Tokens
-- ===========================================================================

create table public.chat_api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label text not null check (btrim(label) <> '' and char_length(label) <= 60),
  -- SHA-256 of the full token string. The token itself is shown once, at
  -- creation, and never stored.
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index chat_api_tokens_user_idx on public.chat_api_tokens (user_id, created_at desc);

alter table public.chat_api_tokens enable row level security;
revoke all on public.chat_api_tokens from anon, authenticated, public;

-- The owner may see their own tokens' metadata (never the hash) and nothing
-- else; every write goes through the RPCs below.
create policy "read own chat api tokens" on public.chat_api_tokens
  for select to authenticated using (user_id = (select auth.uid()));
grant select (id, label, expires_at, revoked_at, last_used_at, created_at) on public.chat_api_tokens to authenticated;

-- Per-minute request counter. One row per (token, minute window).
create table public.chat_api_rate (
  token_id uuid not null references public.chat_api_tokens (id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null default 0,
  primary key (token_id, window_start)
);

alter table public.chat_api_rate enable row level security;
revoke all on public.chat_api_rate from anon, authenticated, public;

-- ===========================================================================
-- 2. Owner-facing RPCs: create / list / revoke
-- ===========================================================================

create type public.chat_api_token_created as (
  id uuid,
  token text,
  expires_at timestamptz
);

-- Returns the plaintext token exactly once. Default life 30 days, max 365.
create or replace function public.create_chat_api_token(p_label text, p_ttl_days integer default 30)
returns public.chat_api_token_created
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_token text;
  v_row public.chat_api_tokens;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_ttl_days is null or p_ttl_days < 1 or p_ttl_days > 365 then
    raise exception 'invalid_ttl' using errcode = '22023';
  end if;
  if (select count(*) from public.chat_api_tokens
      where user_id = auth.uid() and revoked_at is null and expires_at > now()) >= 10 then
    raise exception 'too_many_active_tokens' using errcode = '22023';
  end if;

  v_token := 'mm_' || encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.chat_api_tokens (user_id, label, token_hash, expires_at)
  values (auth.uid(), btrim(p_label), extensions.digest(v_token, 'sha256'), now() + make_interval(days => p_ttl_days))
  returning * into v_row;

  return row(v_row.id, v_token, v_row.expires_at)::public.chat_api_token_created;
end;
$$;

create or replace function public.revoke_chat_api_token(p_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.chat_api_tokens
  set revoked_at = now()
  where id = p_id and user_id = auth.uid() and revoked_at is null;
$$;

revoke all on function public.create_chat_api_token(text, integer) from public, anon;
revoke all on function public.revoke_chat_api_token(uuid) from public, anon;
grant execute on function public.create_chat_api_token(text, integer) to authenticated;
grant execute on function public.revoke_chat_api_token(uuid) to authenticated;

-- ===========================================================================
-- 3. Service-role-only: authorize a presented token + rate limit
-- ===========================================================================

-- Returns one jsonb object:
--   { "ok": true,  "userId": "...", "tokenId": "..." }
--   { "ok": false, "reason": "unauthorized" }
--   { "ok": false, "reason": "rate_limited", "retryAfterSeconds": n }
create or replace function public.chat_api_authorize(p_token_hash bytea, p_limit_per_minute integer default 60)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token public.chat_api_tokens;
  v_window timestamptz := date_trunc('minute', now());
  v_count integer;
begin
  select * into v_token from public.chat_api_tokens where token_hash = p_token_hash;
  if not found or v_token.revoked_at is not null or v_token.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'unauthorized');
  end if;

  insert into public.chat_api_rate (token_id, window_start, request_count)
  values (v_token.id, v_window, 1)
  on conflict (token_id, window_start)
  do update set request_count = public.chat_api_rate.request_count + 1
  returning request_count into v_count;

  if v_count > p_limit_per_minute then
    return jsonb_build_object(
      'ok', false, 'reason', 'rate_limited',
      'retryAfterSeconds', greatest(1, ceil(extract(epoch from (v_window + interval '1 minute' - now())))::int)
    );
  end if;

  -- Old windows are noise; keep the table tiny.
  delete from public.chat_api_rate where token_id = v_token.id and window_start < v_window - interval '1 hour';
  update public.chat_api_tokens set last_used_at = now() where id = v_token.id;

  return jsonb_build_object('ok', true, 'userId', v_token.user_id, 'tokenId', v_token.id);
end;
$$;

revoke all on function public.chat_api_authorize(bytea, integer) from public, anon, authenticated;
grant execute on function public.chat_api_authorize(bytea, integer) to service_role;

-- ===========================================================================
-- 4. Export helpers
-- ===========================================================================

-- ISO 8601 with the offset the given zone had at that instant, e.g.
-- 2026-12-07T22:30:00+05:30.
create or replace function internal.chat_iso(p_ts timestamptz, p_tz text)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select to_char(p_ts at time zone p_tz, 'YYYY-MM-DD"T"HH24:MI:SS')
    || (case when o < interval '0' then '-' else '+' end)
    || to_char(abs(extract(epoch from o))::int / 3600, 'FM00') || ':'
    || to_char((abs(extract(epoch from o))::int % 3600) / 60, 'FM00')
  from (select (p_ts at time zone p_tz) - (p_ts at time zone 'UTC') as o) x
$$;

create or replace function internal.chat_humanize(p_key text)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select initcap(replace(p_key, '_', ' '))
$$;

-- The user's own time zone: the most recently used one on any logged
-- activity, falling back to UTC for a brand-new account.
create or replace function internal.chat_user_time_zone(p_user_id uuid)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    (select s.timezone from public.scheduled_activities s
      where s.user_id = p_user_id order by s.created_at desc limit 1),
    'UTC'
  )
$$;

create or replace function internal.chat_frame_name(p_user_id uuid, p_frame smallint)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    (select f.name from public.frame_names f where f.user_id = p_user_id and f.frame = p_frame),
    'Frame ' || p_frame
  )
$$;

revoke all on function internal.chat_iso(timestamptz, text) from public, anon, authenticated;
revoke all on function internal.chat_humanize(text) from public, anon, authenticated;
revoke all on function internal.chat_user_time_zone(uuid) from public, anon, authenticated;
revoke all on function internal.chat_frame_name(uuid, smallint) from public, anon, authenticated;
grant execute on function internal.chat_iso(timestamptz, text) to service_role;
grant execute on function internal.chat_humanize(text) to service_role;
grant execute on function internal.chat_user_time_zone(uuid) to service_role;
grant execute on function internal.chat_frame_name(uuid, smallint) to service_role;

-- ===========================================================================
-- 5. Metadata for /v1/me
-- ===========================================================================

create or replace function public.chat_export_meta(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'timeZone', internal.chat_user_time_zone(p_user_id),
    'firstDataDate', (select min(d) from (
        select min(local_date) d from public.scheduled_activities where user_id = p_user_id and deleted_at is null
        union all select min(local_date) from public.daily_values where user_id = p_user_id
        union all select min(local_date) from public.supplement_completions where user_id = p_user_id
        union all select (min(created_at) at time zone internal.chat_user_time_zone(p_user_id))::date
                  from public.note_entries where user_id = p_user_id and deleted_at is null
      ) x),
    'lastDataDate', (select max(d) from (
        select max(local_date) d from public.scheduled_activities where user_id = p_user_id and deleted_at is null
        union all select max(local_date) from public.daily_values where user_id = p_user_id
        union all select max(local_date) from public.supplement_completions where user_id = p_user_id
        union all select (max(created_at) at time zone internal.chat_user_time_zone(p_user_id))::date
                  from public.note_entries where user_id = p_user_id and deleted_at is null
      ) x)
  )
$$;

revoke all on function public.chat_export_meta(uuid) from public, anon, authenticated;
grant execute on function public.chat_export_meta(uuid) to service_role;

-- ===========================================================================
-- 6. The export: one jsonb object per calendar day
-- ===========================================================================

-- p_include: any of activities, notes, values, supplements, context; null = all.
-- Days are the user's own calendar days (rule 2: an activity belongs to the day
-- it STARTED on, which is exactly `scheduled_activities.local_date`).
create or replace function public.chat_export_days(
  p_user_id uuid,
  p_from date,
  p_to date,
  p_include text[] default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = public, internal, pg_temp
as $$
declare
  v_tz text := internal.chat_user_time_zone(p_user_id);
  v_all boolean := p_include is null;
  v_day date;
  v_days jsonb := '[]'::jsonb;
  v_activities jsonb;
  v_notes jsonb;
  v_state_notes jsonb;
  v_values jsonb;
  v_supplements jsonb;
  v_context jsonb;
  v_totals jsonb;
  v_logged integer;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 91 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  for v_day in select generate_series(p_from, p_to, interval '1 day')::date
  loop
    v_activities := '[]'::jsonb;
    v_notes := '[]'::jsonb;
    v_state_notes := '[]'::jsonb;
    v_values := '[]'::jsonb;
    v_supplements := '[]'::jsonb;
    v_context := jsonb_build_object('isDayOff', false, 'dayOffReason', null, 'importantDays', '[]'::jsonb);
    v_totals := jsonb_build_object('loggedMinutes', 0, 'minutesByActivity', '{}'::jsonb);

    -- Activities (the timeline is shared by all frames).
    if v_all or 'activities' = any (p_include) then
      select coalesce(jsonb_agg(a.obj order by a.start_at), '[]'::jsonb)
      into v_activities
      from (
        select s.start_at,
          jsonb_build_object(
            'id', s.id,
            'name', act.name,
            'path', to_jsonb(s.path),
            'start', internal.chat_iso(s.start_at, s.timezone),
            'end', internal.chat_iso(s.end_at, s.timezone),
            'durationMinutes', s.duration_minutes,
            'crossesMidnight', (s.end_at at time zone s.timezone)::date > s.local_date,
            'status', s.status,
            'quality', to_jsonb(coalesce(dto.quality, '{}')),
            'symptoms', to_jsonb(coalesce(dto.symptoms, '{}')),
            'protectiveResponse', to_jsonb(dto.flags[1]),
            'notes', to_jsonb(dto.notes),
            'fields', coalesce((
              select jsonb_agg(
                jsonb_build_object(
                  'label', f.label,
                  'type', case when f.kind = 'text' then 'text' else 'multi' end,
                  'value', case
                    when f.kind = 'text' then to_jsonb(internal.decrypt_notes(v.text_encrypted))
                    else coalesce(to_jsonb(internal.decrypt_field_selections(v.labels_encrypted)), '[]'::jsonb)
                  end
                ) order by f.sort_order, f.created_at)
              from public.scheduled_activity_field_values v
              join public.activity_fields f on f.id = v.field_id
              where v.scheduled_activity_id = s.id
                and (v.text_encrypted is not null or v.labels_encrypted is not null)
            ), '[]'::jsonb),
            'reflections', coalesce((
              select jsonb_agg(
                jsonb_build_object(
                  'card', coalesce(
                    (select o.name from public.reflection_card_overrides o
                      where o.created_by = p_user_id and o.card_number = rc.number and o.name is not null
                      order by o.frame limit 1),
                    rc.title),
                  'note', internal.decrypt_reflection_note(sar.note_encrypted)
                ) order by sar.created_at)
              from public.scheduled_activity_reflections sar
              join public.reflection_cards rc on rc.id = sar.reflection_card_id
              where sar.scheduled_activity_id = s.id
            ), '[]'::jsonb)
          ) as obj
        from public.scheduled_activities s
        join public.activities act on act.id = s.activity_id
        cross join lateral (select * from public.to_scheduled_activity_dto(s)) dto
        where s.user_id = p_user_id
          and s.deleted_at is null
          and s.local_date = v_day
          and s.duration_minutes > 0
      ) a;

      select coalesce(sum((x ->> 'durationMinutes')::int), 0) into v_logged
      from jsonb_array_elements(v_activities) x;

      v_totals := jsonb_build_object(
        'loggedMinutes', v_logged,
        'minutesByActivity', coalesce((
          select jsonb_object_agg(g.name, g.mins)
          from (
            select x ->> 'name' as name, sum((x ->> 'durationMinutes')::int) as mins
            from jsonb_array_elements(v_activities) x group by 1
          ) g
        ), '{}'::jsonb)
      );
    end if;

    -- Notes: free-text entries plus state-tile (reflection card) notes.
    if v_all or 'notes' = any (p_include) then
      select coalesce(jsonb_agg(n.obj order by n.created_at), '[]'::jsonb)
      into v_notes
      from (
        select r.created_at,
          jsonb_build_object(
            'id', r.id,
            'at', internal.chat_iso(r.created_at, v_tz),
            'source', coalesce((
              select hb.label from public.header_buttons hb
              where hb.category = 'notes' and hb.key = r.button_key
                and (hb.created_by = p_user_id or hb.created_by is null)
              order by (hb.created_by is null), hb.frame limit 1
            ), internal.chat_humanize(r.button_key)),
            'entryTypes', to_jsonb(dto.entry_types),
            'text', dto.note,
            'frame', r.frame,
            'frameName', internal.chat_frame_name(p_user_id, r.frame)
          ) as obj
        from public.note_entries r
        cross join lateral (select * from public.to_note_entry_dto(r)) dto
        where r.user_id = p_user_id
          and r.deleted_at is null
          and (r.created_at at time zone v_tz)::date = v_day
      ) n;

      select coalesce(jsonb_agg(n.obj order by n.created_at), '[]'::jsonb)
      into v_state_notes
      from (
        select r.created_at,
          jsonb_build_object(
            'id', r.id,
            'at', internal.chat_iso(r.created_at, v_tz),
            'source', 'State: ' || coalesce(
              (select o.name from public.reflection_card_overrides o
                where o.created_by = p_user_id and o.card_number = r.card_number and o.name is not null
                order by (o.frame = r.frame) desc limit 1),
              (select rc.title from public.reflection_cards rc
                where rc.number = r.card_number and (rc.created_by is null or rc.created_by = p_user_id)
                order by (rc.created_by is null) limit 1),
              'Card ' || r.card_number),
            'entryTypes', '[]'::jsonb,
            'text', internal.decrypt_note_entry_text(r.note_encrypted),
            'frame', r.frame,
            'frameName', internal.chat_frame_name(p_user_id, r.frame)
          ) as obj
        from public.reflection_card_notes r
        where r.created_by = p_user_id
          and (r.created_at at time zone v_tz)::date = v_day
      ) n;

      -- One time-ordered list of everything written that day.
      select coalesce(jsonb_agg(e order by e ->> 'at'), '[]'::jsonb)
      into v_notes
      from (select * from jsonb_array_elements(v_notes) union all select * from jsonb_array_elements(v_state_notes)) t(e);
    end if;

    -- Daily values (steps, protein, ...). Only values the user actually set.
    if v_all or 'values' = any (p_include) then
      select coalesce(jsonb_agg(jsonb_build_object(
          'key', dv.metric_key,
          'label', coalesce((
              select hb.label from public.header_buttons hb
              where hb.category = 'day_value' and hb.key = dv.metric_key
                and (hb.created_by = p_user_id or hb.created_by is null)
              order by (hb.created_by is null), hb.frame limit 1
            ), internal.chat_humanize(dv.metric_key)),
          'value', dv.value,
          'unit', case dv.metric_key when 'steps' then 'steps' when 'protein' then 'grams' else null end,
          'frame', dv.frame,
          'frameName', internal.chat_frame_name(p_user_id, dv.frame)
        ) order by dv.metric_key, dv.frame), '[]'::jsonb)
      into v_values
      from public.daily_values dv
      where dv.user_id = p_user_id and dv.local_date = v_day;
    end if;

    -- Supplements / daily checklist.
    if v_all or 'supplements' = any (p_include) then
      select coalesce(jsonb_agg(jsonb_build_object(
          'name', coalesce((
              select ci.label from public.header_button_checklist_items ci
              join public.header_buttons hb on hb.id = ci.header_button_id
              where ci.item_key = sc.item_key and (hb.created_by = p_user_id or hb.created_by is null)
              order by (hb.created_by is null) limit 1
            ), internal.chat_humanize(sc.item_key)),
          'taken', sc.done,
          'note', internal.decrypt_supplement_note(sc.note_encrypted),
          'frame', sc.frame,
          'frameName', internal.chat_frame_name(p_user_id, sc.frame)
        ) order by sc.item_key, sc.frame), '[]'::jsonb)
      into v_supplements
      from public.supplement_completions sc
      where sc.user_id = p_user_id and sc.local_date = v_day;
    end if;

    -- Day context.
    if v_all or 'context' = any (p_include) then
      select jsonb_build_object(
        'isDayOff', exists (
          select 1 from public.day_offs d
          where d.user_id = p_user_id and d.local_date = v_day and d.deleted_at is null),
        'dayOffReason', (
          select to_jsonb(internal.decrypt_day_off_reason(d.reason_encrypted)) from public.day_offs d
          where d.user_id = p_user_id and d.local_date = v_day and d.deleted_at is null),
        'importantDays', coalesce((
          select jsonb_agg(jsonb_build_object('label', i.name) order by i.name)
          from public.important_days i
          where i.created_by = p_user_id
            and i.month = extract(month from v_day) and i.day = extract(day from v_day)
        ), '[]'::jsonb)
      ) into v_context;
    end if;

    v_days := v_days || jsonb_build_array(jsonb_build_object(
      'date', to_char(v_day, 'YYYY-MM-DD'),
      'weekday', trim(to_char(v_day, 'Day')),
      'timeZone', v_tz,
      'isEmpty',
        jsonb_array_length(v_activities) = 0 and jsonb_array_length(v_notes) = 0
        and jsonb_array_length(v_values) = 0
        and not exists (select 1 from jsonb_array_elements(v_supplements) s where (s ->> 'taken')::boolean or s ->> 'note' is not null),
      'context', v_context,
      'activities', v_activities,
      'notes', v_notes,
      'values', v_values,
      'supplements', v_supplements,
      'totals', v_totals
    ));
  end loop;

  return v_days;
end;
$$;

revoke all on function public.chat_export_days(uuid, date, date, text[]) from public, anon, authenticated;
grant execute on function public.chat_export_days(uuid, date, date, text[]) to service_role;
