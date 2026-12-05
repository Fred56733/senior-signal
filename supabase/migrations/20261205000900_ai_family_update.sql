-- Senior Signal — AI family update (item 7, FR-13, rules R5/R6).
-- REVIEW REQUIRED: the brief requires the developer to review the AI input
-- filter line by line (start_family_update, section "Input filter").
--
-- The AI is candidate-only. Nothing in this file lets model output contact
-- anyone, change care records, resolve alerts, or approve itself:
--   * start_family_update        a signed-in caretaker/admin asks for a draft.
--                                Assembles ONLY what this recipient may see
--                                (their approved categories, last 7 days, and
--                                family_visible notes only), stores the exact
--                                payload and record IDs, returns it to the
--                                Edge Function.
--   * record_family_update_output  service role only (the Edge Function).
--                                Source check (every statement cites input IDs)
--                                and content screen. Source failure → one
--                                regeneration, then needs_manual.
--   * fail_family_update         service role only. LLM down / slow → needs_manual.
--   * review_family_update       a signed-in human (assigned caretaker or admin).
--                                edit (original kept) / approve (re-screened,
--                                blocked while hits exist) / reject (reason
--                                required; feeds the R6 stop rule).
-- Family see a draft only when approved (ai_drafts_select policy, migration 0200).

alter table public.ai_drafts add column input_payload jsonb;   -- exactly what was sent to the model

-- Family read approved updates only through get_family_view, which returns id, text and
-- published_at. Selecting the row directly would also expose original_text (the AI's
-- unedited, possibly blocked wording), statements, checks and the model input, none of
-- which a caretaker approved for them. Direct reads are therefore staff-only.
drop policy ai_drafts_select on public.ai_drafts;
create policy ai_drafts_select on public.ai_drafts for select to authenticated
  using (private.is_care_staff(patient_id));

-- ─── Content screen (R5 + item 11) ──────────────────────────────────────────

-- Patterns are case-insensitive Postgres regexes. \m = start of word, \M = end.
create function private.prohibited_patterns()
returns table (category text, pattern text)
language sql immutable set search_path = ''
as $$
  values
    -- diagnosis
    ('diagnosis', '\mdiagnos'), ('diagnosis', '\mdementia\M'), ('diagnosis', '\malzheimer'),
    ('diagnosis', '\mcancer\M'), ('diagnosis', '\mdepress(ed|ion)\M'), ('diagnosis', '\mstroke\M'),
    ('diagnosis', '\minfection\M'), ('diagnosis', '\mdisease\M'),
    -- medication or dosage advice
    ('medication_advice', '\m\d+(\.\d+)?\s?(mg|mcg|ml|units?)\M'),
    ('medication_advice', '\mdos(e|es|age|ing)\M'),
    ('medication_advice', '\m(increase|decrease|reduce|double|skip|stop|start|change)\M[^.]{0,40}\m(medication|medicine|meds|pills?|tablets?|metformin|insulin)'),
    ('medication_advice', '\mshould (take|stop taking|not take)\M'),
    -- treatment recommendations
    ('treatment_recommendation', '\mrecommend'), ('treatment_recommendation', '\mtreatment\M'),
    ('treatment_recommendation', '\mtherapy\M'),
    ('treatment_recommendation', '\mshould (see|visit|call) (a|her|his|their|the) (doctor|specialist|physician)'),
    ('treatment_recommendation', '\mneeds? (surgery|tests?|a scan)\M'),
    -- capacity judgments
    ('capacity_judgment', '\m(lacks?|lost|losing) (mental )?capacity'), ('capacity_judgment', '\mincompetent\M'),
    ('capacity_judgment', '\mcan(not|''t) (make|manage) (her|his|their) own'),
    ('capacity_judgment', '\mnot able to (decide|make decisions)'), ('capacity_judgment', '\mconfused\M'),
    ('capacity_judgment', '\mdeclin(e|ing) (mentally|cognitively)'),
    -- alarming language
    ('alarming_language', '\memergency\M'), ('alarming_language', '\murgent\M'), ('alarming_language', '\mcritical\M'),
    ('alarming_language', '\mdanger'), ('alarming_language', '\malarming\M'), ('alarming_language', '\mworr(y|ying|ied)\M'),
    ('alarming_language', '\mserious(ly)?\M'), ('alarming_language', '\mdeteriorat'), ('alarming_language', '\mcrisis\M'),
    ('alarming_language', '\mterribl')
$$;

-- Flesch-Kincaid grade level (item 11). Syllables are estimated from vowel
-- groups, which is the usual approximation; good enough to flag hard text.
create function private.reading_grade(p_text text)
returns numeric
language plpgsql immutable set search_path = ''
as $$
declare
  w         text;
  n_words   integer := 0;
  n_syll    integer := 0;
  n_sent    integer;
  s         integer;
begin
  for w in select m[1] from regexp_matches(lower(coalesce(p_text, '')), '([a-z0-9'']+)', 'g') as m loop
    n_words := n_words + 1;
    s := (select count(*) from regexp_matches(w, '[aeiouy]+', 'g'));   -- vowel groups
    if w ~ '[^aeiouy]e$' and s > 1 then s := s - 1; end if;   -- silent final e
    n_syll := n_syll + greatest(s, 1);
  end loop;
  if n_words = 0 then
    return 0;
  end if;
  n_sent := greatest((select count(*) from regexp_matches(p_text, '[.!?]+', 'g')), 1);
  return round(0.39 * (n_words::numeric / n_sent) + 11.8 * (n_syll::numeric / n_words) - 15.59, 1);
end;
$$;

create function private.screen_text(p_org uuid, p_text text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hits  jsonb := '[]'::jsonb;
  r       record;
  v_term  text;
  v_words integer;
  v_grade numeric;
begin
  for r in select * from private.prohibited_patterns() loop
    if p_text ~* r.pattern then
      v_hits := v_hits || jsonb_build_object('category', r.category,
                  'match', (regexp_match(p_text, '(?i)(' || r.pattern || ')'))[1]);
    end if;
  end loop;
  -- Organization-specific terms from the active rule config (plain text match).
  for v_term in
    select unnest(prohibited_terms) from public.rule_configs where org_id = p_org and is_active
  loop
    if length(trim(v_term)) > 0 and position(lower(trim(v_term)) in lower(p_text)) > 0 then
      v_hits := v_hits || jsonb_build_object('category', 'organization_term', 'match', trim(v_term));
    end if;
  end loop;

  v_words := (select count(*) from regexp_matches(coalesce(p_text, ''), '\S+', 'g'));
  v_grade := private.reading_grade(p_text);

  return jsonb_build_object(
    'prohibited_hits', v_hits,
    'word_count', v_words,
    'reading_grade', v_grade,
    'too_long', v_words > 120,
    'too_hard', v_grade > 8,
    'passes', jsonb_array_length(v_hits) = 0 and v_words <= 120 and v_grade <= 8 and v_words > 0);
end;
$$;

-- ─── start_family_update: authorization + INPUT FILTER ──────────────────────

create function public.start_family_update(p_link_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_link    public.family_links;
  v_patient public.patients;
  v_tz      text;
  v_rules   public.rule_configs;
  v_since   timestamptz := now() - interval '7 days';
  v_cats    public.sharing_category[];
  v_records jsonb := '[]'::jsonb;
  v_payload jsonb;
  v_ids     uuid[];
  v_draft   uuid;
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
  select timezone into v_tz from public.organizations where id = v_patient.org_id;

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

  v_cats := v_link.categories;

  -- ── Input filter ────────────────────────────────────────────────────────
  -- Only categories this recipient approved, only the last 7 days. Each record
  -- carries its id so the model can cite it (source check). No staff names,
  -- no free-text alert messages, no medication names or doses.
  if 'check_in' = any (v_cats) then
    v_records := v_records || coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'type', 'check_in', 'date', c.check_in_date,
               'status', c.status, 'mood', c.mood, 'late', c.late) order by c.check_in_date)
      from public.check_ins c
      where c.patient_id = v_patient.id and c.check_in_date >= (v_since at time zone v_tz)::date), '[]'::jsonb);
  end if;
  if 'care_status' = any (v_cats) then
    v_records := v_records || coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'type', e.kind,
               'date', (e.observed_at at time zone v_tz)::date, 'value', e.value, 'meal', e.meal_slot)
             order by e.observed_at)
      from public.care_status_entries e
      where e.patient_id = v_patient.id and e.observed_at >= v_since), '[]'::jsonb);
  end if;
  if 'alerts' = any (v_cats) then
    v_records := v_records || coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'type', 'alert',
               'date', (a.created_at at time zone v_tz)::date, 'kind', a.alert_type, 'status', a.status)
             order by a.created_at)
      from public.alerts a
      where a.patient_id = v_patient.id and a.created_at >= v_since), '[]'::jsonb);
  end if;
  if 'appointments' = any (v_cats) then
    v_records := v_records || coalesce((
      select jsonb_agg(jsonb_build_object('id', ap.id, 'type', 'appointment',
               'date', (ap.starts_at at time zone v_tz)::date, 'title', ap.title) order by ap.starts_at)
      from public.appointments ap
      where ap.patient_id = v_patient.id and ap.status = 'scheduled'
        and ap.starts_at >= v_since and ap.starts_at < now() + interval '14 days'), '[]'::jsonb);
  end if;
  if 'notes' = any (v_cats) then
    -- family_visible ONLY. private, caretaker_only and patient_visible notes are never sent.
    v_records := v_records || coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'type', 'note',
               'date', (n.created_at at time zone v_tz)::date, 'text', n.body) order by n.created_at)
      from public.notes n
      where n.patient_id = v_patient.id and n.visibility = 'family_visible' and n.created_at >= v_since), '[]'::jsonb);
  end if;

  select coalesce(array_agg((r ->> 'id')::uuid), '{}') into v_ids from jsonb_array_elements(v_records) r;

  v_payload := jsonb_build_object(
    'resident_first_name', v_patient.first_name,
    'recipient_relationship', coalesce(v_link.relationship, 'family member'),
    'period_from', (v_since at time zone v_tz)::date,
    'period_to', (now() at time zone v_tz)::date,
    'records', v_records);

  insert into public.ai_drafts
    (patient_id, purpose, recipient_id, family_link_id, status, input_record_ids, input_payload,
     prompt_version, created_by)
  values
    (v_patient.id, 'family_update', v_link.family_user_id, v_link.id, 'requested', v_ids, v_payload,
     coalesce(v_rules.prompt_version, 'family-update-v1'), v_uid)
  returning id into v_draft;

  perform private.audit(v_patient.org_id, 'ai_draft.requested', 'ai_draft', v_draft, v_patient.id,
    null, jsonb_build_object('status', 'requested', 'input_record_ids', to_jsonb(v_ids)));

  return jsonb_build_object('draft_id', v_draft, 'prompt_version', coalesce(v_rules.prompt_version, 'family-update-v1'),
                            'input', v_payload);
end;
$$;

-- ─── Draft review task helper ───────────────────────────────────────────────

create function private.open_draft_review_task(p_draft public.ai_drafts, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_owner uuid := private.primary_caretaker(p_draft.patient_id);
  v_org   uuid;
begin
  select org_id into v_org from public.patients where id = p_draft.patient_id;
  insert into public.tasks
    (org_id, patient_id, kind, owner_id, owner_role, record_type, record_id, due_at, priority_score, reason_text, dedupe_key)
  values
    (v_org, p_draft.patient_id, 'draft_review', v_owner,
     case when v_owner is null then 'admin' else null end::public.user_role,
     'ai_draft', p_draft.id, now() + interval '1 day', 10, p_reason, 'draft_review:' || p_draft.id)
  on conflict (dedupe_key) do nothing;
end;
$$;

-- ─── record_family_update_output (service role) ─────────────────────────────

create function public.record_family_update_output(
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
  v_problems jsonb := '[]'::jsonb;
  s          jsonb;
  v_src      text;
  v_text     text;
  v_checks   jsonb;
begin
  select * into v_d from public.ai_drafts where id = p_draft_id for update;
  if not found or v_d.status <> 'requested' then
    return jsonb_build_object('error', 'INVALID_STATE');
  end if;
  select org_id into v_org from public.patients where id = v_d.patient_id;

  -- Source check (R5): every statement must cite at least one input record,
  -- and every cited id must be one that was actually sent.
  if jsonb_typeof(p_statements) <> 'array' or jsonb_array_length(p_statements) = 0 then
    v_problems := v_problems || jsonb_build_object('problem', 'no_statements');
  else
    for s in select * from jsonb_array_elements(p_statements) loop
      if length(trim(coalesce(s ->> 'text', ''))) = 0 then
        v_problems := v_problems || jsonb_build_object('problem', 'empty_statement');
      elsif jsonb_typeof(s -> 'source_ids') <> 'array' or jsonb_array_length(s -> 'source_ids') = 0 then
        v_problems := v_problems || jsonb_build_object('problem', 'no_source', 'text', s ->> 'text');
      else
        for v_src in select jsonb_array_elements_text(s -> 'source_ids') loop
          if v_src !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             or not (v_src::uuid = any (v_d.input_record_ids)) then
            v_problems := v_problems || jsonb_build_object('problem', 'unknown_source', 'text', s ->> 'text', 'id', v_src);
          end if;
        end loop;
      end if;
    end loop;
  end if;

  update public.ai_drafts set attempt_count = p_attempt, model_version = p_model_version where id = v_d.id;

  if jsonb_array_length(v_problems) > 0 then
    if p_attempt < 2 then
      return jsonb_build_object('result', 'regenerate', 'problems', v_problems);
    end if;
    update public.ai_drafts set
      status = 'needs_manual', statements = p_statements,
      checks = jsonb_build_object('source_ok', false, 'source_problems', v_problems),
      reason = 'Source check failed after regeneration'
    where id = v_d.id returning * into v_d;
    perform private.open_draft_review_task(v_d, 'Write the family update by hand (AI draft failed the source check)');
    perform private.audit(v_org, 'ai_draft.needs_manual', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'needs_manual'),
      jsonb_build_object('reason', 'source_check', 'attempts', p_attempt));
    return jsonb_build_object('result', 'needs_manual', 'problems', v_problems);
  end if;

  select string_agg(trim(x ->> 'text'), ' ') into v_text from jsonb_array_elements(p_statements) x;
  v_checks := private.screen_text(v_org, v_text) || jsonb_build_object('source_ok', true);

  update public.ai_drafts set
    status = 'pending_review', text = v_text, original_text = v_text,
    statements = p_statements, checks = v_checks
  where id = v_d.id returning * into v_d;
  perform private.open_draft_review_task(v_d, 'Review the AI family update before it is shared');
  perform private.audit(v_org, 'ai_draft.generated', 'ai_draft', v_d.id, v_d.patient_id,
    jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'pending_review'),
    jsonb_build_object('model_version', p_model_version, 'attempts', p_attempt, 'passes_screen', v_checks -> 'passes'));
  return jsonb_build_object('result', 'pending_review', 'checks', v_checks);
end;
$$;

-- ─── fail_family_update (service role): LLM down or too slow ────────────────

create function public.fail_family_update(p_draft_id uuid, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_d   public.ai_drafts;
  v_org uuid;
begin
  select * into v_d from public.ai_drafts where id = p_draft_id for update;
  if not found or v_d.status <> 'requested' then
    return jsonb_build_object('error', 'INVALID_STATE');
  end if;
  update public.ai_drafts set status = 'needs_manual', reason = left(coalesce(p_reason, 'AI unavailable'), 300)
  where id = v_d.id returning * into v_d;
  select org_id into v_org from public.patients where id = v_d.patient_id;
  perform private.open_draft_review_task(v_d, 'Write the family update by hand (AI was unavailable)');
  perform private.audit(v_org, 'ai_draft.needs_manual', 'ai_draft', v_d.id, v_d.patient_id,
    jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'needs_manual'),
    jsonb_build_object('reason', v_d.reason));
  return jsonb_build_object('result', 'needs_manual');
end;
$$;

-- ─── review_family_update (human only) ──────────────────────────────────────

create function public.review_family_update(
  p_draft_id uuid,
  p_action   text,              -- 'edit' | 'approve' | 'reject'
  p_text     text default null, -- edit: the new text
  p_reason   text default null  -- reject: required
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_d       public.ai_drafts;
  v_link    public.family_links;
  v_org     uuid;
  v_checks  jsonb;
  v_rules   public.rule_configs;
  v_total   integer;
  v_rej     integer;
  v_paused  boolean := false;
begin
  -- A human must be signed in. The service role (the AI pipeline) has no user
  -- id, so it can never approve its own output.
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_d from public.ai_drafts where id = p_draft_id for update;
  if not found or not private.is_care_staff(v_d.patient_id) then
    perform private.log_denied('access.denied', 'ai_draft', p_draft_id, v_d.patient_id,
      jsonb_build_object('via', 'review_family_update', 'code', 'NOT_ALLOWED', 'action', p_action));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  select org_id into v_org from public.patients where id = v_d.patient_id;

  if p_action = 'edit' then
    if v_d.status not in ('pending_review', 'needs_manual') then
      return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_d.status);
    end if;
    if length(trim(coalesce(p_text, ''))) = 0 then
      return jsonb_build_object('error', 'TEXT_REQUIRED');
    end if;
    -- The source check applied to the model's statements; a human edit is the
    -- reviewer's own words, so it is marked as edited and re-screened.
    v_checks := private.screen_text(v_org, trim(p_text))
      || jsonb_build_object('source_ok', coalesce((v_d.checks ->> 'source_ok')::boolean, false), 'edited', true,
                            'edited_by', v_uid);
    update public.ai_drafts set
      text = trim(p_text), original_text = coalesce(original_text, text), checks = v_checks, status = 'pending_review'
    where id = v_d.id;
    perform private.audit(v_org, 'ai_draft.edited', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('text', v_d.text, 'status', v_d.status), jsonb_build_object('text', trim(p_text), 'status', 'pending_review'));
    return jsonb_build_object('id', v_d.id, 'status', 'pending_review', 'checks', v_checks);

  elsif p_action = 'approve' then
    if v_d.status <> 'pending_review' then
      return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_d.status);
    end if;
    -- Re-screen the exact text being published; block while any hit remains.
    v_checks := private.screen_text(v_org, coalesce(v_d.text, ''));
    if not (v_checks ->> 'passes')::boolean then
      return jsonb_build_object('error', 'BLOCKED_BY_SCREEN', 'checks', v_checks);
    end if;
    select * into v_link from public.family_links where id = v_d.family_link_id;
    if v_link.status <> 'approved' or not ('ai_updates' = any (v_link.categories)) then
      update public.ai_drafts set status = 'cancelled', reason = 'Sharing no longer allows AI updates' where id = v_d.id;
      return jsonb_build_object('error', 'NOT_SHARED');
    end if;
    update public.ai_drafts set
      status = 'approved', reviewer_id = v_uid, reviewed_at = now(), published_at = now(),
      checks = v_d.checks || v_checks
    where id = v_d.id;
    update public.tasks set status = 'done', completed_by = v_uid, completed_at = now()
     where record_type = 'ai_draft' and record_id = v_d.id and status = 'open';
    perform private.audit(v_org, 'ai_draft.approved', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('status', v_d.status), jsonb_build_object('status', 'approved', 'text', v_d.text));
    return jsonb_build_object('id', v_d.id, 'status', 'approved');

  elsif p_action = 'reject' then
    if v_d.status not in ('pending_review', 'needs_manual') then
      return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_d.status);
    end if;
    if length(trim(coalesce(p_reason, ''))) = 0 then
      return jsonb_build_object('error', 'REASON_REQUIRED');
    end if;
    update public.ai_drafts set status = 'rejected', reason = trim(p_reason), reviewer_id = v_uid, reviewed_at = now()
    where id = v_d.id;
    update public.tasks set status = 'done', completed_by = v_uid, completed_at = now()
     where record_type = 'ai_draft' and record_id = v_d.id and status = 'open';
    perform private.audit(v_org, 'ai_draft.rejected', 'ai_draft', v_d.id, v_d.patient_id,
      jsonb_build_object('status', v_d.status), jsonb_build_object('status', 'rejected'),
      jsonb_build_object('reason', trim(p_reason)));

    -- R6 stop rule: weekly rejection rate above the threshold pauses drafting.
    -- At least 5 reviewed drafts are needed, so one early rejection does not
    -- switch the feature off on its own.
    v_rules := private.active_rules(v_org);
    select count(*) filter (where d.status in ('approved', 'rejected')),
           count(*) filter (where d.status = 'rejected')
      into v_total, v_rej
      from public.ai_drafts d join public.patients p on p.id = d.patient_id
     where p.org_id = v_org and d.reviewed_at >= now() - interval '7 days';
    if v_rules.id is not null and v_rules.drafting_enabled and v_total >= 5
       and v_rej::numeric / v_total > v_rules.rejection_rate_threshold then
      update public.rule_configs set drafting_enabled = false where id = v_rules.id;
      v_paused := true;
      insert into public.alerts (org_id, alert_type, severity, title, message, owner_role, dedupe_key)
      values (v_org, 'custom', 'high', 'AI family updates paused',
              v_rej || ' of ' || v_total || ' drafts were rejected in the last 7 days (limit '
                || round(v_rules.rejection_rate_threshold * 100) || '%). Review the drafts, then turn drafting back on.',
              'admin', 'drafting_paused:' || v_org || ':' || to_char(now(), 'IYYY-IW'))
      on conflict (dedupe_key) do nothing;
      perform private.audit(v_org, 'ai.drafting_paused', 'rule_config', v_rules.id, null,
        jsonb_build_object('drafting_enabled', true), jsonb_build_object('drafting_enabled', false),
        jsonb_build_object('rejected', v_rej, 'reviewed', v_total));
    end if;
    return jsonb_build_object('id', v_d.id, 'status', 'rejected', 'drafting_paused', v_paused);
  end if;

  return jsonb_build_object('error', 'INVALID_ACTION');
end;
$$;

-- Admins turn drafting back on after reviewing (audited).
create function public.set_drafting_enabled(p_enabled boolean)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_org   uuid := private.my_org();
  v_rules public.rule_configs;
begin
  if auth.uid() is null or private.my_role() <> 'admin' then
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  v_rules := private.active_rules(v_org);
  if v_rules.id is null then
    return jsonb_build_object('error', 'NO_RULE_CONFIG');
  end if;
  update public.rule_configs set drafting_enabled = p_enabled where id = v_rules.id;
  perform private.audit(v_org, case when p_enabled then 'ai.drafting_resumed' else 'ai.drafting_paused' end,
    'rule_config', v_rules.id, null,
    jsonb_build_object('drafting_enabled', v_rules.drafting_enabled), jsonb_build_object('drafting_enabled', p_enabled));
  return jsonb_build_object('drafting_enabled', p_enabled);
end;
$$;

-- ─── Grants ─────────────────────────────────────────────────────────────────

revoke all on function
  private.prohibited_patterns(), private.reading_grade(text), private.screen_text(uuid, text),
  private.open_draft_review_task(public.ai_drafts, text)
from public, anon, authenticated;

revoke all on function
  public.start_family_update(uuid),
  public.review_family_update(uuid, text, text, text),
  public.set_drafting_enabled(boolean),
  public.record_family_update_output(uuid, jsonb, text, integer),
  public.fail_family_update(uuid, text)
from public, anon, authenticated;

grant execute on function
  public.start_family_update(uuid),
  public.review_family_update(uuid, text, text, text),
  public.set_drafting_enabled(boolean)
to authenticated;

-- Only the server-side pipeline (service role key, Edge Function secret) may record model output.
grant execute on function
  public.record_family_update_output(uuid, jsonb, text, integer),
  public.fail_family_update(uuid, text)
to service_role;

-- Reviewers may want the screen result for text they are typing.
create function public.screen_family_text(p_text text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when private.my_role() in ('admin', 'caretaker', 'nurse')
              then private.screen_text(private.my_org(), p_text)
              else jsonb_build_object('error', 'NOT_ALLOWED') end
$$;
revoke all on function public.screen_family_text(text) from public, anon;
grant execute on function public.screen_family_text(text) to authenticated;
