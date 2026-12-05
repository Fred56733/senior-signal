-- Senior Signal — core loop server functions (Work item 4).
-- REVIEW REQUIRED: the brief requires the developer to review these state
-- machines line by line.
--
--   submit_check_in   I-01 / I-02. CheckIn state machine (design §7.5):
--                     pending -> completed | needs_help | missed;
--                     missed + later "ok" -> stays missed, late = true.
--                     One row per patient per local date. A second "ok" returns
--                     the existing record. "help" is always accepted and opens
--                     (or reuses) one urgent help alert with a 15-minute task.
--   transition_alert  I-08. Alert state machine: new -> in_progress -> resolved.
--                     Resolve requires a note (NOTE_REQUIRED). Anything else is
--                     INVALID_TRANSITION. Also enforced by a table trigger, so
--                     no server code path can skip a state.
--   R4 trigger        Medication refused or missed -> high alert owned by the
--                     nurse role, plus a nurse task and a copy task for each
--                     assigned caretaker. Same transaction as the entry, so the
--                     "within 1 minute" requirement is met by construction.
--   send_message      Patient or linked family -> caretaker (custom alert).
--   rsvp_appointment  Patient, or family with the appointments category.
--
-- Errors are returned as {"error": CODE} rather than raised, so a denial can
-- write its audit event and still commit.

-- ─── Helpers ─────────────────────────────────────────────────────────────────

create function private.org_today(p_org uuid)
returns date
language sql stable security definer set search_path = ''
as $$
  select (now() at time zone o.timezone)::date from public.organizations o where o.id = p_org
$$;

-- The caretaker who owns new work for a patient: earliest active assignment.
create function private.primary_caretaker(pid uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select a.caretaker_id
  from public.caretaker_assignments a
  join public.profiles p on p.id = a.caretaker_id and p.active
  where a.patient_id = pid and a.active_from <= now() and (a.active_to is null or a.active_to > now())
  order by a.active_from, a.created_at
  limit 1
$$;

revoke all on function private.org_today(uuid), private.primary_caretaker(uuid) from public, anon;
grant execute on function private.org_today(uuid), private.primary_caretaker(uuid) to authenticated;

-- ─── Alert state machine guard (table level) ─────────────────────────────────

create function public.alerts_guard_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'resolved' then
    raise exception 'INVALID_TRANSITION: resolved alerts are closed' using errcode = 'check_violation';
  end if;
  if new.status is distinct from old.status
     and not ((old.status = 'new' and new.status = 'in_progress')
           or (old.status = 'in_progress' and new.status = 'resolved')) then
    raise exception 'INVALID_TRANSITION: % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  if new.org_id is distinct from old.org_id or new.patient_id is distinct from old.patient_id
     or new.alert_type is distinct from old.alert_type or new.created_at is distinct from old.created_at then
    raise exception 'alert identity fields cannot change' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger alerts_guard_transition before update on public.alerts
  for each row execute function public.alerts_guard_transition();

-- ─── submit_check_in (I-01, I-02) ────────────────────────────────────────────

create function public.submit_check_in(
  p_patient_id      uuid,
  p_kind            text,                 -- 'ok' | 'help'
  p_mood            public.mood default null,
  p_took_medication boolean default null,
  p_notes           text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_role    public.user_role := private.my_role();
  v_patient public.patients;
  v_today   date;
  v_ci      public.check_ins;
  v_owner   uuid;
  v_alert   uuid;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;
  if p_kind is null or p_kind not in ('ok', 'help') then
    return jsonb_build_object('error', 'INVALID_VALUE');
  end if;

  select * into v_patient from public.patients where id = p_patient_id and active;
  -- Same answer for "no such patient" and "not yours", so IDs cannot be probed.
  if not found or not (private.is_own_patient(p_patient_id) or private.is_care_staff(p_patient_id)) then
    perform private.log_denied('access.denied', 'check_in', null, p_patient_id,
      jsonb_build_object('via', 'submit_check_in', 'code', 'NOT_OWN_PATIENT'));
    return jsonb_build_object('error', 'NOT_OWN_PATIENT');
  end if;

  v_today := private.org_today(v_patient.org_id);

  select * into v_ci from public.check_ins
  where patient_id = p_patient_id and check_in_date = v_today
  for update;

  if not found then
    insert into public.check_ins
      (patient_id, check_in_date, status, mood, took_medication, notes,
       submitted_by, submitted_by_role, submitted_at, created_by)
    values
      (p_patient_id, v_today, case p_kind when 'ok' then 'completed' else 'needs_help' end::public.check_in_status,
       p_mood, p_took_medication, p_notes, v_uid, v_role, now(), v_uid)
    returning * into v_ci;

  elsif v_ci.status = 'pending' then
    update public.check_ins set
      status = case p_kind when 'ok' then 'completed' else 'needs_help' end::public.check_in_status,
      mood = p_mood, took_medication = p_took_medication, notes = p_notes,
      submitted_by = v_uid, submitted_by_role = v_role, submitted_at = now()
    where id = v_ci.id
    returning * into v_ci;

  elsif v_ci.status = 'missed' and not v_ci.late then
    -- Late check-in: keep the missed record, mark it late, keep what they told us.
    update public.check_ins set
      late = true,
      mood = coalesce(p_mood, mood), took_medication = coalesce(p_took_medication, took_medication),
      notes = coalesce(p_notes, notes),
      submitted_by = v_uid, submitted_by_role = v_role, submitted_at = now()
    where id = v_ci.id
    returning * into v_ci;
  end if;
  -- completed / needs_help / already-late missed: the day's record is final.

  if p_kind = 'help' then
    select a.id into v_alert from public.alerts a
    where a.patient_id = p_patient_id and a.alert_type = 'help' and a.status <> 'resolved'
    order by a.created_at desc limit 1;

    if v_alert is null then
      v_owner := private.primary_caretaker(p_patient_id);
      insert into public.alerts
        (org_id, patient_id, alert_type, severity, title, message, owner_id, owner_role,
         source_record_type, source_record_id, created_by)
      values
        (v_patient.org_id, p_patient_id, 'help', 'urgent',
         v_patient.full_name || ' requested help',
         case when v_role = 'patient' then v_patient.full_name || ' tapped "I need help".'
              else 'Help requested on ' || v_patient.full_name || '''s behalf.' end
           || coalesce(' Note: ' || nullif(trim(p_notes), ''), ''),
         v_owner, case when v_owner is null then 'admin' else 'caretaker' end::public.user_role,
         'check_in', v_ci.id, v_uid)
      returning id into v_alert;

      insert into public.tasks
        (org_id, patient_id, kind, owner_id, owner_role, record_type, record_id, due_at,
         priority_score, reason_text, dedupe_key, created_by)
      values
        (v_patient.org_id, p_patient_id, 'alert', v_owner,
         case when v_owner is null then 'admin' else null end::public.user_role,
         'alert', v_alert, now() + interval '15 minutes', 100,
         'Urgent: ' || v_patient.full_name || ' requested help', 'alert:' || v_alert, v_uid);
    end if;
  end if;

  return jsonb_build_object(
    'check_in_id', v_ci.id,
    'status', v_ci.status,
    'late', v_ci.late,
    'alert_id', v_alert,
    'guidance', 'If this is an emergency, call 911 now.',
    'caretaker_phone', (select p.phone from public.profiles p where p.id = private.primary_caretaker(p_patient_id))
  );
end;
$$;

-- ─── transition_alert (I-08) ─────────────────────────────────────────────────

create function public.transition_alert(p_alert_id uuid, p_action text, p_note text default null)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_a   public.alerts;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_a from public.alerts where id = p_alert_id for update;
  -- coalesce: a NULL owner or role must count as "not allowed", never as unknown
  -- (NOT NULL is NULL, which an IF treats as false and would let the caller through).
  if not found or not coalesce(
       private.is_admin_of(v_a.org_id)
    or v_a.owner_id = v_uid
    or (v_a.patient_id is not null and private.is_assigned(v_a.patient_id))
    or (v_a.patient_id is not null and private.is_nurse_for(v_a.patient_id)
        and (v_a.alert_type = 'medication' or v_a.owner_role = 'nurse')),
     false) then
    perform private.log_denied('access.denied', 'alert', p_alert_id, v_a.patient_id,
      jsonb_build_object('via', 'transition_alert', 'code', 'NOT_ALLOWED', 'action', p_action));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;

  if p_action = 'start' then
    if v_a.status <> 'new' then
      return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_a.status);
    end if;
    update public.alerts
      set status = 'in_progress', started_by = v_uid, started_at = now()
    where id = v_a.id;
    return jsonb_build_object('id', v_a.id, 'status', 'in_progress');

  elsif p_action = 'resolve' then
    if v_a.status <> 'in_progress' then
      return jsonb_build_object('error', 'INVALID_TRANSITION', 'status', v_a.status);
    end if;
    if length(trim(coalesce(p_note, ''))) = 0 then
      return jsonb_build_object('error', 'NOTE_REQUIRED');
    end if;
    update public.alerts
      set status = 'resolved', resolved_by = v_uid, resolved_at = now(), resolution_note = trim(p_note)
    where id = v_a.id;
    update public.tasks
      set status = 'done', completed_by = v_uid, completed_at = now()
    where record_type = 'alert' and record_id = v_a.id and status = 'open';
    return jsonb_build_object('id', v_a.id, 'status', 'resolved');
  end if;

  return jsonb_build_object('error', 'INVALID_ACTION');
end;
$$;

-- ─── R4: medication refused or missed → nurse alert ──────────────────────────

create function private.on_care_status_entry()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_patient public.patients;
  v_med     public.medications;
  v_alert   uuid;
  v_ct      uuid;
begin
  if new.kind <> 'medication' or new.value not in ('refused', 'missed') then
    return new;
  end if;

  select * into v_patient from public.patients where id = new.patient_id;
  select * into v_med from public.medications where id = new.medication_id;

  insert into public.alerts
    (org_id, patient_id, alert_type, severity, title, message, owner_role,
     source_record_type, source_record_id, dedupe_key, created_by)
  values
    (v_patient.org_id, new.patient_id, 'medication', 'high',
     v_patient.full_name || ' ' || new.value || ' ' || coalesce(v_med.schedule_label || ' ', '') || 'medication',
     coalesce(v_med.name, 'Medication') || ' was ' || new.value || ' at ' ||
       to_char(new.observed_at at time zone (select o.timezone from public.organizations o where o.id = v_patient.org_id), 'HH12:MI AM') || '.',
     'nurse', 'care_status_entry', new.id, 'medication:' || new.id, new.created_by)
  on conflict (dedupe_key) do nothing
  returning id into v_alert;

  if v_alert is null then
    return new;
  end if;

  -- Owned by the nurse role (R4) ...
  insert into public.tasks (org_id, patient_id, kind, owner_role, record_type, record_id, due_at,
                            priority_score, reason_text, dedupe_key, created_by)
  values (v_patient.org_id, new.patient_id, 'alert', 'nurse', 'alert', v_alert, now() + interval '15 minutes',
          30, 'Medication ' || new.value || ' for ' || v_patient.full_name, 'alert:' || v_alert || ':nurse', new.created_by);

  -- ... with a copy in each assigned caretaker's queue.
  for v_ct in
    select a.caretaker_id from public.caretaker_assignments a
    where a.patient_id = new.patient_id and a.active_from <= now() and (a.active_to is null or a.active_to > now())
  loop
    insert into public.tasks (org_id, patient_id, kind, owner_id, record_type, record_id, due_at,
                              priority_score, reason_text, dedupe_key, created_by)
    values (v_patient.org_id, new.patient_id, 'alert', v_ct, 'alert', v_alert, now() + interval '15 minutes',
            30, 'Medication ' || new.value || ' for ' || v_patient.full_name, 'alert:' || v_alert || ':' || v_ct, new.created_by)
    on conflict (dedupe_key) do nothing;
  end loop;

  return new;
end;
$$;

create trigger care_status_medication_alert after insert on public.care_status_entries
  for each row execute function private.on_care_status_entry();

-- ─── send_message ────────────────────────────────────────────────────────────

create function public.send_message(p_patient_id uuid, p_text text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_name    text;
  v_patient public.patients;
  v_owner   uuid;
  v_alert   uuid;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;
  if length(trim(coalesce(p_text, ''))) = 0 or length(p_text) > 1000 then
    return jsonb_build_object('error', 'INVALID_VALUE');
  end if;
  select * into v_patient from public.patients where id = p_patient_id and active;
  if not found or not (private.is_own_patient(p_patient_id) or private.family_can(p_patient_id, null)) then
    perform private.log_denied('access.denied', 'message', null, p_patient_id,
      jsonb_build_object('via', 'send_message', 'code', 'NOT_LINKED'));
    return jsonb_build_object('error', 'NOT_LINKED');
  end if;

  select full_name into v_name from public.profiles where id = v_uid;
  v_owner := private.primary_caretaker(p_patient_id);

  insert into public.alerts (org_id, patient_id, alert_type, severity, title, message, owner_id, owner_role, created_by)
  values (v_patient.org_id, p_patient_id, 'custom', 'normal',
          'Message from ' || v_name || ' about ' || v_patient.full_name, trim(p_text),
          v_owner, case when v_owner is null then 'admin' else 'caretaker' end::public.user_role, v_uid)
  returning id into v_alert;

  return jsonb_build_object('alert_id', v_alert);
end;
$$;

-- ─── rsvp_appointment ────────────────────────────────────────────────────────

create function public.rsvp_appointment(p_appointment_id uuid, p_status text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ap  public.appointments;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;
  if p_status not in ('confirmed', 'declined') then
    return jsonb_build_object('error', 'INVALID_VALUE');
  end if;
  select * into v_ap from public.appointments where id = p_appointment_id and status = 'scheduled';
  if not found or not (private.is_own_patient(v_ap.patient_id) or private.family_can(v_ap.patient_id, 'appointments')) then
    perform private.log_denied('access.denied', 'appointment', p_appointment_id, v_ap.patient_id,
      jsonb_build_object('via', 'rsvp_appointment', 'code', 'CATEGORY_NOT_SHARED'));
    return jsonb_build_object('error', 'CATEGORY_NOT_SHARED');
  end if;
  update public.appointments set rsvp_status = p_status, rsvp_by = v_uid, rsvp_at = now()
  where id = v_ap.id;
  return jsonb_build_object('id', v_ap.id, 'rsvp_status', p_status);
end;
$$;

-- ─── Grants ──────────────────────────────────────────────────────────────────

revoke all on function public.submit_check_in(uuid, text, public.mood, boolean, text) from public, anon;
revoke all on function public.transition_alert(uuid, text, text) from public, anon;
revoke all on function public.send_message(uuid, text) from public, anon;
revoke all on function public.rsvp_appointment(uuid, text) from public, anon;
revoke all on function public.alerts_guard_transition() from public, anon, authenticated;
revoke all on function private.on_care_status_entry() from public, anon, authenticated;

grant execute on function public.submit_check_in(uuid, text, public.mood, boolean, text) to authenticated;
grant execute on function public.transition_alert(uuid, text, text) to authenticated;
grant execute on function public.send_message(uuid, text) to authenticated;
grant execute on function public.rsvp_appointment(uuid, text) to authenticated;
