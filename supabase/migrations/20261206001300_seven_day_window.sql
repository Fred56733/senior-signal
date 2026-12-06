-- Senior Signal — one 7-day window everywhere (2026-12-06).
-- REVIEW REQUIRED (small): the date filters below, against migration 1200.
--
-- WHY: the owner found Helen's numbers disagreeing between screens. The staff
-- briefing said "4 of 7 days", the family draft "5 days", and the Check-Ins tab
-- showed the missed days one day early. The tab was a browser bug, fixed in the
-- app: date-only values were read as UTC midnight. The two drafts disagreed
-- because they used different windows:
--   briefing      check_in_date between today-6 and today            (7 days)
--   family update check_in_date >= (now() - 7 days)::date             (8 days)
--                 other records since now() - 7 days (a rolling 168 hours)
-- Now everything uses the same window: the 7 facility days from today-6 to
-- today, in the organization's time zone. This covers the family update, the
-- briefing and the pattern rules. Only the date filters change: the same tables,
-- fields, categories and note rules (reviews 10, 12 and 15) apply.
-- Appointments still look 14 days ahead.

-- ─── Pattern rules ───
create or replace function private.care_flags(p_patient_id uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_org     uuid;
  v_tz      text;
  v_today   date;
  v_t       jsonb;
  v_flags   jsonb := '[]'::jsonb;
  v_ids     uuid[];
  v_n       integer;
  v_this    numeric;
  v_last    numeric;
  v_n_this  integer;
  v_n_last  integer;
  v_t_min   integer;
begin
  select pt.org_id, o.timezone into v_org, v_tz
    from public.patients pt join public.organizations o on o.id = pt.org_id
   where pt.id = p_patient_id;
  if v_org is null then
    return '[]'::jsonb;
  end if;
  v_today := (p_now at time zone v_tz)::date;
  v_t := '{"missed_check_ins":2,"help_requests":2,"medication_not_taken":2,"meals_skipped":3,"low_mood":3,"later_check_in_minutes":60}'::jsonb
         || coalesce((select rc.insight_thresholds from public.rule_configs rc where rc.org_id = v_org and rc.is_active limit 1), '{}'::jsonb);

  -- Missed check-ins.
  select coalesce(array_agg(c.id order by c.check_in_date), '{}') into v_ids
    from public.check_ins c
   where c.patient_id = p_patient_id and c.status = 'missed'
     and c.check_in_date between v_today - 6 and v_today;
  v_n := cardinality(v_ids);
  if v_n >= (v_t ->> 'missed_check_ins')::int then
    v_flags := v_flags || jsonb_build_object('code', 'missed_check_ins', 'count', v_n,
      'label', v_n || ' missed check-ins in the last 7 days', 'source_ids', to_jsonb(v_ids));
  end if;

  -- Help requests (every "I need help" creates a help alert).
  select coalesce(array_agg(a.id order by a.created_at), '{}') into v_ids
    from public.alerts a
   where a.patient_id = p_patient_id and a.alert_type = 'help'
     and (a.created_at at time zone v_tz)::date between v_today - 6 and v_today and a.created_at <= p_now;
  v_n := cardinality(v_ids);
  if v_n >= (v_t ->> 'help_requests')::int then
    v_flags := v_flags || jsonb_build_object('code', 'help_requests', 'count', v_n,
      'label', v_n || ' help requests in the last 7 days', 'source_ids', to_jsonb(v_ids));
  end if;

  -- Medicine refused or missed.
  select coalesce(array_agg(e.id order by e.observed_at), '{}') into v_ids
    from public.care_status_entries e
   where e.patient_id = p_patient_id and e.kind = 'medication' and e.value in ('refused', 'missed')
     and (e.observed_at at time zone v_tz)::date between v_today - 6 and v_today and e.observed_at <= p_now;
  v_n := cardinality(v_ids);
  if v_n >= (v_t ->> 'medication_not_taken')::int then
    v_flags := v_flags || jsonb_build_object('code', 'medication_not_taken', 'count', v_n,
      'label', 'Medicine refused or missed ' || v_n || ' times in the last 7 days', 'source_ids', to_jsonb(v_ids));
  end if;

  -- Meals skipped.
  select coalesce(array_agg(e.id order by e.observed_at), '{}') into v_ids
    from public.care_status_entries e
   where e.patient_id = p_patient_id and e.kind = 'meal' and e.value = 'skipped'
     and (e.observed_at at time zone v_tz)::date between v_today - 6 and v_today and e.observed_at <= p_now;
  v_n := cardinality(v_ids);
  if v_n >= (v_t ->> 'meals_skipped')::int then
    v_flags := v_flags || jsonb_build_object('code', 'meals_skipped', 'count', v_n,
      'label', v_n || ' meals skipped in the last 7 days', 'source_ids', to_jsonb(v_ids));
  end if;

  -- Low mood ("not great" at check-in).
  select coalesce(array_agg(c.id order by c.check_in_date), '{}') into v_ids
    from public.check_ins c
   where c.patient_id = p_patient_id and c.mood = 'not_great'
     and c.check_in_date between v_today - 6 and v_today;
  v_n := cardinality(v_ids);
  if v_n >= (v_t ->> 'low_mood')::int then
    v_flags := v_flags || jsonb_build_object('code', 'low_mood', 'count', v_n,
      'label', 'Said they feel "not great" on ' || v_n || ' days in the last 7 days', 'source_ids', to_jsonb(v_ids));
  end if;

  -- Check-ins getting later: average on-time check-in time this week vs last week.
  -- Needs at least 3 on-time check-ins in each week; late (after-missed) ones are excluded.
  select avg(extract(epoch from (c.submitted_at at time zone v_tz)::time) / 60)
           filter (where c.check_in_date between v_today - 6 and v_today),
         avg(extract(epoch from (c.submitted_at at time zone v_tz)::time) / 60)
           filter (where c.check_in_date between v_today - 13 and v_today - 7),
         count(*) filter (where c.check_in_date between v_today - 6 and v_today),
         count(*) filter (where c.check_in_date between v_today - 13 and v_today - 7),
         coalesce(array_agg(c.id order by c.check_in_date), '{}')
    into v_this, v_last, v_n_this, v_n_last, v_ids
    from public.check_ins c
   where c.patient_id = p_patient_id and c.status in ('completed', 'needs_help') and not c.late
     and c.submitted_at is not null and c.check_in_date between v_today - 13 and v_today;
  v_t_min := (v_t ->> 'later_check_in_minutes')::int;
  if v_n_this >= 3 and v_n_last >= 3 and v_this - v_last >= v_t_min then
    v_flags := v_flags || jsonb_build_object('code', 'later_check_ins', 'count', round(v_this - v_last)::int,
      'label', 'Checking in about ' || round(v_this - v_last)::int || ' minutes later than the week before',
      'source_ids', to_jsonb(v_ids));
  end if;

  return v_flags;
end;
$$;

-- ─── Input records ───
create or replace function private.briefing_records(p_patient_id uuid, p_link_id uuid default null)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_tz      text;
  v_today   date;
  v_cats    public.sharing_category[];
  v_records jsonb := '[]'::jsonb;
begin
  select o.timezone into v_tz
    from public.patients pt join public.organizations o on o.id = pt.org_id
   where pt.id = p_patient_id;
  if v_tz is null then
    return '[]'::jsonb;        -- the caller may not see this resident
  end if;
  v_today := (now() at time zone v_tz)::date;

  if p_link_id is not null then
    -- ── Family update ─────────────────────────────────────────────────────
    select fl.categories into v_cats
      from public.family_links fl where fl.id = p_link_id and fl.patient_id = p_patient_id;
    if v_cats is null then
      return '[]'::jsonb;
    end if;
    if 'check_in' = any (v_cats) then
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', c.id, 'type', 'check_in', 'date', c.check_in_date,
                 'status', c.status, 'mood', c.mood, 'late', c.late) order by c.check_in_date)
        from public.check_ins c
        where c.patient_id = p_patient_id and c.check_in_date between v_today - 6 and v_today), '[]'::jsonb);
    end if;
    if 'care_status' = any (v_cats) then
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', e.id, 'type', e.kind,
                 'date', (e.observed_at at time zone v_tz)::date, 'value', e.value, 'meal', e.meal_slot)
               order by e.observed_at)
        from public.care_status_entries e
        where e.patient_id = p_patient_id and (e.observed_at at time zone v_tz)::date between v_today - 6 and v_today), '[]'::jsonb);
    end if;
    if 'alerts' = any (v_cats) then
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', a.id, 'type', 'alert',
                 'date', (a.created_at at time zone v_tz)::date, 'kind', a.alert_type, 'status', a.status)
               order by a.created_at)
        from public.alerts a
        where a.patient_id = p_patient_id and (a.created_at at time zone v_tz)::date between v_today - 6 and v_today), '[]'::jsonb);
    end if;
    if 'appointments' = any (v_cats) then
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', ap.id, 'type', 'appointment',
                 'date', (ap.starts_at at time zone v_tz)::date, 'title', ap.title) order by ap.starts_at)
        from public.appointments ap
        where ap.patient_id = p_patient_id and ap.status = 'scheduled'
          and (ap.starts_at at time zone v_tz)::date >= v_today - 6 and ap.starts_at < now() + interval '14 days'), '[]'::jsonb);
    end if;
    if 'notes' = any (v_cats) then
      -- family_visible ONLY. private, caretaker_only and patient_visible notes are never sent.
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', n.id, 'type', 'note',
                 'date', (n.created_at at time zone v_tz)::date, 'text', n.body) order by n.created_at)
        from public.notes n
        where n.patient_id = p_patient_id and n.visibility = 'family_visible' and (n.created_at at time zone v_tz)::date between v_today - 6 and v_today), '[]'::jsonb);
    end if;
    return v_records;
  end if;

  -- ── Staff briefing: the last 7 days (today and the 6 days before) ──────
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'type', 'check_in', 'date', c.check_in_date,
             'status', c.status, 'mood', c.mood, 'late', c.late,
             'time', to_char(c.submitted_at at time zone v_tz, 'HH24:MI')) order by c.check_in_date)
    from public.check_ins c
    where c.patient_id = p_patient_id and c.check_in_date between v_today - 6 and v_today), '[]'::jsonb);
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'type', e.kind,
             'date', (e.observed_at at time zone v_tz)::date, 'value', e.value, 'meal', e.meal_slot)
           order by e.observed_at)
    from public.care_status_entries e
    where e.patient_id = p_patient_id and (e.observed_at at time zone v_tz)::date between v_today - 6 and v_today), '[]'::jsonb);
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'type', 'alert',
             'date', (a.created_at at time zone v_tz)::date, 'kind', a.alert_type, 'severity', a.severity,
             'status', a.status, 'escalated', a.escalated_at is not null) order by a.created_at)
    from public.alerts a
    where a.patient_id = p_patient_id and (a.created_at at time zone v_tz)::date between v_today - 6 and v_today), '[]'::jsonb);
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', ap.id, 'type', 'appointment',
             'date', (ap.starts_at at time zone v_tz)::date, 'title', ap.title) order by ap.starts_at)
    from public.appointments ap
    where ap.patient_id = p_patient_id and ap.status = 'scheduled'
      and (ap.starts_at at time zone v_tz)::date >= v_today - 6 and ap.starts_at < now() + interval '14 days'), '[]'::jsonb);
  -- Notes the caller may read, except private ones (a briefing is a stored record;
  -- a private note stays with its author's own screen).
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'type', 'note',
             'date', (n.created_at at time zone v_tz)::date, 'visibility', n.visibility, 'text', n.body)
           order by n.created_at)
    from public.notes n
    where n.patient_id = p_patient_id and n.visibility <> 'private' and (n.created_at at time zone v_tz)::date between v_today - 6 and v_today), '[]'::jsonb);
  return v_records;
end;
$$;

-- ─── Input payload: period_from matches the window ───
create or replace function public.ai_draft_input(p_draft_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_d       public.ai_drafts;
  v_first   text;
  v_tz      text;
  v_today   date;
  v_rel     text;
  v_records jsonb;
  v_ids     uuid[];
  v_flags   jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;
  v_d := private.own_pending_draft(p_draft_id);
  if v_d.id is null then
    return jsonb_build_object('error', 'INVALID_STATE');
  end if;
  select pt.first_name, o.timezone into v_first, v_tz
    from public.patients pt join public.organizations o on o.id = pt.org_id
   where pt.id = v_d.patient_id;                                          -- RLS applies
  if v_first is null then
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  v_today := (now() at time zone v_tz)::date;

  v_records := private.briefing_records(v_d.patient_id,
                 case when v_d.purpose = 'family_update' then v_d.family_link_id end);

  if v_d.purpose = 'family_update' then
    select fl.relationship into v_rel from public.family_links fl where fl.id = v_d.family_link_id;
    return jsonb_build_object(
      'resident_first_name', v_first,
      'recipient_relationship', coalesce(v_rel, 'family member'),
      'period_from', v_today - 6,
      'period_to', v_today,
      'records', v_records);
  end if;

  -- Briefing: the fixed-rule flags, keeping only source ids that are in the input,
  -- so every flag the model sees can be checked against what it was given.
  select coalesce(array_agg((r ->> 'id')::uuid), '{}') into v_ids from jsonb_array_elements(v_records) r;
  select coalesce(jsonb_agg(jsonb_build_object('code', f ->> 'code', 'label', f ->> 'label',
           'source_ids', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements_text(f -> 'source_ids') x
                          where x::uuid = any (v_ids)))), '[]'::jsonb)
    into v_flags
    from jsonb_array_elements(private.care_flags(v_d.patient_id)) f;

  return jsonb_build_object(
    'resident_first_name', v_first,
    'period_from', v_today - 6,
    'period_to', v_today,
    'flags', v_flags,
    'records', v_records);
end;
$$;

