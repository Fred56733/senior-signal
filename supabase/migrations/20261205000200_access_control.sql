-- Senior Signal — access control (Work item 2, FR-01, FR-06, FR-08, rule R1)
-- REVIEW REQUIRED: the brief requires the developer to review these policies line by line.
--
-- Access model (who sees what). Every policy below applies to the `authenticated`
-- role only; `anon` has no policies, so it sees nothing.
--
--   admin      Everything for patients in their own organization, except other
--              people's private notes. Reads the audit log and heartbeats.
--   caretaker  Only patients with an active CaretakerAssignment: record, care info,
--              medications, check-ins, care status, notes (not others' private),
--              appointments, reminders, alerts, family links, AI drafts.
--   nurse      (Wellness director, design §2.) Every patient in their organization,
--              limited to health oversight: patient row, care info, care-info
--              history, medications, check-ins, care-status entries, and alerts of
--              type medication or help, or owned by the nurse role.
--              NOT: notes, appointments, reminders, family links, AI drafts.
--   patient    Own record only: patient row, care info, medications, check-ins,
--              care status, appointments, reminders, notes marked patient_visible
--              or family_visible, own family links (to manage sharing).
--   family     NO direct read of patients or care_info. Reads only through
--              approved family links (rule R1): a link that is approved, approved
--              by the right person (patient if independent, representative if
--              represented), and only rows in the link's categories. Notes need
--              the notes category AND visibility = family_visible. Patient name
--              comes from the my_family_patients() / get_family_view() RPCs, which
--              return only approved categories (absent, not hidden).
--   representative (e.g. Frank's POA) The represented patient's row and family
--              links, so they can manage sharing. Other data only through their
--              own family link, like any family member.
--
-- Writes allowed directly from the client (everything else goes through RPCs or
-- Edge Functions in later items, so the state machines can be enforced):
--   notes (assigned staff; edit own only), care_status_entries (assigned staff),
--   care_info + medications (admin and assigned caretakers, FR-10),
--   appointments + reminders (assigned staff), patients + assignments (admin),
--   rule_configs (admin), own profile name/phone.
--   No client deletes anywhere: records are deactivated, ended, or resolved.
--
-- Denied-access logging (honest scope):
--   LOGGED:     get_patient_record() and get_family_view() write an
--               'access.denied' audit event and return an error object instead of
--               raising, so the audit insert commits.
--   NOT LOGGED: direct table reads (REST / supabase-js select, search). RLS
--               silently filters those rows, Postgres gives no hook for "a row was
--               hidden", and a failed statement rolls back any trigger. The app
--               therefore opens individual records through the logged RPCs.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ─── Helper functions ────────────────────────────────────────────────────────
-- SECURITY DEFINER so policies can look across tables without recursing into
-- each other's RLS. Each one only answers a yes/no question about auth.uid().

create function private.my_role()
returns public.user_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.active
$$;

create function private.my_org()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select p.org_id from public.profiles p where p.id = auth.uid() and p.active
$$;

create function private.is_admin_of(target_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'admin' and p.org_id = target_org
  )
$$;

-- Admin of the patient's organization.
create function private.is_admin_for(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.patients pt
    join public.profiles p on p.org_id = pt.org_id
    where pt.id = pid and p.id = auth.uid() and p.active and p.role = 'admin'
  )
$$;

-- Caretaker with an assignment that is active right now.
create function private.is_assigned(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.caretaker_assignments a
    join public.profiles p on p.id = a.caretaker_id
    where a.patient_id = pid
      and a.caretaker_id = auth.uid()
      and p.active and p.role = 'caretaker'
      and a.active_from <= now()
      and (a.active_to is null or a.active_to > now())
  )
$$;

create function private.is_nurse_for(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.patients pt
    join public.profiles p on p.org_id = pt.org_id
    where pt.id = pid and p.id = auth.uid() and p.active and p.role = 'nurse'
  )
$$;

create function private.is_own_patient(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.patients pt
    join public.profiles p on p.id = pt.user_id
    where pt.id = pid and pt.user_id = auth.uid() and p.active and p.role = 'patient'
  )
$$;

create function private.is_representative(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.patients pt
    join public.profiles p on p.id = pt.representative_user_id
    where pt.id = pid
      and pt.independence_mode = 'represented'
      and pt.representative_user_id = auth.uid()
      and p.active
  )
$$;

-- Admin of the patient's org, or the assigned caretaker.
create function private.is_care_staff(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_admin_for(pid) or private.is_assigned(pid)
$$;

-- Rule R1 steps 1-3. cat = null means "any approved category".
create function private.family_can(pid uuid, cat public.sharing_category)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.family_links fl
    join public.patients pt on pt.id = fl.patient_id
    join public.profiles me on me.id = fl.family_user_id
    where fl.patient_id = pid
      and fl.family_user_id = auth.uid()
      and me.active and me.role = 'family'
      and fl.status = 'approved'                                   -- R1.1
      and (                                                        -- R1.2
            (pt.independence_mode = 'independent' and fl.approved_by = pt.user_id)
         or (pt.independence_mode = 'represented' and fl.approved_by = pt.representative_user_id)
      )
      and (cat is null or cat = any (fl.categories))               -- R1.3
  )
$$;

-- Who may see a profile row (names and phone numbers for display).
create function private.can_see_profile(target uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select
    target = auth.uid()
    -- admins: everyone in their org
    or exists (select 1 from public.profiles t where t.id = target and private.is_admin_of(t.org_id))
    -- caretakers and nurses: staff colleagues in their org
    or exists (
      select 1 from public.profiles t
      where t.id = target and t.role in ('admin', 'caretaker', 'nurse')
        and private.my_role() in ('caretaker', 'nurse') and t.org_id = private.my_org()
    )
    -- care staff: the patient, representative, and linked family of patients they serve
    or exists (
      select 1 from public.patients pt
      where (pt.user_id = target or pt.representative_user_id = target) and private.is_care_staff(pt.id)
    )
    or exists (
      select 1 from public.family_links fl
      where fl.family_user_id = target and private.is_care_staff(fl.patient_id)
    )
    -- patients, representatives, and approved family: the caretakers assigned to that patient
    or exists (
      select 1 from public.caretaker_assignments a
      where a.caretaker_id = target
        and a.active_from <= now() and (a.active_to is null or a.active_to > now())
        and (private.is_own_patient(a.patient_id)
             or private.is_representative(a.patient_id)
             or private.family_can(a.patient_id, null))
    )
    -- patients and representatives: people linked to their record (to manage sharing)
    or exists (
      select 1 from public.family_links fl
      where fl.family_user_id = target
        and (private.is_own_patient(fl.patient_id) or private.is_representative(fl.patient_id))
    )
$$;

-- Insert one denied-access audit event. Used by the logged RPCs below.
create function private.log_denied(
  p_action text, p_record_type text, p_record_id uuid, p_patient_id uuid, p_detail jsonb
)
returns void
language sql volatile security definer set search_path = ''
as $$
  insert into public.audit_events
    (org_id, actor_id, actor_role, action, record_type, record_id, patient_id, outcome, detail)
  values
    (private.my_org(), auth.uid(), private.my_role(), p_action, p_record_type, p_record_id,
     -- only link the audit row to a patient that exists, so probing random IDs still logs
     (select pt.id from public.patients pt where pt.id = p_patient_id),
     'denied', p_detail)
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- ─── Column-level write limits ───────────────────────────────────────────────
-- Independence mode and representative fields change only through the
-- admin-only RPC (item 6, FR-07). Role, org, email, and active flag on profiles
-- change only server-side.

revoke update on public.patients from authenticated;
grant update (first_name, last_name, date_of_birth, phone, address,
              checkin_deadline, grace_minutes, active)
  on public.patients to authenticated;

revoke update on public.profiles from authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

-- No client deletes on any table.
revoke delete, truncate on all tables in schema public from anon, authenticated;

-- ─── Policies ────────────────────────────────────────────────────────────────

-- organizations
create policy org_select on public.organizations for select to authenticated
  using (id = private.my_org());

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (private.can_see_profile(id));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- patients (family: no direct access; see RPCs)
create policy patients_select on public.patients for select to authenticated
  using (
    private.is_care_staff(id) or private.is_nurse_for(id)
    or private.is_own_patient(id) or private.is_representative(id)
  );
create policy patients_insert_admin on public.patients for insert to authenticated
  with check (private.is_admin_of(org_id));
create policy patients_update_admin on public.patients for update to authenticated
  using (private.is_admin_for(id)) with check (private.is_admin_of(org_id));

-- caretaker_assignments
create policy assignments_select on public.caretaker_assignments for select to authenticated
  using (caretaker_id = auth.uid() or private.is_admin_for(patient_id) or private.is_nurse_for(patient_id));
create policy assignments_insert_admin on public.caretaker_assignments for insert to authenticated
  with check (private.is_admin_for(patient_id));
create policy assignments_update_admin on public.caretaker_assignments for update to authenticated
  using (private.is_admin_for(patient_id)) with check (private.is_admin_for(patient_id));

-- family_links (writes only through the sharing RPCs, item 6)
-- Family see only their own APPROVED links, so an invited-but-unapproved
-- relative (Helen's son) sees nothing at all.
create policy family_links_select on public.family_links for select to authenticated
  using (
    private.is_care_staff(patient_id)
    or private.is_own_patient(patient_id)
    or private.is_representative(patient_id)
    or (family_user_id = auth.uid() and status = 'approved')
  );

-- care_info (FR-10: editable by admins and caretakers only)
create policy care_info_select on public.care_info for select to authenticated
  using (private.is_care_staff(patient_id) or private.is_nurse_for(patient_id) or private.is_own_patient(patient_id));
create policy care_info_insert on public.care_info for insert to authenticated
  with check (private.is_care_staff(patient_id));
create policy care_info_update on public.care_info for update to authenticated
  using (private.is_care_staff(patient_id)) with check (private.is_care_staff(patient_id));

create policy care_info_history_select on public.care_info_history for select to authenticated
  using (private.is_care_staff(patient_id) or private.is_nurse_for(patient_id));

-- medications
create policy medications_select on public.medications for select to authenticated
  using (private.is_care_staff(patient_id) or private.is_nurse_for(patient_id) or private.is_own_patient(patient_id));
create policy medications_insert on public.medications for insert to authenticated
  with check (private.is_care_staff(patient_id));
create policy medications_update on public.medications for update to authenticated
  using (private.is_care_staff(patient_id)) with check (private.is_care_staff(patient_id));

-- check_ins (writes through submit_check_in RPC, item 4)
create policy check_ins_select on public.check_ins for select to authenticated
  using (
    private.is_care_staff(patient_id) or private.is_nurse_for(patient_id)
    or private.is_own_patient(patient_id) or private.family_can(patient_id, 'check_in')
  );

-- care_status_entries (FR-11)
create policy care_status_select on public.care_status_entries for select to authenticated
  using (
    private.is_care_staff(patient_id) or private.is_nurse_for(patient_id)
    or private.is_own_patient(patient_id) or private.family_can(patient_id, 'care_status')
  );
create policy care_status_insert on public.care_status_entries for insert to authenticated
  with check (private.is_care_staff(patient_id) and created_by = auth.uid());

-- notes (FR-08). Private: author only. caretaker_only: care staff only.
-- patient_visible: + the patient. family_visible: + the patient + family with notes.
create policy notes_select on public.notes for select to authenticated
  using (
    case visibility
      when 'private'         then created_by = auth.uid() and private.is_care_staff(patient_id)
      when 'caretaker_only'  then private.is_care_staff(patient_id)
      when 'patient_visible' then private.is_care_staff(patient_id) or private.is_own_patient(patient_id)
      when 'family_visible'  then private.is_care_staff(patient_id) or private.is_own_patient(patient_id)
                                  or private.family_can(patient_id, 'notes')
      else false
    end
  );
create policy notes_insert on public.notes for insert to authenticated
  with check (private.is_care_staff(patient_id) and created_by = auth.uid());
create policy notes_update_author on public.notes for update to authenticated
  using (created_by = auth.uid() and private.is_care_staff(patient_id))
  with check (created_by = auth.uid() and private.is_care_staff(patient_id));

-- appointments
create policy appointments_select on public.appointments for select to authenticated
  using (
    private.is_care_staff(patient_id) or private.is_own_patient(patient_id)
    or private.family_can(patient_id, 'appointments')
  );
create policy appointments_insert on public.appointments for insert to authenticated
  with check (private.is_care_staff(patient_id));
create policy appointments_update on public.appointments for update to authenticated
  using (private.is_care_staff(patient_id)) with check (private.is_care_staff(patient_id));

-- reminders
create policy reminders_select on public.reminders for select to authenticated
  using (private.is_care_staff(patient_id) or private.is_own_patient(patient_id));
create policy reminders_insert on public.reminders for insert to authenticated
  with check (private.is_care_staff(patient_id));
create policy reminders_update on public.reminders for update to authenticated
  using (private.is_care_staff(patient_id)) with check (private.is_care_staff(patient_id));

-- alerts (transitions through RPC, item 4). Patients do not read alert rows.
create policy alerts_select on public.alerts for select to authenticated
  using (
    private.is_admin_of(org_id)
    or owner_id = auth.uid()
    or (patient_id is not null and private.is_assigned(patient_id))
    or (patient_id is not null and private.is_nurse_for(patient_id)
        and (alert_type in ('medication', 'help') or owner_role = 'nurse'))
    or (patient_id is not null and private.family_can(patient_id, 'alerts'))
  );

-- tasks (writes through RPCs)
create policy tasks_select on public.tasks for select to authenticated
  using (
    owner_id = auth.uid()
    or (owner_role = private.my_role() and org_id = private.my_org() and owner_id is null)
    or private.is_admin_of(org_id)
  );

-- ai_drafts (FR-13: family sees only approved drafts addressed to them, with ai_updates)
create policy ai_drafts_select on public.ai_drafts for select to authenticated
  using (
    private.is_care_staff(patient_id)
    or (recipient_id = auth.uid() and status = 'approved'
        and private.family_can(patient_id, 'ai_updates'))
  );

-- rule_configs
create policy rule_configs_select on public.rule_configs for select to authenticated
  using (org_id = private.my_org() and private.my_role() in ('admin', 'caretaker', 'nurse'));
create policy rule_configs_insert_admin on public.rule_configs for insert to authenticated
  with check (private.is_admin_of(org_id));
create policy rule_configs_update_admin on public.rule_configs for update to authenticated
  using (private.is_admin_of(org_id)) with check (private.is_admin_of(org_id));

-- job_heartbeats (system-wide sweep health)
create policy job_heartbeats_select_admin on public.job_heartbeats for select to authenticated
  using (private.my_role() = 'admin');

-- audit_events (read-only for admins; written only by SECURITY DEFINER code)
create policy audit_select_admin on public.audit_events for select to authenticated
  using (private.is_admin_of(org_id));

-- ─── Logged read RPCs ────────────────────────────────────────────────────────

-- Open one patient record (staff, nurse, patient, representative).
-- Out of scope → logs access.denied and returns {"error":"NOT_IN_SCOPE"}.
create function public.get_patient_record(p_patient_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  if not (private.is_care_staff(p_patient_id) or private.is_nurse_for(p_patient_id)
          or private.is_own_patient(p_patient_id) or private.is_representative(p_patient_id)) then
    perform private.log_denied('access.denied', 'patient', p_patient_id, p_patient_id,
                               jsonb_build_object('via', 'get_patient_record', 'code', 'NOT_IN_SCOPE'));
    return jsonb_build_object('error', 'NOT_IN_SCOPE');
  end if;

  select jsonb_build_object(
           'patient', to_jsonb(pt),
           -- representatives manage sharing; they do not get care info through this call
           'care_info', case when private.is_representative(p_patient_id)
                               and not (private.is_care_staff(p_patient_id) or private.is_nurse_for(p_patient_id))
                             then null else to_jsonb(ci) end)
    into result
  from public.patients pt
  left join public.care_info ci on ci.patient_id = pt.id
  where pt.id = p_patient_id;

  return result;
end;
$$;

-- Patients this family member has an approved link to, with the categories.
create function public.my_family_patients()
returns table (patient_id uuid, full_name text, relationship text, categories public.sharing_category[])
language sql stable security definer set search_path = ''
as $$
  select pt.id, pt.full_name, fl.relationship, fl.categories
  from public.family_links fl
  join public.patients pt on pt.id = fl.patient_id
  where fl.family_user_id = auth.uid()
    and private.family_can(pt.id, null)
$$;

-- I-07 getFamilyView. Returns only approved categories: keys for other
-- categories are absent from the response. Requesting a category that is not
-- approved is refused and logged; no link at all → NOT_LINKED, logged.
create function public.get_family_view(
  p_patient_id uuid,
  p_categories public.sharing_category[] default null   -- null = all approved
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  link     public.family_links;
  wanted   public.sharing_category[];
  refused  public.sharing_category[];
  result   jsonb;
  since    timestamptz := now() - interval '7 days';
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  if not private.family_can(p_patient_id, null) then
    perform private.log_denied('access.denied', 'family_view', null, p_patient_id,
                               jsonb_build_object('via', 'get_family_view', 'code', 'NOT_LINKED',
                                                  'requested', p_categories));
    return jsonb_build_object('error', 'NOT_LINKED');
  end if;

  select * into link from public.family_links fl
  where fl.patient_id = p_patient_id and fl.family_user_id = auth.uid() and fl.status = 'approved';

  wanted  := coalesce(p_categories, link.categories);
  refused := array(select c from unnest(wanted) c where not (c = any (link.categories)));

  if cardinality(refused) > 0 then
    perform private.log_denied('access.denied', 'family_view', link.id, p_patient_id,
                               jsonb_build_object('via', 'get_family_view', 'code', 'CATEGORY_NOT_SHARED',
                                                  'refused', refused));
  end if;

  wanted := array(select c from unnest(wanted) c where c = any (link.categories));

  select jsonb_build_object('id', pt.id, 'full_name', pt.full_name)
    into result from public.patients pt where pt.id = p_patient_id;
  result := jsonb_build_object('patient', result, 'categories', to_jsonb(wanted));

  if 'check_in' = any (wanted) then
    result := result || jsonb_build_object('check_ins', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'date', c.check_in_date, 'status', c.status,
                                          'late', c.late, 'submitted_at', c.submitted_at)
                       order by c.check_in_date desc)
      from public.check_ins c where c.patient_id = p_patient_id and c.check_in_date >= (since)::date), '[]'::jsonb));
  end if;

  if 'care_status' = any (wanted) then
    result := result || jsonb_build_object('care_status', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'value', e.value,
                                          'meal_slot', e.meal_slot, 'medication', m.schedule_label,
                                          'observed_at', e.observed_at)
                       order by e.observed_at desc)
      from public.care_status_entries e
      left join public.medications m on m.id = e.medication_id
      where e.patient_id = p_patient_id and e.observed_at >= since), '[]'::jsonb));
  end if;

  if 'alerts' = any (wanted) then
    result := result || jsonb_build_object('alerts', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'type', a.alert_type, 'severity', a.severity,
                                          'title', a.title, 'status', a.status, 'created_at', a.created_at)
                       order by a.created_at desc)
      from public.alerts a
      where a.patient_id = p_patient_id and (a.status <> 'resolved' or a.created_at >= since)), '[]'::jsonb));
  end if;

  if 'appointments' = any (wanted) then
    result := result || jsonb_build_object('appointments', coalesce((
      select jsonb_agg(jsonb_build_object('id', ap.id, 'title', ap.title, 'starts_at', ap.starts_at,
                                          'location', ap.location, 'transportation_needed', ap.transportation_needed,
                                          'rsvp_status', ap.rsvp_status)
                       order by ap.starts_at)
      from public.appointments ap
      where ap.patient_id = p_patient_id and ap.starts_at >= now() - interval '1 day'), '[]'::jsonb));
  end if;

  if 'notes' = any (wanted) then
    result := result || jsonb_build_object('notes', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'created_at', n.created_at)
                       order by n.created_at desc)
      from public.notes n
      where n.patient_id = p_patient_id and n.visibility = 'family_visible'), '[]'::jsonb));
  end if;

  if 'ai_updates' = any (wanted) then
    result := result || jsonb_build_object('ai_updates', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'text', d.text, 'published_at', d.published_at)
                       order by d.published_at desc)
      from public.ai_drafts d
      where d.patient_id = p_patient_id and d.recipient_id = auth.uid() and d.status = 'approved'), '[]'::jsonb));
  end if;

  if cardinality(refused) > 0 then
    result := result || jsonb_build_object('refused', to_jsonb(refused));
  end if;

  return result;
end;
$$;

revoke all on function public.get_patient_record(uuid) from public, anon;
revoke all on function public.my_family_patients() from public, anon;
revoke all on function public.get_family_view(uuid, public.sharing_category[]) from public, anon;
grant execute on function public.get_patient_record(uuid) to authenticated;
grant execute on function public.my_family_patients() to authenticated;
grant execute on function public.get_family_view(uuid, public.sharing_category[]) to authenticated;
