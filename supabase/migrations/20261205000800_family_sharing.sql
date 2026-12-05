-- Senior Signal — family sharing (item 6, FR-06, FR-07, rule R1).
-- REVIEW REQUIRED: the brief requires the developer to review the sharing check
-- line by line. The read-side check is private.family_can (migration 0200);
-- this file holds every write to family_links.
--
-- Who decides (R1.2): an independent patient decides for themselves; a
-- represented patient's documented representative decides. Nobody else can
-- approve, decline, change categories or revoke. Caretakers and admins can only
-- invite. Every decision is audited with the prior and new value.
--
--   invite_family            care staff → link 'invited' + task for the decider
--   decide_family_link       decider → approved (with chosen categories) | declined
--   set_link_categories      decider → change categories on an approved link
--   revoke_family_link       decider → revoked; access ends at once and pending
--                            AI drafts for that recipient are cancelled
--   set_independence_mode    admin only, reason + document reference required;
--                            live approvals made by the previous decider go back
--                            to 'invited' for the new decider to confirm
--   get_sharing_overview     decider's "who can see what" view
--
-- Errors are returned as {"error": CODE}; denials are logged (separate audit
-- insert that commits, because the function returns instead of raising).

-- The user who decides sharing for a patient, or null if nobody can.
create function private.sharing_decider(pid uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select case p.independence_mode
           when 'independent' then p.user_id
           else p.representative_user_id
         end
  from public.patients p where p.id = pid
$$;

create function private.is_sharing_decider(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
     and private.sharing_decider(pid) = auth.uid()
     and exists (select 1 from public.profiles me where me.id = auth.uid() and me.active)
$$;

revoke all on function private.sharing_decider(uuid), private.is_sharing_decider(uuid) from public, anon;
grant execute on function private.sharing_decider(uuid), private.is_sharing_decider(uuid) to authenticated;

create function private.audit(
  p_org uuid, p_action text, p_record_type text, p_record_id uuid, p_patient uuid,
  p_prior jsonb, p_new jsonb, p_detail jsonb default null)
returns void
language sql volatile security definer set search_path = ''
as $$
  insert into public.audit_events
    (org_id, actor_id, actor_role, action, record_type, record_id, patient_id, prior_value, new_value, detail)
  values
    (p_org, auth.uid(), private.my_role(), p_action, p_record_type, p_record_id, p_patient, p_prior, p_new, p_detail)
$$;
revoke all on function private.audit(uuid, text, text, uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;

-- Cancel AI drafts that have not been published for one family link.
create function private.cancel_drafts_for_link(p_link uuid, p_reason text)
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_n integer;
begin
  with c as (
    update public.ai_drafts
       set status = 'cancelled', reason = p_reason
     where family_link_id = p_link and status in ('requested', 'pending_review', 'needs_manual')
    returning id
  ), t as (
    update public.tasks set status = 'cancelled'
     where record_type = 'ai_draft' and record_id in (select id from c) and status = 'open'
  )
  select count(*) into v_n from c;
  return v_n;
end;
$$;
revoke all on function private.cancel_drafts_for_link(uuid, text) from public, anon, authenticated;

-- ─── invite_family ───────────────────────────────────────────────────────────

create function public.invite_family(
  p_patient_id   uuid,
  p_email        text,
  p_relationship text default null,
  p_categories   public.sharing_category[] default '{check_in}'
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_patient public.patients;
  v_email   text := lower(trim(coalesce(p_email, '')));
  v_target  public.profiles;
  v_decider uuid;
  v_link    public.family_links;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_patient from public.patients where id = p_patient_id and active;
  if not found or not private.is_care_staff(p_patient_id) then
    perform private.log_denied('access.denied', 'family_link', null, p_patient_id,
      jsonb_build_object('via', 'invite_family', 'code', 'NOT_ALLOWED'));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('error', 'INVALID_EMAIL');
  end if;

  v_decider := private.sharing_decider(p_patient_id);
  if v_decider is null then
    return jsonb_build_object('error', 'NO_DECIDER');
  end if;

  -- An existing account must be a family account in the same organization.
  select * into v_target from public.profiles where lower(email) = v_email;
  if found and (v_target.role <> 'family' or v_target.org_id <> v_patient.org_id or not v_target.active) then
    return jsonb_build_object('error', 'INVALID_RECIPIENT');
  end if;

  if exists (
    select 1 from public.family_links fl
    where fl.patient_id = p_patient_id and fl.status in ('invited', 'approved')
      and (fl.family_user_id = v_target.id or lower(fl.invited_email) = v_email)
  ) then
    return jsonb_build_object('error', 'ALREADY_LINKED');
  end if;

  insert into public.family_links
    (patient_id, family_user_id, invited_email, relationship, status, categories, invited_by, created_by)
  values
    (p_patient_id, v_target.id, v_email, nullif(trim(p_relationship), ''), 'invited',
     coalesce(p_categories, '{}'), v_uid, v_uid)
  returning * into v_link;

  insert into public.tasks
    (org_id, patient_id, kind, owner_id, record_type, record_id, due_at, priority_score, reason_text, dedupe_key, created_by)
  values
    (v_patient.org_id, p_patient_id, 'link_request', v_decider, 'family_link', v_link.id, v_link.expires_at, 20,
     coalesce(v_target.full_name, v_email) || ' asked to see updates about ' || v_patient.full_name,
     'link_request:' || v_link.id, v_uid);

  perform private.audit(v_patient.org_id, 'family_link.invited', 'family_link', v_link.id, p_patient_id,
    null, jsonb_build_object('status', 'invited', 'email', v_email, 'categories', v_link.categories));

  return jsonb_build_object('id', v_link.id, 'status', 'invited', 'has_account', v_target.id is not null);
end;
$$;

-- ─── decide_family_link ──────────────────────────────────────────────────────

create function public.decide_family_link(
  p_link_id    uuid,
  p_decision   text,                                   -- 'approve' | 'decline'
  p_categories public.sharing_category[] default null  -- approve: what to share (null = as proposed)
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_link    public.family_links;
  v_patient public.patients;
  v_cats    public.sharing_category[];
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_link from public.family_links where id = p_link_id for update;
  if not found or not private.is_sharing_decider(v_link.patient_id) then
    perform private.log_denied('access.denied', 'family_link', p_link_id, v_link.patient_id,
      jsonb_build_object('via', 'decide_family_link', 'code', 'NOT_ALLOWED'));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  select * into v_patient from public.patients where id = v_link.patient_id;

  if v_link.status <> 'invited' then
    return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_link.status);
  end if;
  if v_link.expires_at <= now() then
    update public.family_links set status = 'expired' where id = v_link.id;
    return jsonb_build_object('error', 'EXPIRED');
  end if;

  if p_decision = 'approve' then
    if v_link.family_user_id is null then
      return jsonb_build_object('error', 'NO_ACCOUNT');
    end if;
    v_cats := coalesce(p_categories, v_link.categories);
    if cardinality(v_cats) = 0 then
      return jsonb_build_object('error', 'NO_CATEGORIES');
    end if;
    update public.family_links set
      status = 'approved', categories = v_cats,
      approved_by = v_uid, approved_at = now(), decided_at = now(),
      basis = case v_patient.independence_mode
                when 'independent' then 'patient'
                else 'representative: ' || v_patient.rep_document_ref end
    where id = v_link.id;
  elsif p_decision = 'decline' then
    update public.family_links set status = 'declined', decided_at = now() where id = v_link.id;
  else
    return jsonb_build_object('error', 'INVALID_VALUE');
  end if;

  update public.tasks set status = 'done', completed_by = v_uid, completed_at = now()
   where record_type = 'family_link' and record_id = v_link.id and status = 'open';

  perform private.audit(v_patient.org_id,
    case p_decision when 'approve' then 'family_link.approved' else 'family_link.declined' end,
    'family_link', v_link.id, v_link.patient_id,
    jsonb_build_object('status', v_link.status, 'categories', v_link.categories),
    jsonb_build_object('status', case p_decision when 'approve' then 'approved' else 'declined' end,
                       'categories', case p_decision when 'approve' then v_cats else v_link.categories end));

  return jsonb_build_object('id', v_link.id,
    'status', case p_decision when 'approve' then 'approved' else 'declined' end);
end;
$$;

-- ─── set_link_categories ─────────────────────────────────────────────────────

create function public.set_link_categories(p_link_id uuid, p_categories public.sharing_category[])
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link      public.family_links;
  v_org       uuid;
  v_cancelled integer := 0;
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_link from public.family_links where id = p_link_id for update;
  if not found or not private.is_sharing_decider(v_link.patient_id) then
    perform private.log_denied('access.denied', 'family_link', p_link_id, v_link.patient_id,
      jsonb_build_object('via', 'set_link_categories', 'code', 'NOT_ALLOWED'));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  if v_link.status <> 'approved' then
    return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_link.status);
  end if;
  if p_categories is null or cardinality(p_categories) = 0 then
    -- Sharing nothing is a revocation; make the person say so.
    return jsonb_build_object('error', 'NO_CATEGORIES');
  end if;

  update public.family_links set categories = p_categories where id = v_link.id;

  -- Taking away AI updates also stops drafts that were being prepared for them.
  if 'ai_updates' = any (v_link.categories) and not ('ai_updates' = any (p_categories)) then
    v_cancelled := private.cancel_drafts_for_link(v_link.id, 'AI updates no longer shared');
  end if;

  select org_id into v_org from public.patients where id = v_link.patient_id;
  perform private.audit(v_org, 'family_link.categories_changed', 'family_link', v_link.id, v_link.patient_id,
    jsonb_build_object('categories', v_link.categories), jsonb_build_object('categories', p_categories),
    jsonb_build_object('drafts_cancelled', v_cancelled));

  return jsonb_build_object('id', v_link.id, 'categories', p_categories, 'drafts_cancelled', v_cancelled);
end;
$$;

-- ─── revoke_family_link ──────────────────────────────────────────────────────

create function public.revoke_family_link(p_link_id uuid, p_reason text default null)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_link      public.family_links;
  v_org       uuid;
  v_cancelled integer;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_link from public.family_links where id = p_link_id for update;
  if not found or not private.is_sharing_decider(v_link.patient_id) then
    perform private.log_denied('access.denied', 'family_link', p_link_id, v_link.patient_id,
      jsonb_build_object('via', 'revoke_family_link', 'code', 'NOT_ALLOWED'));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  if v_link.status not in ('invited', 'approved') then
    return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_link.status);
  end if;

  -- Immediate: family_can() requires status 'approved', so the very next read is refused.
  update public.family_links set status = 'revoked', revoked_by = v_uid, revoked_at = now() where id = v_link.id;
  v_cancelled := private.cancel_drafts_for_link(v_link.id, 'Sharing revoked');
  update public.tasks set status = 'cancelled'
   where record_type = 'family_link' and record_id = v_link.id and status = 'open';

  select org_id into v_org from public.patients where id = v_link.patient_id;
  perform private.audit(v_org, 'family_link.revoked', 'family_link', v_link.id, v_link.patient_id,
    jsonb_build_object('status', v_link.status, 'categories', v_link.categories),
    jsonb_build_object('status', 'revoked'),
    jsonb_build_object('reason', nullif(trim(p_reason), ''), 'drafts_cancelled', v_cancelled));

  return jsonb_build_object('id', v_link.id, 'status', 'revoked', 'drafts_cancelled', v_cancelled);
end;
$$;

-- ─── set_independence_mode (FR-07) ───────────────────────────────────────────

create function public.set_independence_mode(
  p_patient_id        uuid,
  p_mode              public.independence_mode,
  p_representative_id uuid,
  p_document_ref      text,
  p_reason            text
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_patient public.patients;
  v_rep     public.profiles;
  v_new_rep uuid;
  v_reset   integer := 0;
  v_decider uuid;
  l         record;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_patient from public.patients where id = p_patient_id for update;
  if not found or not private.is_admin_of(v_patient.org_id) then
    perform private.log_denied('access.denied', 'patient', p_patient_id, p_patient_id,
      jsonb_build_object('via', 'set_independence_mode', 'code', 'NOT_ALLOWED'));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;

  if p_mode is null then
    return jsonb_build_object('error', 'INVALID_VALUE');
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    return jsonb_build_object('error', 'REASON_REQUIRED');
  end if;
  if length(trim(coalesce(p_document_ref, ''))) = 0 then
    return jsonb_build_object('error', 'DOCUMENT_REQUIRED');
  end if;

  if p_mode = 'represented' then
    select * into v_rep from public.profiles where id = p_representative_id;
    if not found or not v_rep.active or v_rep.org_id <> v_patient.org_id
       or v_rep.role not in ('family', 'patient') or v_rep.id = v_patient.user_id then
      return jsonb_build_object('error', 'INVALID_REPRESENTATIVE');
    end if;
    v_new_rep := v_rep.id;
  elsif p_mode = 'independent' then
    if v_patient.user_id is null then
      -- Nobody could approve sharing for a patient with no account.
      return jsonb_build_object('error', 'PATIENT_HAS_NO_ACCOUNT');
    end if;
    v_new_rep := null;
  end if;

  if p_mode = v_patient.independence_mode and v_new_rep is not distinct from v_patient.representative_user_id then
    return jsonb_build_object('error', 'NO_CHANGE');
  end if;

  update public.patients set
    independence_mode = p_mode,
    representative_user_id = v_new_rep,
    rep_document_ref = case when p_mode = 'represented' then trim(p_document_ref) else null end
  where id = p_patient_id;

  -- Approvals made by the previous decider no longer satisfy R1.2 (family_can
  -- already refuses them). Make that visible: put them back to 'invited' and
  -- ask the new decider to confirm. Categories are kept as the proposal.
  v_decider := private.sharing_decider(p_patient_id);
  for l in
    select * from public.family_links
    where patient_id = p_patient_id and status = 'approved' and approved_by is distinct from v_decider
    for update
  loop
    update public.family_links set
      status = 'invited', approved_by = null, approved_at = null, basis = null, decided_at = null,
      expires_at = now() + interval '14 days'
    where id = l.id;
    perform private.cancel_drafts_for_link(l.id, 'Decision-maker changed');
    insert into public.tasks
      (org_id, patient_id, kind, owner_id, record_type, record_id, due_at, priority_score, reason_text, dedupe_key, created_by)
    values
      (v_patient.org_id, p_patient_id, 'link_request', v_decider, 'family_link', l.id, now() + interval '14 days', 20,
       'Please confirm sharing for ' || v_patient.full_name || ' (decision-maker changed)',
       'link_request:' || l.id || ':' || now()::text, v_uid);
    v_reset := v_reset + 1;
  end loop;

  perform private.audit(v_patient.org_id, 'patient.independence_mode_changed', 'patient', p_patient_id, p_patient_id,
    jsonb_build_object('mode', v_patient.independence_mode, 'representative_user_id', v_patient.representative_user_id,
                       'document_ref', v_patient.rep_document_ref),
    jsonb_build_object('mode', p_mode, 'representative_user_id', v_new_rep, 'document_ref', trim(p_document_ref)),
    jsonb_build_object('reason', trim(p_reason), 'links_to_reconfirm', v_reset));

  return jsonb_build_object('id', p_patient_id, 'mode', p_mode, 'links_to_reconfirm', v_reset);
end;
$$;

-- ─── get_sharing_overview: the decider's "who can see what" ──────────────────

create function public.get_sharing_overview()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'patient_id', p.id,
           'patient_name', p.full_name,
           'acting_as', case when p.user_id = auth.uid() then 'self' else 'representative' end,
           'links', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', fl.id,
                      'name', coalesce(fu.full_name, fl.invited_email),
                      'email', coalesce(fu.email, fl.invited_email),
                      'has_account', fl.family_user_id is not null,
                      'relationship', fl.relationship,
                      'status', case when fl.status = 'invited' and fl.expires_at <= now() then 'expired'
                                     else fl.status::text end,
                      'categories', fl.categories,
                      'invited_by', ib.full_name,
                      'created_at', fl.created_at,
                      'expires_at', fl.expires_at,
                      'decided_at', fl.decided_at,
                      'revoked_at', fl.revoked_at)
                    order by fl.created_at desc)
             from public.family_links fl
             left join public.profiles fu on fu.id = fl.family_user_id
             left join public.profiles ib on ib.id = fl.invited_by
             where fl.patient_id = p.id
           ), '[]'::jsonb))
         order by p.full_name), '[]'::jsonb)
  from public.patients p
  where p.active and private.is_sharing_decider(p.id)
$$;

revoke all on function
  public.invite_family(uuid, text, text, public.sharing_category[]),
  public.decide_family_link(uuid, text, public.sharing_category[]),
  public.set_link_categories(uuid, public.sharing_category[]),
  public.revoke_family_link(uuid, text),
  public.set_independence_mode(uuid, public.independence_mode, uuid, text, text),
  public.get_sharing_overview()
from public, anon;
grant execute on function
  public.invite_family(uuid, text, text, public.sharing_category[]),
  public.decide_family_link(uuid, text, public.sharing_category[]),
  public.set_link_categories(uuid, public.sharing_category[]),
  public.revoke_family_link(uuid, text),
  public.set_independence_mode(uuid, public.independence_mode, uuid, text, text),
  public.get_sharing_overview()
to authenticated;
