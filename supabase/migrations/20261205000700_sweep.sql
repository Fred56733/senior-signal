-- Senior Signal — missed check-in sweep, heartbeat watchdog, escalation (item 5).
-- REVIEW REQUIRED: the brief requires the developer to review the sweep line by line.
--
--   private.sweep_missed_check_ins(now)   R2. Every 5 minutes. For each active
--       patient whose local deadline + grace has passed today with no check-in
--       (or a still-pending one): mark the day 'missed', open ONE high alert for
--       the primary caretaker (admin if none) and ONE task. Idempotent: the
--       check-in is unique per patient and date, and the alert and task carry
--       dedupe keys, so a second run (or two overlapping runs) adds nothing.
--       Writes a job_heartbeats row on every run, including runs that find nothing.
--
--   private.escalate_stale_alerts(now)    Urgent or high alerts still 'new'
--       after rule_configs.escalation_minutes (default 15) get escalated_at set
--       and an 'escalation' task for the admin role. Status is not changed:
--       the alert state machine stays new -> in_progress -> resolved.
--
--   private.check_sweep_heartbeat(now)    If the sweep has not written a
--       heartbeat for heartbeat_stale_minutes (default 10), open one urgent
--       alert and task for the admin of each organization. One alert per outage
--       (the dedupe key names the last heartbeat seen).
--
-- All three run as the database owner from pg_cron. They live in the private
-- schema, which the API does not expose, and clients have no EXECUTE on them.
--
-- Honest limit: the watchdog runs on the same pg_cron as the sweep. If pg_cron
-- itself stops, or the database is down, nothing raises the alarm. That needs
-- an outside monitor, which this prototype does not have.

-- ─── Settings ────────────────────────────────────────────────────────────────

-- Active rule config for an org, falling back to the column defaults when an
-- org has none yet.
-- Returns a row of NULLs when the org has no active config; callers coalesce
-- each field with the documented default.
create function private.active_rules(p_org uuid)
returns public.rule_configs
language plpgsql stable security definer set search_path = ''
as $$
declare
  v public.rule_configs;
begin
  select * into v from public.rule_configs where org_id = p_org and is_active;
  return v;
end;
$$;

-- ─── R2: missed check-in sweep ──────────────────────────────────────────────

create function private.sweep_missed_check_ins(p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  r          record;
  v_local    timestamp;
  v_today    date;
  v_ci       public.check_ins;
  v_owner    uuid;
  v_alert    uuid;
  v_checked  integer := 0;
  v_marked   integer := 0;
  v_alerts   integer := 0;
begin
  for r in
    select p.*, o.timezone
    from public.patients p
    join public.organizations o on o.id = p.org_id
    where p.active
    order by p.id
  loop
    v_checked := v_checked + 1;
    v_local := p_now at time zone r.timezone;
    v_today := v_local::date;

    -- Not overdue yet. Date + time avoids wrap-around when deadline + grace
    -- passes midnight (then the day simply never becomes overdue).
    if v_local < v_today + r.checkin_deadline + make_interval(mins => r.grace_minutes) then
      continue;
    end if;

    -- Create the day's record as missed, or move a pending one to missed.
    -- completed / needs_help / missed records are left exactly as they are.
    insert into public.check_ins (patient_id, check_in_date, status)
    values (r.id, v_today, 'missed')
    on conflict (patient_id, check_in_date) do nothing
    returning * into v_ci;

    if v_ci.id is not null then
      v_marked := v_marked + 1;
    else
      update public.check_ins set status = 'missed'
      where patient_id = r.id and check_in_date = v_today and status = 'pending'
      returning * into v_ci;
      if v_ci.id is not null then
        v_marked := v_marked + 1;
      else
        select * into v_ci from public.check_ins where patient_id = r.id and check_in_date = v_today;
      end if;
    end if;

    if v_ci.status <> 'missed' then
      continue;
    end if;

    -- One alert per patient per day, whatever the number of runs.
    v_owner := private.primary_caretaker(r.id);
    v_alert := null;
    insert into public.alerts
      (org_id, patient_id, alert_type, severity, title, message, owner_id, owner_role,
       source_record_type, source_record_id, dedupe_key, created_at)
    values
      (r.org_id, r.id, 'missed_check_in', 'high',
       r.full_name || ' missed today''s check-in',
       'No check-in by ' || to_char(date '2000-01-01' + r.checkin_deadline, 'HH12:MI AM') || ' (plus '
         || r.grace_minutes || ' minutes grace). Please call or visit.',
       v_owner, case when v_owner is null then 'admin' else 'caretaker' end::public.user_role,
       'check_in', v_ci.id, 'missed_check_in:' || r.id || ':' || v_today, p_now)
    on conflict (dedupe_key) do nothing
    returning id into v_alert;

    if v_alert is not null then
      v_alerts := v_alerts + 1;
      insert into public.tasks
        (org_id, patient_id, kind, owner_id, owner_role, record_type, record_id, due_at,
         priority_score, reason_text, dedupe_key)
      values
        (r.org_id, r.id, 'alert', v_owner,
         case when v_owner is null then 'admin' else null end::public.user_role,
         'alert', v_alert, p_now + interval '15 minutes', 40,
         'Missed check-in: ' || r.full_name, 'alert:' || v_alert)
      on conflict (dedupe_key) do nothing;
    end if;
  end loop;

  insert into public.job_heartbeats (job_name, ran_at, counts)
  values ('missed_checkin_sweep', p_now,
          jsonb_build_object('patients_checked', v_checked, 'marked_missed', v_marked, 'alerts_created', v_alerts));

  return jsonb_build_object('patients_checked', v_checked, 'marked_missed', v_marked, 'alerts_created', v_alerts);
end;
$$;

-- ─── Escalation of stale urgent/high alerts ─────────────────────────────────

create function private.escalate_stale_alerts(p_now timestamptz default now())
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  a       record;
  v_count integer := 0;
begin
  for a in
    select al.*, p.full_name as patient_name
    from public.alerts al
    left join public.patients p on p.id = al.patient_id
    where al.status = 'new'
      and al.severity in ('urgent', 'high')
      and al.escalated_at is null
      and al.created_at <= p_now - make_interval(mins => coalesce((private.active_rules(al.org_id)).escalation_minutes, 15))
    order by al.created_at
    for update of al skip locked
  loop
    update public.alerts set escalated_at = p_now where id = a.id;

    insert into public.tasks
      (org_id, patient_id, kind, owner_role, record_type, record_id, due_at,
       priority_score, reason_text, dedupe_key)
    values
      (a.org_id, a.patient_id, 'escalation', 'admin', 'alert', a.id, p_now + interval '10 minutes',
       case a.severity when 'urgent' then 100 else 60 end,
       'Escalated: "' || a.title || '" has not been picked up in '
         || coalesce((private.active_rules(a.org_id)).escalation_minutes, 15) || ' minutes',
       'escalation:' || a.id)
    on conflict (dedupe_key) do nothing;

    insert into public.audit_events
      (org_id, actor_id, actor_role, action, record_type, record_id, patient_id, prior_value, new_value, detail)
    values
      (a.org_id, null, null, 'alert.escalated', 'alert', a.id, a.patient_id,
       jsonb_build_object('escalated_at', null), jsonb_build_object('escalated_at', p_now),
       jsonb_build_object('via', 'escalate_stale_alerts', 'severity', a.severity));

    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ─── Heartbeat watchdog ─────────────────────────────────────────────────────

create function private.check_sweep_heartbeat(p_now timestamptz default now())
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  o       record;
  v_last  timestamptz;
  v_stale integer;
  v_alert uuid;
  v_count integer := 0;
begin
  select max(ran_at) into v_last from public.job_heartbeats where job_name = 'missed_checkin_sweep';

  for o in select id from public.organizations loop
    v_stale := coalesce((private.active_rules(o.id)).heartbeat_stale_minutes, 10);
    if v_last is not null and v_last > p_now - make_interval(mins => v_stale) then
      continue;
    end if;

    v_alert := null;
    insert into public.alerts
      (org_id, patient_id, alert_type, severity, title, message, owner_role, dedupe_key, created_at)
    values
      (o.id, null, 'custom', 'urgent',
       'Missed check-in sweep has stopped',
       case when v_last is null then 'The sweep has never reported in.'
            else 'No heartbeat since ' || to_char(v_last at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC. '
       end || 'Missed check-ins are not being detected until it runs again.',
       'admin',
       'heartbeat:missed_checkin_sweep:' || o.id || ':' || coalesce(v_last::text, 'never'), p_now)
    on conflict (dedupe_key) do nothing
    returning id into v_alert;

    if v_alert is not null then
      insert into public.tasks
        (org_id, kind, owner_role, record_type, record_id, due_at, priority_score, reason_text, dedupe_key)
      values
        (o.id, 'alert', 'admin', 'alert', v_alert, p_now + interval '10 minutes', 100,
         'System: missed check-in sweep has stopped', 'alert:' || v_alert);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function
  private.active_rules(uuid),
  private.sweep_missed_check_ins(timestamptz),
  private.escalate_stale_alerts(timestamptz),
  private.check_sweep_heartbeat(timestamptz)
from public, anon, authenticated;

-- Admins can see when the sweep last ran (admin dashboard health line).
create function public.sweep_status()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when private.my_role() = 'admin' then
    jsonb_build_object(
      'last_run', (select max(ran_at) from public.job_heartbeats where job_name = 'missed_checkin_sweep'),
      'stale_minutes', coalesce((private.active_rules(private.my_org())).heartbeat_stale_minutes, 10))
  else jsonb_build_object('error', 'NOT_ALLOWED') end
$$;
revoke all on function public.sweep_status() from public, anon;
grant execute on function public.sweep_status() to authenticated;

-- ─── Schedule (hosted only) ─────────────────────────────────────────────────
-- pg_cron exists on Supabase but not in the local test database (PGlite), so
-- the schedule is created only where the extension is available. Tests call
-- the functions directly with a chosen "now".
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('missed-checkin-sweep', '*/5 * * * *',
      $$select private.sweep_missed_check_ins()$$);
    perform cron.schedule('alert-escalation', '* * * * *',
      $$select private.escalate_stale_alerts()$$);
    perform cron.schedule('sweep-heartbeat-check', '* * * * *',
      $$select private.check_sweep_heartbeat()$$);
    -- First run now, so the watchdog has a heartbeat to compare against.
    perform private.sweep_missed_check_ins();
  end if;
end
$do$;
