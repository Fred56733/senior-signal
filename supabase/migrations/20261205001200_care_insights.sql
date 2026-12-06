-- Senior Signal — AI Care Insights for staff (scope change 2026-12-05, see docs/BUILD-LOG.md).
-- REVIEW REQUIRED: like 0900, the developer must review the input filter
-- (start_care_summary, section "Input filter") and the pattern rules
-- (private.care_flags) line by line.
--
-- Two parts:
--   1. Pattern flags  — fixed rules in SQL (private.care_flags). No AI. Each flag
--                       lists the ids of the records it is based on.
--   2. Care summary   — an AI draft (ai_drafts.purpose = 'care_summary') with the
--                       same controls as the family update:
--        start_care_summary          a signed-in staff member asks. Assembles the
--                                    filtered input, stores the exact payload.
--        record_care_summary_output  service role only. Source check + content
--                                    screen; one regeneration, then needs_manual.
--        fail_care_summary           service role only. AI down / slow → needs_manual.
--        review_care_summary         a signed-in human marks it "looks right" or
--                                    flags it as wrong (reason required).
--        get_care_insights           logged read for one resident.
--        get_care_insights_overview  every resident the caller may see, with flags.
--
-- Who: the assigned caretaker, an admin of the organization, or a nurse of the
-- organization — the same people who can already read these records today.
-- Input: only records all of them can already read: check-ins, care status
-- entries (meals, medicine given/refused/missed, sign-outs) and help/medicine
-- alerts. No notes of any kind, no free text, no medicine names, no staff names.
-- A care summary is never shared outside staff (constraint below) and never
-- counts towards the family-update stop rule (apply_stop_rule below).

-- ─── Guard rails on the table ───────────────────────────────────────────────

alter table public.ai_drafts add constraint ai_drafts_care_summary_staff_only check (
  purpose <> 'care_summary' or (recipient_id is null and family_link_id is null and published_at is null));

-- Pattern thresholds live in the versioned rule config (NFR-11), like the other rules.
alter table public.rule_configs add column insight_thresholds jsonb not null default
  '{"missed_check_ins":2,"help_requests":2,"medication_not_taken":2,"meals_skipped":3,"low_mood":3,"later_check_in_minutes":60}'::jsonb;

create function private.can_see_insights(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_care_staff(pid) or private.is_nurse_for(pid)
$$;

-- ─── 1. Pattern flags (fixed rules, no AI) ──────────────────────────────────
-- "This week" = the last 7 days including today (organization's time zone);
-- "last week" = the 7 days before that.

create function private.care_flags(p_patient_id uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer set search_path = ''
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
         || coalesce((private.active_rules(v_org)).insight_thresholds, '{}'::jsonb);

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
     and a.created_at > p_now - interval '7 days' and a.created_at <= p_now;
  v_n := cardinality(v_ids);
  if v_n >= (v_t ->> 'help_requests')::int then
    v_flags := v_flags || jsonb_build_object('code', 'help_requests', 'count', v_n,
      'label', v_n || ' help requests in the last 7 days', 'source_ids', to_jsonb(v_ids));
  end if;

  -- Medicine refused or missed.
  select coalesce(array_agg(e.id order by e.observed_at), '{}') into v_ids
    from public.care_status_entries e
   where e.patient_id = p_patient_id and e.kind = 'medication' and e.value in ('refused', 'missed')
     and e.observed_at > p_now - interval '7 days' and e.observed_at <= p_now;
  v_n := cardinality(v_ids);
  if v_n >= (v_t ->> 'medication_not_taken')::int then
    v_flags := v_flags || jsonb_build_object('code', 'medication_not_taken', 'count', v_n,
      'label', 'Medicine refused or missed ' || v_n || ' times in the last 7 days', 'source_ids', to_jsonb(v_ids));
  end if;

  -- Meals skipped.
  select coalesce(array_agg(e.id order by e.observed_at), '{}') into v_ids
    from public.care_status_entries e
   where e.patient_id = p_patient_id and e.kind = 'meal' and e.value = 'skipped'
     and e.observed_at > p_now - interval '7 days' and e.observed_at <= p_now;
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

-- ─── Source check (shared logic, same rules as the family update) ───────────

create function private.statement_source_problems(p_statements jsonb, p_ids uuid[])
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_problems jsonb := '[]'::jsonb;
  s          jsonb;
  v_src      text;
begin
  if jsonb_typeof(p_statements) is distinct from 'array' or jsonb_array_length(p_statements) = 0 then
    return jsonb_build_array(jsonb_build_object('problem', 'no_statements'));
  end if;
  for s in select * from jsonb_array_elements(p_statements) loop
    if length(trim(coalesce(s ->> 'text', ''))) = 0 then
      v_problems := v_problems || jsonb_build_object('problem', 'empty_statement');
    elsif jsonb_typeof(s -> 'source_ids') is distinct from 'array' or jsonb_array_length(s -> 'source_ids') = 0 then
      v_problems := v_problems || jsonb_build_object('problem', 'no_source', 'text', s ->> 'text');
    else
      for v_src in select jsonb_array_elements_text(s -> 'source_ids') loop
        if v_src !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           or not (v_src::uuid = any (p_ids)) then
          v_problems := v_problems || jsonb_build_object('problem', 'unknown_source', 'text', s ->> 'text', 'id', v_src);
        end if;
      end loop;
    end if;
  end loop;
  return v_problems;
end;
$$;

-- ─── 2a. start_care_summary: authorization + INPUT FILTER ───────────────────

create function public.start_care_summary(p_patient_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_patient public.patients;
  v_tz      text;
  v_today   date;
  v_since   timestamptz := now() - interval '14 days';
  v_records jsonb := '[]'::jsonb;
  v_flags   jsonb;
  v_payload jsonb;
  v_ids     uuid[];
  v_draft   uuid;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;
  if not private.can_see_insights(p_patient_id) then
    perform private.log_denied('access.denied', 'ai_draft', null, p_patient_id,
      jsonb_build_object('via', 'start_care_summary', 'code', 'NOT_ALLOWED'));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  select * into v_patient from public.patients where id = p_patient_id;
  select timezone into v_tz from public.organizations where id = v_patient.org_id;
  v_today := (now() at time zone v_tz)::date;

  -- One at a time per resident. A request stuck for over 3 minutes (the
  -- pipeline gives up after 2 x 30 s) is closed so it cannot block forever.
  update public.ai_drafts set status = 'needs_manual', reason = 'AI did not answer in time'
   where patient_id = p_patient_id and purpose = 'care_summary' and status = 'requested'
     and created_at < now() - interval '3 minutes';
  if exists (select 1 from public.ai_drafts
             where patient_id = p_patient_id and purpose = 'care_summary' and status = 'requested') then
    return jsonb_build_object('error', 'DRAFT_IN_PROGRESS');
  end if;

  -- ── Input filter ────────────────────────────────────────────────────────
  -- Last 14 days only (this week + the week before, for comparison). Each
  -- record carries its id so the model can cite it (source check).
  -- NOT sent: notes of any visibility, check-in free text, alert titles and
  -- messages, medicine names and doses, staff names, care info, appointments.
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'type', 'check_in', 'date', c.check_in_date,
             'status', c.status, 'mood', c.mood, 'late', c.late,
             'time', to_char(c.submitted_at at time zone v_tz, 'HH24:MI')) order by c.check_in_date)
    from public.check_ins c
    where c.patient_id = p_patient_id and c.check_in_date between v_today - 13 and v_today), '[]'::jsonb);
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'type', e.kind,
             'date', (e.observed_at at time zone v_tz)::date, 'value', e.value, 'meal', e.meal_slot)
           order by e.observed_at)
    from public.care_status_entries e
    where e.patient_id = p_patient_id and e.observed_at >= v_since), '[]'::jsonb);
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'type', 'alert',
             'date', (a.created_at at time zone v_tz)::date, 'kind', a.alert_type, 'status', a.status)
           order by a.created_at)
    from public.alerts a
    where a.patient_id = p_patient_id and a.alert_type in ('help', 'medication') and a.created_at >= v_since), '[]'::jsonb);

  select coalesce(array_agg((r ->> 'id')::uuid), '{}') into v_ids from jsonb_array_elements(v_records) r;

  -- Flags are computed from the same tables; keep only source ids that were
  -- actually sent, so every flag the model sees can be checked against the input.
  select coalesce(jsonb_agg(jsonb_build_object('code', f ->> 'code', 'label', f ->> 'label',
           'source_ids', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements_text(f -> 'source_ids') x
                          where x::uuid = any (v_ids)))), '[]'::jsonb)
    into v_flags
    from jsonb_array_elements(private.care_flags(p_patient_id)) f;

  v_payload := jsonb_build_object(
    'resident_first_name', v_patient.first_name,
    'period_from', v_today - 13,
    'period_to', v_today,
    'flags', v_flags,
    'records', v_records);

  insert into public.ai_drafts
    (patient_id, purpose, status, input_record_ids, input_payload, prompt_version, created_by)
  values
    (p_patient_id, 'care_summary', 'requested', v_ids, v_payload, 'care-summary-v1', v_uid)
  returning id into v_draft;

  perform private.audit(v_patient.org_id, 'ai_draft.requested', 'ai_draft', v_draft, p_patient_id,
    null, jsonb_build_object('status', 'requested', 'purpose', 'care_summary', 'input_record_ids', to_jsonb(v_ids)));

  return jsonb_build_object('draft_id', v_draft, 'prompt_version', 'care-summary-v1', 'input', v_payload);
end;
$$;

-- ─── 2b. record_care_summary_output (service role) ──────────────────────────

create function public.record_care_summary_output(
  p_draft_id      uuid,
  p_statements    jsonb,        -- [{ "text": "...", "source_ids": ["uuid", ...] }, ...]
  p_model_version text,
  p_attempt       integer
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_d        public.ai_drafts;
  v_org      uuid;
  v_problems jsonb;
  v_text     text;
  v_checks   jsonb;
begin
  select * into v_d from public.ai_drafts where id = p_draft_id for update;
  if not found or v_d.purpose <> 'care_summary' or v_d.status <> 'requested' then
    return jsonb_build_object('error', 'INVALID_STATE');
  end if;
  select org_id into v_org from public.patients where id = v_d.patient_id;
  update public.ai_drafts set attempt_count = p_attempt, model_version = p_model_version where id = v_d.id;

  -- Source check: every statement cites at least one record that was sent.
  v_problems := private.statement_source_problems(p_statements, v_d.input_record_ids);
  if jsonb_array_length(v_problems) > 0 then
    if p_attempt < 2 then
      return jsonb_build_object('result', 'regenerate', 'problems', v_problems);
    end if;
    update public.ai_drafts set status = 'needs_manual', statements = p_statements,
      checks = jsonb_build_object('source_ok', false, 'source_problems', v_problems),
      reason = 'Source check failed after regeneration'
    where id = v_d.id;
    perform private.audit(v_org, 'ai_draft.needs_manual', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'needs_manual'),
      jsonb_build_object('purpose', 'care_summary', 'reason', 'source_check', 'attempts', p_attempt));
    return jsonb_build_object('result', 'needs_manual', 'problems', v_problems);
  end if;

  -- Content screen: the same rules as family updates (no diagnosis, no medicine
  -- or treatment advice, no capacity judgments, no alarming words, short and plain).
  select string_agg(trim(x ->> 'text'), ' ') into v_text from jsonb_array_elements(p_statements) x;
  v_checks := private.screen_text(v_org, v_text) || jsonb_build_object('source_ok', true);
  if not (v_checks ->> 'passes')::boolean then
    if p_attempt < 2 then
      return jsonb_build_object('result', 'regenerate', 'problems', jsonb_build_array(jsonb_build_object(
        'problem', 'content_screen',
        'categories', (select coalesce(jsonb_agg(distinct h ->> 'category'), '[]'::jsonb)
                         from jsonb_array_elements(v_checks -> 'prohibited_hits') h),
        'too_long', v_checks -> 'too_long', 'too_hard', v_checks -> 'too_hard')));
    end if;
    -- Kept for audit; the app never shows text that failed the screen.
    update public.ai_drafts set status = 'needs_manual', statements = p_statements, checks = v_checks,
      reason = 'Blocked by the content screen'
    where id = v_d.id;
    perform private.audit(v_org, 'ai_draft.blocked', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'needs_manual'),
      jsonb_build_object('purpose', 'care_summary', 'reason', 'content_screen', 'attempts', p_attempt));
    return jsonb_build_object('result', 'needs_manual', 'checks', v_checks);
  end if;

  update public.ai_drafts set status = 'pending_review', text = v_text, original_text = v_text,
    statements = p_statements, checks = v_checks
  where id = v_d.id;
  perform private.audit(v_org, 'ai_draft.generated', 'ai_draft', v_d.id, v_d.patient_id,
    jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'pending_review'),
    jsonb_build_object('purpose', 'care_summary', 'model_version', p_model_version, 'attempts', p_attempt));
  return jsonb_build_object('result', 'pending_review', 'checks', v_checks);
end;
$$;

-- ─── 2c. fail_care_summary (service role): AI down or too slow ──────────────

create function public.fail_care_summary(p_draft_id uuid, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_d   public.ai_drafts;
  v_org uuid;
begin
  select * into v_d from public.ai_drafts where id = p_draft_id for update;
  if not found or v_d.purpose <> 'care_summary' or v_d.status <> 'requested' then
    return jsonb_build_object('error', 'INVALID_STATE');
  end if;
  update public.ai_drafts set status = 'needs_manual', reason = left(coalesce(p_reason, 'AI unavailable'), 300)
  where id = v_d.id returning * into v_d;
  select org_id into v_org from public.patients where id = v_d.patient_id;
  perform private.audit(v_org, 'ai_draft.needs_manual', 'ai_draft', v_d.id, v_d.patient_id,
    jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'needs_manual'),
    jsonb_build_object('purpose', 'care_summary', 'reason', v_d.reason));
  return jsonb_build_object('result', 'needs_manual');
end;
$$;

-- ─── 2d. review_care_summary (human only) ───────────────────────────────────

create function public.review_care_summary(
  p_draft_id uuid,
  p_action   text,              -- 'confirm' (looks right) | 'flag' (wrong)
  p_reason   text default null  -- flag: required
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_d   public.ai_drafts;
  v_org uuid;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;
  select * into v_d from public.ai_drafts where id = p_draft_id and purpose = 'care_summary' for update;
  if not found or not private.can_see_insights(v_d.patient_id) then
    perform private.log_denied('access.denied', 'ai_draft', p_draft_id, v_d.patient_id,
      jsonb_build_object('via', 'review_care_summary', 'code', 'NOT_ALLOWED', 'action', p_action));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  if v_d.status <> 'pending_review' then
    return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_d.status);
  end if;
  select org_id into v_org from public.patients where id = v_d.patient_id;

  if p_action = 'confirm' then
    update public.ai_drafts set status = 'approved', reviewer_id = v_uid, reviewed_at = now() where id = v_d.id;
    perform private.audit(v_org, 'ai_draft.confirmed', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('status', v_d.status), jsonb_build_object('status', 'approved'),
      jsonb_build_object('purpose', 'care_summary'));
    return jsonb_build_object('id', v_d.id, 'status', 'approved');
  elsif p_action = 'flag' then
    if length(trim(coalesce(p_reason, ''))) = 0 then
      return jsonb_build_object('error', 'REASON_REQUIRED');
    end if;
    update public.ai_drafts set status = 'rejected', reason = trim(p_reason), reviewer_id = v_uid, reviewed_at = now()
    where id = v_d.id;
    perform private.audit(v_org, 'ai_draft.flagged', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('status', v_d.status), jsonb_build_object('status', 'rejected'),
      jsonb_build_object('purpose', 'care_summary', 'reason', trim(p_reason)));
    return jsonb_build_object('id', v_d.id, 'status', 'rejected');
  end if;
  return jsonb_build_object('error', 'INVALID_ACTION');
end;
$$;

-- ─── 2e. Reads ──────────────────────────────────────────────────────────────

-- The latest care summary for display. Statements are returned only when the
-- text passed both checks; a blocked or failed summary returns its reason and
-- the problem categories, never the text.
create function private.care_summary_view(p_patient_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when d.id is null then null else jsonb_build_object(
      'id', d.id, 'status', d.status, 'created_at', d.created_at, 'model_version', d.model_version,
      'reviewer_id', d.reviewer_id, 'reviewed_at', d.reviewed_at,
      'reason', case when d.status in ('needs_manual', 'rejected') then d.reason end,
      'statements', case when d.status in ('pending_review', 'approved', 'rejected') then d.statements else '[]'::jsonb end,
      'problem_categories', case when d.status = 'needs_manual' then
          (select coalesce(jsonb_agg(distinct h ->> 'category'), '[]'::jsonb)
             from jsonb_array_elements(coalesce(d.checks -> 'prohibited_hits', '[]'::jsonb)) h) end,
      'records', case when d.status in ('pending_review', 'approved', 'rejected')
                      then coalesce(d.input_payload -> 'records', '[]'::jsonb) else '[]'::jsonb end)
    end
  from (select 1) one
  left join lateral (
    select * from public.ai_drafts x
     where x.patient_id = p_patient_id and x.purpose = 'care_summary'
     order by x.created_at desc limit 1) d on true
$$;

create function public.get_care_insights(p_patient_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_patient public.patients;
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;
  if not private.can_see_insights(p_patient_id) then
    perform private.log_denied('access.denied', 'patient', p_patient_id, p_patient_id,
      jsonb_build_object('via', 'get_care_insights', 'code', 'NOT_IN_SCOPE'));
    return jsonb_build_object('error', 'NOT_IN_SCOPE');
  end if;
  select * into v_patient from public.patients where id = p_patient_id;
  return jsonb_build_object(
    'patient_id', v_patient.id, 'first_name', v_patient.first_name, 'last_name', v_patient.last_name,
    'flags', private.care_flags(p_patient_id),
    'summary', private.care_summary_view(p_patient_id));
end;
$$;

-- Everyone the caller may see, residents with the most flags first.
create function public.get_care_insights_overview()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;
  return coalesce((
    select jsonb_agg(r order by jsonb_array_length(r -> 'flags') desc, r ->> 'last_name', r ->> 'first_name')
    from (
      select jsonb_build_object(
               'patient_id', p.id, 'first_name', p.first_name, 'last_name', p.last_name,
               'flags', private.care_flags(p.id),
               'summary', private.care_summary_view(p.id)) r
      from public.patients p
      where p.org_id = private.my_org() and p.active and private.can_see_insights(p.id)
    ) s), '[]'::jsonb);
end;
$$;

-- ─── Family-update stop rule counts family updates only ─────────────────────
-- Copied from 1100 unchanged except the line marked "1200": staff feedback on
-- care summaries must not pause (or un-pause) family updates.

create or replace function private.apply_stop_rule(p_org uuid)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_rules public.rule_configs := private.active_rules(p_org);
  v_total integer;
  v_rej   integer;
begin
  select count(*) filter (where d.status in ('approved', 'rejected') or d.auto_blocked),
         count(*) filter (where d.status = 'rejected' or d.auto_blocked)
    into v_total, v_rej
    from public.ai_drafts d join public.patients p on p.id = d.patient_id
   where p.org_id = p_org and coalesce(d.reviewed_at, d.created_at) >= now() - interval '7 days'
     and d.purpose = 'family_update';   -- 1200
  if v_rules.id is null or not v_rules.drafting_enabled or v_total < 5
     or v_rej::numeric / v_total <= v_rules.rejection_rate_threshold then
    return false;
  end if;
  update public.rule_configs set drafting_enabled = false where id = v_rules.id;
  insert into public.alerts (org_id, alert_type, severity, title, message, owner_role, dedupe_key)
  values (p_org, 'custom', 'high', 'AI family updates paused',
          v_rej || ' of ' || v_total || ' drafts were rejected or blocked in the last 7 days (limit '
            || round(v_rules.rejection_rate_threshold * 100) || '%). Review the drafts, then turn drafting back on.',
          'admin', 'drafting_paused:' || p_org || ':' || to_char(now(), 'IYYY-IW'))
  on conflict (dedupe_key) do nothing;
  perform private.audit(p_org, 'ai.drafting_paused', 'rule_config', v_rules.id, null,
    jsonb_build_object('drafting_enabled', true), jsonb_build_object('drafting_enabled', false),
    jsonb_build_object('rejected_or_blocked', v_rej, 'decided', v_total));
  return true;
end;
$$;

-- ─── Grants ─────────────────────────────────────────────────────────────────

revoke all on function
  private.can_see_insights(uuid), private.care_flags(uuid, timestamptz),
  private.statement_source_problems(jsonb, uuid[]), private.care_summary_view(uuid),
  private.apply_stop_rule(uuid)
from public, anon, authenticated;

revoke all on function
  public.start_care_summary(uuid),
  public.record_care_summary_output(uuid, jsonb, text, integer),
  public.fail_care_summary(uuid, text),
  public.review_care_summary(uuid, text, text),
  public.get_care_insights(uuid),
  public.get_care_insights_overview()
from public, anon, authenticated;

grant execute on function
  public.start_care_summary(uuid),
  public.review_care_summary(uuid, text, text),
  public.get_care_insights(uuid),
  public.get_care_insights_overview()
to authenticated;

-- Only the server-side pipeline (service role key, Edge Function secret) may record model output.
grant execute on function
  public.record_care_summary_output(uuid, jsonb, text, integer),
  public.fail_care_summary(uuid, text)
to service_role;
