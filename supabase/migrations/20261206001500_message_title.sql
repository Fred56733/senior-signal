-- 1500: a resident's own message reads "Message from Helen Brooks", not
-- "Message from Helen Brooks about Helen Brooks" (owner report 2026-12-06).
-- A family member's message still names both: "Message from Laura Brooks about
-- Helen Brooks". Only the title changes; access rules and the alert are as in 0400.

create or replace function public.send_message(p_patient_id uuid, p_text text)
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
          case when v_patient.user_id = v_uid then 'Message from ' || v_name
               else 'Message from ' || v_name || ' about ' || v_patient.full_name end, trim(p_text),
          v_owner, case when v_owner is null then 'admin' else 'caretaker' end::public.user_role, v_uid)
  returning id into v_alert;

  return jsonb_build_object('alert_id', v_alert);
end;
$$;
