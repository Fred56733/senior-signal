-- S8 fixes, found by the acceptance scenario runner (item 10).
--
-- 1. The design's own S8 sentence, "Robert's blood pressure medication should be
--    increased.", passed the content screen: the medication-advice patterns only
--    matched the base verb before the object ("increase her medication"). Added
--    every verb form and the object-first order, plus common condition names.
-- 2. S8 says "the rejection is counted". A draft the screen blocks now counts as a
--    rejection for the R6 weekly stop rule (ai_drafts.auto_blocked) when it has
--    prohibited content, even if a caretaker rewrites and approves it. (Length or
--    reading-level problems alone still block approval but are not counted.) This makes the stop rule stricter, never looser.
--
-- record_family_update_output and review_family_update are copied unchanged from
-- 0900 except where marked "1100" below; diff them against 0900 to review.

alter table public.ai_drafts add column auto_blocked boolean not null default false;

create or replace function private.prohibited_patterns()
returns table (category text, pattern text)
language sql immutable set search_path = ''
as $$
  values
    -- diagnosis
    ('diagnosis', '\mdiagnos'), ('diagnosis', '\mdementia\M'), ('diagnosis', '\malzheimer'),
    ('diagnosis', '\mcancer\M'), ('diagnosis', '\mdepress(ed|ion)\M'), ('diagnosis', '\mstroke\M'),
    ('diagnosis', '\minfection\M'), ('diagnosis', '\mdisease\M'),
    ('diagnosis', '\mhypertension\M'), ('diagnosis', '\mhigh blood pressure\M'), ('diagnosis', '\mdiabet'),
    -- medication or dosage advice
    ('medication_advice', '\m\d+(\.\d+)?\s?(mg|mcg|ml|units?)\M'),
    ('medication_advice', '\mdos(e|es|age|ing)\M'),
    ('medication_advice', '\m(increase|decrease|reduce|double|skip|stop|start|change)\M[^.]{0,40}\m(medication|medicine|meds|pills?|tablets?|metformin|insulin)'),
    ('medication_advice', '\mshould (take|stop taking|not take)\M'),
    -- added in 1100 (S8): any verb form, and the object-first order
    -- ("Robert's blood pressure medication should be increased").
    ('medication_advice', '\m(increas|decreas|reduc|doubl|halv|skipp?|stopp?|start|chang|adjust|rais|lower|cut|switch|taper)\w*[^.]{0,40}\m(medications?|medicines?|meds|pills?|tablets?|prescriptions?|metformin|insulin)\M'),
    ('medication_advice', '\m(medications?|medicines?|meds|pills?|tablets?|prescriptions?|metformin|insulin)\M[^.]{0,40}\m(should|needs? to|must|ought to|has to|have to|could)\M[^.]{0,20}\m(increas|decreas|reduc|doubl|halv|skipp?|stopp?|start|chang|adjust|rais|lower|cut|switch|taper)\w*'),
    ('medication_advice', '\m(take|taking) (more|less|extra|fewer|another)\M'),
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

-- R6 stop rule (moved out of review_family_update so the screen can use it too).
-- Rejections = drafts a reviewer rejected OR drafts whose AI output the screen
-- blocked (S8: "the rejection is counted"), even if a caretaker then rewrote and
-- approved them. Rate is over drafts decided in the last 7 days; at least 5 are
-- needed, so one early rejection does not switch the feature off on its own.
create function private.apply_stop_rule(p_org uuid)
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
   where p.org_id = p_org and coalesce(d.reviewed_at, d.created_at) >= now() - interval '7 days';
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
revoke all on function private.apply_stop_rule(uuid) from public, anon, authenticated;

create or replace function public.record_family_update_output(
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
    statements = p_statements, checks = v_checks,
    auto_blocked = jsonb_array_length(coalesce(v_checks -> 'prohibited_hits', '[]'::jsonb)) > 0   -- 1100
  where id = v_d.id returning * into v_d;
  -- 1100 (S8 / R6): AI output with prohibited content counts as a rejection.
  if v_d.auto_blocked then
    perform private.apply_stop_rule(v_org);
  end if;
  perform private.open_draft_review_task(v_d, 'Review the AI family update before it is shared');
  perform private.audit(v_org, 'ai_draft.generated', 'ai_draft', v_d.id, v_d.patient_id,
    jsonb_build_object('status', 'requested'), jsonb_build_object('status', 'pending_review'),
    jsonb_build_object('model_version', p_model_version, 'attempts', p_attempt, 'passes_screen', v_checks -> 'passes'));
  return jsonb_build_object('result', 'pending_review', 'checks', v_checks);
end;
$$;

create or replace function public.review_family_update(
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

    v_paused := private.apply_stop_rule(v_org);   -- 1100: was inline here
    return jsonb_build_object('id', v_d.id, 'status', 'rejected', 'drafting_paused', v_paused);
  end if;

  return jsonb_build_object('error', 'INVALID_ACTION');
end;
$$;
