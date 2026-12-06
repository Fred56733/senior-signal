-- Senior Signal — AI Care Briefing (scope change 2026-12-05, reworked 2026-12-06
-- to the owner's spec "7. AI Care Briefing"; see docs/BUILD-LOG.md).
-- REVIEW REQUIRED: the developer must review the input filter (private.briefing_records),
-- the input check (set_ai_draft_input), the pattern rules (private.care_flags) and the
-- briefing screen (record_care_summary_output) line by line.
--
-- Purpose: save caretakers time by turning scattered records into a short,
-- verifiable briefing, and let them turn it into a family update they review.
-- Code decides what matters (fixed pattern rules); the AI only writes words.
-- The app works fully without the AI (plain records and patterns are always shown).
--
-- One pipeline for both AI drafts (Edge Function `ai-draft`):
--   1. start_care_summary / start_family_update   as the signed-in user: who may ask.
--                                                 Creates the draft; reads no records.
--   2. ai_draft_input                             as the signed-in user, SECURITY INVOKER:
--                                                 the last 7 days of records, read through
--                                                 the caller's own RLS. Family drafts: only
--                                                 the categories the resident approved for
--                                                 that recipient; Family-visible notes only.
--   3. set_ai_draft_input                         service role only: checks every record id
--                                                 (right resident, right type, in the window,
--                                                 allowed note visibility / category) and
--                                                 stores the exact input.
--   4. record_*_output                            service role only: source check (one
--                                                 regeneration, then needs_manual) and the
--                                                 prohibited-content screen.
--   5. fail_*                                     service role only: AI down or > 30 s.
--
-- Briefing differences from a family update (owner's decisions, 2026-12-06):
--   • A sentence with prohibited content is held back: staff see its label
--     ("Held back: medicine or dose advice"), never its text. The rest is shown.
--   • A briefing is visible only to the person who asked for it, because it was
--     built from what that person may see, and only through care_summary_view
--     (no direct read of the row, which keeps held-back text for audit).
--   • Nurses get briefings built from what they may see (no notes, no appointments,
--     medicine and help alerts only).
--   • A briefing is never shared outside staff (constraint below) and never counts
--     towards the family-update stop rule.
--   • "Turn it into a family update" starts a NEW family draft from the records the
--     resident approved for that recipient. The briefing text is never reused.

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


-- "Turn the briefing into a family update": which briefing a family draft came from.
-- Traceability only; the family draft never reads the briefing's text.
alter table public.ai_drafts add column based_on_draft_id uuid references public.ai_drafts (id);

-- Who reads a draft row directly. Family updates: care staff, as before (0900).
-- Briefings: nobody. The row keeps the full text of held-back sentences for
-- audit, so briefings are read only through care_summary_view, which returns the
-- asker's own briefing with held-back sentences as labels.
drop policy ai_drafts_select on public.ai_drafts;
create policy ai_drafts_select on public.ai_drafts for select to authenticated
  using (purpose = 'family_update' and private.is_care_staff(patient_id));

-- The caller's own draft while it waits for its input (used by ai_draft_input).
create function private.own_pending_draft(p_draft_id uuid)
returns public.ai_drafts
language sql stable security definer set search_path = ''
as $$
  select * from public.ai_drafts
   where id = p_draft_id and created_by = auth.uid() and status = 'requested' and input_payload is null
$$;

-- ─── 1. Pattern flags (fixed rules, no AI) ──────────────────────────────────
-- "This week" = the last 7 days including today (organization's time zone);
-- "last week" = the 7 days before that.
-- SECURITY INVOKER (2026-12-06): runs with the caller's access rules, so a flag
-- can only be based on records the person asking may see.

create function private.care_flags(p_patient_id uuid, p_now timestamptz default now())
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

-- ─── 2. INPUT FILTER: the records an AI draft may be built from ─────────────
-- SECURITY INVOKER: every select below runs under the CALLER's RLS, so the
-- result can only contain records the person asking may already see.
-- Each record carries its id so the model can cite it (source check).
-- Never sent: staff names, surnames, alert titles and messages, medicine names
-- and doses (care-log values are fixed words such as 'refused'), private notes.
--
-- p_link_id given  → a family update for that recipient. Only the categories the
--                    resident approved for them; Family-visible notes only.
--                    Same records and fields as 0900 (developer review 10).
-- p_link_id null   → a staff briefing: the last 7 days of everything the caller
--                    may see, except private notes.

create function private.briefing_records(p_patient_id uuid, p_link_id uuid default null)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_tz      text;
  v_today   date;
  v_since   timestamptz := now() - interval '7 days';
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
        where c.patient_id = p_patient_id and c.check_in_date >= (v_since at time zone v_tz)::date), '[]'::jsonb);
    end if;
    if 'care_status' = any (v_cats) then
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', e.id, 'type', e.kind,
                 'date', (e.observed_at at time zone v_tz)::date, 'value', e.value, 'meal', e.meal_slot)
               order by e.observed_at)
        from public.care_status_entries e
        where e.patient_id = p_patient_id and e.observed_at >= v_since), '[]'::jsonb);
    end if;
    if 'alerts' = any (v_cats) then
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', a.id, 'type', 'alert',
                 'date', (a.created_at at time zone v_tz)::date, 'kind', a.alert_type, 'status', a.status)
               order by a.created_at)
        from public.alerts a
        where a.patient_id = p_patient_id and a.created_at >= v_since), '[]'::jsonb);
    end if;
    if 'appointments' = any (v_cats) then
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', ap.id, 'type', 'appointment',
                 'date', (ap.starts_at at time zone v_tz)::date, 'title', ap.title) order by ap.starts_at)
        from public.appointments ap
        where ap.patient_id = p_patient_id and ap.status = 'scheduled'
          and ap.starts_at >= v_since and ap.starts_at < now() + interval '14 days'), '[]'::jsonb);
    end if;
    if 'notes' = any (v_cats) then
      -- family_visible ONLY. private, caretaker_only and patient_visible notes are never sent.
      v_records := v_records || coalesce((
        select jsonb_agg(jsonb_build_object('id', n.id, 'type', 'note',
                 'date', (n.created_at at time zone v_tz)::date, 'text', n.body) order by n.created_at)
        from public.notes n
        where n.patient_id = p_patient_id and n.visibility = 'family_visible' and n.created_at >= v_since), '[]'::jsonb);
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
    where e.patient_id = p_patient_id and e.observed_at >= v_since), '[]'::jsonb);
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'type', 'alert',
             'date', (a.created_at at time zone v_tz)::date, 'kind', a.alert_type, 'severity', a.severity,
             'status', a.status, 'escalated', a.escalated_at is not null) order by a.created_at)
    from public.alerts a
    where a.patient_id = p_patient_id and a.created_at >= v_since), '[]'::jsonb);
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', ap.id, 'type', 'appointment',
             'date', (ap.starts_at at time zone v_tz)::date, 'title', ap.title) order by ap.starts_at)
    from public.appointments ap
    where ap.patient_id = p_patient_id and ap.status = 'scheduled'
      and ap.starts_at >= v_since and ap.starts_at < now() + interval '14 days'), '[]'::jsonb);
  -- Notes the caller may read, except private ones (a briefing is a stored record;
  -- a private note stays with its author's own screen).
  v_records := v_records || coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'type', 'note',
             'date', (n.created_at at time zone v_tz)::date, 'visibility', n.visibility, 'text', n.body)
           order by n.created_at)
    from public.notes n
    where n.patient_id = p_patient_id and n.visibility <> 'private' and n.created_at >= v_since), '[]'::jsonb);
  return v_records;
end;
$$;

-- ─── 3a. start_family_update: who may ask (replaces 0900) ───────────────────
-- Authorization is unchanged from 0900. It no longer reads any records: the
-- input is read by ai_draft_input under the caller's RLS (owner's spec, 2026-12-06).
-- p_based_on: the caller's own briefing for the same resident, if the update
-- was started from one ("turn it into a family update"). Recorded only.

drop function public.start_family_update(uuid);

create function public.start_family_update(p_link_id uuid, p_based_on uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_link    public.family_links;
  v_patient public.patients;
  v_rules   public.rule_configs;
  v_draft   uuid;
  v_version text;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_link from public.family_links where id = p_link_id;
  if not found or not private.is_care_staff(v_link.patient_id) then
    perform private.log_denied('access.denied', 'ai_draft', null, v_link.patient_id,
      jsonb_build_object('via', 'start_family_update', 'code', 'NOT_ALLOWED'));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  select * into v_patient from public.patients where id = v_link.patient_id;

  -- The recipient must currently be allowed to receive AI updates (R1, all steps).
  if v_link.status <> 'approved' or not ('ai_updates' = any (v_link.categories))
     or v_link.approved_by is distinct from private.sharing_decider(v_patient.id) then
    return jsonb_build_object('error', 'NOT_SHARED');
  end if;

  -- R6 stop rule.
  v_rules := private.active_rules(v_patient.org_id);
  if v_rules.id is not null and not v_rules.drafting_enabled then
    return jsonb_build_object('error', 'DRAFTING_PAUSED');
  end if;

  if exists (select 1 from public.ai_drafts
             where family_link_id = p_link_id and status in ('requested', 'pending_review', 'needs_manual')) then
    return jsonb_build_object('error', 'DRAFT_IN_PROGRESS');
  end if;

  if p_based_on is not null and not exists (
       select 1 from public.ai_drafts b
        where b.id = p_based_on and b.purpose = 'care_summary'
          and b.patient_id = v_patient.id and b.created_by = v_uid) then
    return jsonb_build_object('error', 'INVALID_BRIEFING');
  end if;

  v_version := coalesce(v_rules.prompt_version, 'family-update-v1');
  insert into public.ai_drafts
    (patient_id, purpose, recipient_id, family_link_id, status, prompt_version, created_by, based_on_draft_id)
  values
    (v_patient.id, 'family_update', v_link.family_user_id, v_link.id, 'requested', v_version, v_uid, p_based_on)
  returning id into v_draft;

  perform private.audit(v_patient.org_id, 'ai_draft.requested', 'ai_draft', v_draft, v_patient.id,
    null, jsonb_build_object('status', 'requested'),
    jsonb_build_object('purpose', 'family_update', 'based_on', p_based_on));

  return jsonb_build_object('draft_id', v_draft, 'prompt_version', v_version);
end;
$$;

-- ─── 3b. start_care_summary: who may ask for a briefing ─────────────────────

create function public.start_care_summary(p_patient_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_patient public.patients;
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

  -- One at a time per person and resident. A request stuck for over 3 minutes
  -- (the pipeline gives up after 2 x 30 s) is closed so it cannot block forever.
  update public.ai_drafts set status = 'needs_manual', reason = 'AI did not answer in time'
   where patient_id = p_patient_id and purpose = 'care_summary' and created_by = v_uid
     and status = 'requested' and created_at < now() - interval '3 minutes';
  if exists (select 1 from public.ai_drafts
             where patient_id = p_patient_id and purpose = 'care_summary' and created_by = v_uid
               and status = 'requested') then
    return jsonb_build_object('error', 'DRAFT_IN_PROGRESS');
  end if;

  insert into public.ai_drafts (patient_id, purpose, status, prompt_version, created_by)
  values (p_patient_id, 'care_summary', 'requested', 'care-briefing-v1', v_uid)
  returning id into v_draft;

  perform private.audit(v_patient.org_id, 'ai_draft.requested', 'ai_draft', v_draft, p_patient_id,
    null, jsonb_build_object('status', 'requested'), jsonb_build_object('purpose', 'care_summary'));

  return jsonb_build_object('draft_id', v_draft, 'prompt_version', 'care-briefing-v1');
end;
$$;

-- ─── 3c. ai_draft_input: assemble the input AS THE CALLER ───────────────────
-- SECURITY INVOKER. Only the person who started the draft, only while it is
-- waiting for its input. Returns the payload; it does not store it (only the
-- service role may, through set_ai_draft_input).

create function public.ai_draft_input(p_draft_id uuid)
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
      'period_from', ((now() - interval '7 days') at time zone v_tz)::date,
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

-- ─── 3d. set_ai_draft_input (service role): check and store the input ───────
-- Defence in depth behind the RLS read: every record must be a real record of
-- this resident, of the type it claims, inside the window, and allowed for the
-- draft's purpose (family: an approved category, Family-visible notes only;
-- briefing: no private notes). On any problem nothing is stored; the pipeline
-- then marks the draft needs_manual through fail_*.

create function public.set_ai_draft_input(p_draft_id uuid, p_payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_d        public.ai_drafts;
  v_org      uuid;
  v_tz       text;
  v_cats     public.sharing_category[];
  r          jsonb;
  v_id       uuid;
  v_type     text;
  v_ok       boolean;
  v_cat      public.sharing_category;
  v_ids      uuid[] := '{}';
  v_problems jsonb := '[]'::jsonb;
begin
  select * into v_d from public.ai_drafts where id = p_draft_id for update;
  if not found or v_d.status <> 'requested' or v_d.input_payload is not null then
    return jsonb_build_object('error', 'INVALID_STATE');
  end if;
  select pt.org_id, o.timezone into v_org, v_tz
    from public.patients pt join public.organizations o on o.id = pt.org_id where pt.id = v_d.patient_id;
  if v_d.purpose = 'family_update' then
    select categories into v_cats from public.family_links where id = v_d.family_link_id;
  end if;

  if jsonb_typeof(p_payload) is distinct from 'object' or jsonb_typeof(p_payload -> 'records') is distinct from 'array' then
    v_problems := v_problems || jsonb_build_object('problem', 'invalid_payload');
  else
    for r in select * from jsonb_array_elements(p_payload -> 'records') loop
      v_type := r ->> 'type';
      if coalesce(r ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_problems := v_problems || jsonb_build_object('problem', 'invalid_id', 'type', v_type);
        continue;
      end if;
      v_id := (r ->> 'id')::uuid;
      if v_id = any (v_ids) then
        v_problems := v_problems || jsonb_build_object('problem', 'duplicate', 'id', v_id);
        continue;
      end if;
      v_ok := case
        when v_type = 'check_in' then exists (select 1 from public.check_ins c
               where c.id = v_id and c.patient_id = v_d.patient_id
                 and c.check_in_date >= (now() at time zone v_tz)::date - 8)
        when v_type in ('meal', 'medication', 'location') then exists (select 1 from public.care_status_entries e
               where e.id = v_id and e.patient_id = v_d.patient_id and e.kind::text = v_type
                 and e.observed_at >= now() - interval '8 days')
        when v_type = 'alert' then exists (select 1 from public.alerts a
               where a.id = v_id and a.patient_id = v_d.patient_id and a.created_at >= now() - interval '8 days')
        when v_type = 'appointment' then exists (select 1 from public.appointments ap
               where ap.id = v_id and ap.patient_id = v_d.patient_id
                 and ap.starts_at >= now() - interval '8 days' and ap.starts_at < now() + interval '15 days')
        when v_type = 'note' then exists (select 1 from public.notes n
               where n.id = v_id and n.patient_id = v_d.patient_id and n.created_at >= now() - interval '8 days'
                 and case when v_d.purpose = 'family_update' then n.visibility = 'family_visible'
                          else n.visibility <> 'private' end)
        else false
      end;
      if v_ok and v_d.purpose = 'family_update' then
        v_cat := case
          when v_type = 'check_in' then 'check_in'
          when v_type in ('meal', 'medication', 'location') then 'care_status'
          when v_type = 'alert' then 'alerts'
          when v_type = 'appointment' then 'appointments'
          when v_type = 'note' then 'notes'
        end;
        v_ok := v_cat = any (coalesce(v_cats, '{}'));
      end if;
      if v_ok then
        v_ids := v_ids || v_id;
      else
        v_problems := v_problems || jsonb_build_object('problem', 'record_not_allowed', 'id', v_id, 'type', v_type);
      end if;
    end loop;
  end if;

  if jsonb_array_length(v_problems) > 0 then
    perform private.audit(v_org, 'ai_draft.input_rejected', 'ai_draft', v_d.id, v_d.patient_id,
      null, null, jsonb_build_object('purpose', v_d.purpose, 'problems', v_problems));
    return jsonb_build_object('error', 'INPUT_REJECTED', 'problems', v_problems);
  end if;

  update public.ai_drafts set input_payload = p_payload, input_record_ids = v_ids where id = v_d.id;
  perform private.audit(v_org, 'ai_draft.input_recorded', 'ai_draft', v_d.id, v_d.patient_id,
    null, null, jsonb_build_object('purpose', v_d.purpose, 'input_record_ids', to_jsonb(v_ids)));
  return jsonb_build_object('result', 'stored', 'record_count', cardinality(v_ids));
end;
$$;

-- ─── 4. record_care_summary_output (service role): checks for a briefing ────
-- Source check: as for family updates (one regeneration, then needs_manual).
-- Prohibited-content screen, per sentence (owner's decision 2026-12-06): a
-- sentence with a hit is HELD BACK. Its text is kept for audit but never
-- returned to anyone; staff see only its label. The rest of the briefing shows.
-- Length: up to 200 words (one regeneration, then needs_manual). The reading
-- grade is recorded but does not block a staff briefing.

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
  s          jsonb;
  v_hits     jsonb;
  v_cats     jsonb;
  v_out      jsonb := '[]'::jsonb;
  v_held     integer := 0;
  v_all_cats jsonb := '[]'::jsonb;
  v_full     text;
  v_visible  text;
  v_words    integer;
  v_checks   jsonb;
begin
  select * into v_d from public.ai_drafts where id = p_draft_id for update;
  if not found or v_d.purpose <> 'care_summary' or v_d.status <> 'requested' or v_d.input_payload is null then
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

  -- Length.
  select string_agg(trim(x ->> 'text'), ' ') into v_full from jsonb_array_elements(p_statements) x;
  v_words := (select count(*) from regexp_matches(coalesce(v_full, ''), '\S+', 'g'));
  if v_words > 200 then
    if p_attempt < 2 then
      return jsonb_build_object('result', 'regenerate', 'problems',
        jsonb_build_array(jsonb_build_object('problem', 'too_long', 'word_count', v_words, 'limit', 200)));
    end if;
    update public.ai_drafts set status = 'needs_manual', statements = p_statements,
      checks = jsonb_build_object('source_ok', true, 'word_count', v_words, 'too_long', true),
      reason = 'Too long after regeneration'
    where id = v_d.id;
    perform private.audit(v_org, 'ai_draft.needs_manual', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'needs_manual'),
      jsonb_build_object('purpose', 'care_summary', 'reason', 'too_long', 'attempts', p_attempt));
    return jsonb_build_object('result', 'needs_manual');
  end if;

  -- Per-sentence prohibited-content screen. Only text and source_ids are kept
  -- from the model's output; held_back is always decided here.
  for s in select * from jsonb_array_elements(p_statements) loop
    v_hits := private.screen_text(v_org, s ->> 'text') -> 'prohibited_hits';
    select coalesce(jsonb_agg(distinct h ->> 'category'), '[]'::jsonb) into v_cats from jsonb_array_elements(v_hits) h;
    if jsonb_array_length(v_hits) > 0 then
      v_held := v_held + 1;
      v_all_cats := v_all_cats || v_cats;
    end if;
    v_out := v_out || jsonb_build_object('text', trim(s ->> 'text'), 'source_ids', s -> 'source_ids',
                                         'held_back', jsonb_array_length(v_hits) > 0, 'categories', v_cats);
  end loop;
  select coalesce(jsonb_agg(distinct c), '[]'::jsonb) into v_all_cats from jsonb_array_elements_text(v_all_cats) c;
  select string_agg(x ->> 'text', ' ') into v_visible from jsonb_array_elements(v_out) x where not (x ->> 'held_back')::boolean;

  v_checks := jsonb_build_object('source_ok', true, 'word_count', v_words,
    'reading_grade', private.reading_grade(coalesce(v_visible, '')),
    'held_back', v_held, 'held_back_categories', v_all_cats);

  update public.ai_drafts set status = 'pending_review', text = v_visible, original_text = v_full,
    statements = v_out, checks = v_checks
  where id = v_d.id;
  perform private.audit(v_org, 'ai_draft.generated', 'ai_draft', v_d.id, v_d.patient_id,
    jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'pending_review'),
    jsonb_build_object('purpose', 'care_summary', 'model_version', p_model_version, 'attempts', p_attempt,
                       'held_back', v_held, 'held_back_categories', v_all_cats));
  return jsonb_build_object('result', 'pending_review', 'checks', v_checks);
end;
$$;

-- ─── 5. fail_care_summary (service role): AI down or too slow ───────────────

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


-- ─── 6. review_care_summary (human only) ────────────────────────────────────
-- The person who asked for the briefing marks it "looks right" or flags it as
-- wrong (reason required). Both are audited. No task, no family effect.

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
  if not found or v_d.created_by is distinct from v_uid or not private.can_see_insights(v_d.patient_id) then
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

-- ─── 7. Reads (all SECURITY INVOKER: the caller's own RLS) ──────────────────

-- The caller's own latest briefing for one resident: the ONLY way a briefing is
-- read. SECURITY DEFINER because briefing rows have no direct read policy; the
-- created_by = auth.uid() filter below is the access rule. A held-back sentence
-- is returned as its label only: text is null, the categories say why. The input
-- records are always returned (they are what the caller could see when asking),
-- so the page can show the plain records whatever happened to the AI.
create function private.care_summary_view(p_patient_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when d.id is null then null else jsonb_build_object(
      'id', d.id, 'status', d.status, 'created_at', d.created_at, 'model_version', d.model_version,
      'reviewer_id', d.reviewer_id, 'reviewed_at', d.reviewed_at,
      'reason', case when d.status in ('needs_manual', 'rejected') then d.reason end,
      'held_back', coalesce((d.checks ->> 'held_back')::int, 0),
      'statements', case when d.status in ('pending_review', 'approved', 'rejected') then
          (select coalesce(jsonb_agg(case when coalesce((st ->> 'held_back')::boolean, false)
                     then jsonb_build_object('text', null, 'held_back', true, 'categories', st -> 'categories',
                                             'source_ids', st -> 'source_ids')
                     else jsonb_build_object('text', st ->> 'text', 'held_back', false,
                                             'source_ids', st -> 'source_ids') end), '[]'::jsonb)
             from jsonb_array_elements(d.statements) st)
        else '[]'::jsonb end,
      'records', coalesce(d.input_payload -> 'records', '[]'::jsonb))
    end
  from (select 1) one
  left join lateral (
    select * from public.ai_drafts x
     where x.patient_id = p_patient_id and x.purpose = 'care_summary' and x.created_by = auth.uid()
       and private.can_see_insights(p_patient_id)
     order by x.created_at desc limit 1) d on true
$$;

-- One resident: patterns, the caller's latest briefing, the plain records of the
-- last 7 days (the fallback when there is no usable briefing), and, for care
-- staff, the family members this resident shares written updates with.
create function public.get_care_insights(p_patient_id uuid)
returns jsonb
language plpgsql volatile security invoker set search_path = ''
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
    'summary', private.care_summary_view(p_patient_id),
    'records', private.briefing_records(p_patient_id),
    'family', case when private.is_care_staff(p_patient_id) then coalesce((
        select jsonb_agg(jsonb_build_object('link_id', fl.id, 'relationship', fl.relationship,
                 'name', coalesce(pr.full_name, 'Family member')) order by pr.full_name)
          from public.family_links fl left join public.profiles pr on pr.id = fl.family_user_id
         where fl.patient_id = p_patient_id and fl.status = 'approved' and 'ai_updates' = any (fl.categories)
           and fl.approved_by is not distinct from private.sharing_decider(p_patient_id)), '[]'::jsonb)
      else '[]'::jsonb end);
end;
$$;

-- Everyone the caller may see, residents with the most flags first.
create function public.get_care_insights_overview()
returns jsonb
language plpgsql stable security invoker set search_path = ''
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
  private.briefing_records(uuid, uuid), private.apply_stop_rule(uuid), private.own_pending_draft(uuid)
from public, anon, authenticated;

-- Read helpers. care_flags and briefing_records are SECURITY INVOKER: calling them
-- directly returns nothing the caller's RLS does not allow. care_summary_view and
-- own_pending_draft return only the caller's own drafts.
grant execute on function
  private.can_see_insights(uuid), private.care_flags(uuid, timestamptz),
  private.care_summary_view(uuid), private.briefing_records(uuid, uuid), private.own_pending_draft(uuid)
to authenticated;

revoke all on function
  public.start_family_update(uuid, uuid),
  public.start_care_summary(uuid),
  public.ai_draft_input(uuid),
  public.set_ai_draft_input(uuid, jsonb),
  public.record_care_summary_output(uuid, jsonb, text, integer),
  public.fail_care_summary(uuid, text),
  public.review_care_summary(uuid, text, text),
  public.get_care_insights(uuid),
  public.get_care_insights_overview()
from public, anon, authenticated;

-- Signed-in people: ask, read their own input, review, read insights.
grant execute on function
  public.start_family_update(uuid, uuid),
  public.start_care_summary(uuid),
  public.ai_draft_input(uuid),
  public.review_care_summary(uuid, text, text),
  public.get_care_insights(uuid),
  public.get_care_insights_overview()
to authenticated;
-- set_ai_draft_input, record_care_summary_output and fail_care_summary: service
-- role only (the Edge Function), like record_family_update_output in 0900.
