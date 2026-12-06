-- 1400: prompt versions become care-briefing-v2 and family-update-v2.
--
-- Why: the owner saw "checked in on 5 days out of 6" in the briefing while the
-- Check-Ins tab said "5 of 7". Both counted 5; the briefing divided by the number
-- of check-in records (today had none yet). The prompt (supabase/functions/_shared/
-- care_summary.ts) now tells the model to count out of the 7 days and to say
-- "so far" while today's check-in is not in. A changed prompt gets a new version,
-- so every draft records which wording produced it.
--
-- Only the version string changes. The body is otherwise the 1200 function, unchanged.

create or replace function public.start_care_summary(p_patient_id uuid)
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
  values (p_patient_id, 'care_summary', 'requested', 'care-briefing-v2', v_uid)
  returning id into v_draft;

  perform private.audit(v_patient.org_id, 'ai_draft.requested', 'ai_draft', v_draft, p_patient_id,
    null, jsonb_build_object('status', 'requested'), jsonb_build_object('purpose', 'care_summary'));

  return jsonb_build_object('draft_id', v_draft, 'prompt_version', 'care-briefing-v2');
end;
$$;

-- The family update prompt gained the same check-in rule, so its default
-- version becomes family-update-v2 (an admin-set rule_configs.prompt_version still wins).
-- Only the default string changes; the body is otherwise the 1200 function.

create or replace function public.start_family_update(p_link_id uuid, p_based_on uuid default null)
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

  v_version := coalesce(v_rules.prompt_version, 'family-update-v2');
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

-- New rule configs start on the new family prompt. Existing rows keep the version
-- they were saved with; the demo seed writes family-update-v2.
alter table public.rule_configs alter column prompt_version set default 'family-update-v2';
