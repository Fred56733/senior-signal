-- Item 8: audit log written by the database itself (FR-16, NFR-07).
--
-- Already audited by the RPCs that make the change (migrations 0200-0900):
--   access.denied (every logged RPC), family_link.* (sharing), ai_draft.* and
--   ai.drafting_* (AI updates), alert.escalated (sweep), user.* (admin).
-- Added here, as triggers, so no code path can skip them:
--   auth.login            successful sign-in (Supabase Auth stamps last_sign_in_at)
--   auth.login_failed     reported by the login page (see log_failed_login below)
--   check_in.recorded     a check-in's status is set or changes (patient, staff or sweep)
--   alert.created / alert.started / alert.resolved / alert.reopened
--   note.created / note.visibility_changed / note.edited
--   audit.tamper_refused  any UPDATE or DELETE on audit_events
--
-- Every entry has the actor (auth.uid(), or null = system), the time, and for
-- changes the prior and new values. Note bodies and check-in free text are never
-- copied into the log: admins can read the log, and a private note must stay private.

-- ─── Generic writer for triggers ─────────────────────────────────────────────

create function private.audit_as(
  p_actor uuid, p_org uuid, p_action text, p_record_type text, p_record_id uuid, p_patient uuid,
  p_prior jsonb, p_new jsonb, p_outcome public.audit_outcome default 'success', p_detail jsonb default null)
returns void
language sql volatile security definer set search_path = ''
as $$
  insert into public.audit_events
    (org_id, actor_id, actor_role, action, record_type, record_id, patient_id, prior_value, new_value, outcome, detail)
  values
    (p_org,
     (select p.id from public.profiles p where p.id = p_actor),     -- FK-safe: unknown ids become null
     (select p.role from public.profiles p where p.id = p_actor),
     p_action, p_record_type, p_record_id, p_patient, p_prior, p_new, p_outcome, p_detail)
$$;
revoke all on function private.audit_as(uuid, uuid, text, text, uuid, uuid, jsonb, jsonb, public.audit_outcome, jsonb)
  from public, anon, authenticated;

-- ─── Logins ──────────────────────────────────────────────────────────────────
-- Supabase Auth sets auth.users.last_sign_in_at on every successful sign-in.
-- auth.uid() is not set inside Auth's own connection, so the actor is the user row.

create function private.on_auth_sign_in()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.last_sign_in_at is not null and new.last_sign_in_at is distinct from old.last_sign_in_at then
    perform private.audit_as(new.id, (select p.org_id from public.profiles p where p.id = new.id),
      'auth.login', 'profile', (select p.id from public.profiles p where p.id = new.id), null,
      null, null, 'success', jsonb_build_object('method', 'password'));
  end if;
  return new;
end;
$$;
revoke all on function private.on_auth_sign_in() from public, anon, authenticated;

create trigger audit_sign_in after update of last_sign_in_at on auth.users
  for each row execute function private.on_auth_sign_in();

-- Failed sign-ins. Supabase Auth does not tell the database about them on this
-- plan, so the login page reports them. HONEST LIMIT: anyone can call this, so an
-- entry means "a failed sign-in was reported", not proof of one. It never says
-- whether the account exists, and it stops recording past 10 reports per email
-- per 10 minutes and 300 in total per 10 minutes, so it cannot flood the log.
create function public.log_failed_login(p_email text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(left(coalesce(p_email, ''), 254)));
  v_prof  public.profiles;
begin
  if v_email = '' then return; end if;
  if (select count(*) from public.audit_events
      where action = 'auth.login_failed' and at > now() - interval '10 minutes') >= 300 then
    return;
  end if;
  if (select count(*) from public.audit_events
      where action = 'auth.login_failed' and at > now() - interval '10 minutes'
        and detail->>'email' = v_email) >= 10 then
    return;
  end if;
  select * into v_prof from public.profiles where lower(email) = v_email;
  perform private.audit_as(null, v_prof.org_id, 'auth.login_failed', 'profile', v_prof.id, null,
    null, null, 'failed',
    jsonb_build_object('email', v_email, 'known_account', v_prof.id is not null, 'reported_by', 'login page'));
end;
$$;
revoke all on function public.log_failed_login(text) from public;
grant execute on function public.log_failed_login(text) to anon, authenticated;

create index audit_events_action_at_idx on public.audit_events (action, at desc);

-- ─── Check-ins ───────────────────────────────────────────────────────────────

create function private.on_check_in_audit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- 'pending' rows are placeholders. Log when a real status is set or changes, and
  -- when a late check-in is added to a missed day (status stays 'missed', late = true).
  if new.status = 'pending' or (tg_op = 'UPDATE'
       and new.status is not distinct from old.status
       and new.late is not distinct from old.late
       and new.submitted_at is not distinct from old.submitted_at) then
    return new;
  end if;
  perform private.audit_as(auth.uid(), (select org_id from public.patients where id = new.patient_id),
    'check_in.recorded', 'check_in', new.id, new.patient_id,
    case when tg_op = 'UPDATE' then jsonb_build_object('status', old.status, 'late', old.late) end,
    jsonb_build_object('status', new.status, 'date', new.check_in_date, 'late', new.late,
                       'submitted_by_role', new.submitted_by_role));
  return new;
end;
$$;
revoke all on function private.on_check_in_audit() from public, anon, authenticated;

create trigger check_ins_audit after insert or update of status, late, submitted_at on public.check_ins
  for each row execute function private.on_check_in_audit();

-- ─── Alerts ──────────────────────────────────────────────────────────────────

create function private.on_alert_audit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit_as(auth.uid(), new.org_id, 'alert.created', 'alert', new.id, new.patient_id,
      null, jsonb_build_object('status', new.status, 'type', new.alert_type, 'severity', new.severity,
                               'owner_role', new.owner_role));
  elsif new.status is distinct from old.status then
    perform private.audit_as(auth.uid(), new.org_id,
      case new.status when 'in_progress' then 'alert.started'
                      when 'resolved'    then 'alert.resolved'
                      else 'alert.reopened' end,
      'alert', new.id, new.patient_id,
      jsonb_build_object('status', old.status),
      jsonb_build_object('status', new.status) ||
        case when new.status = 'resolved' then jsonb_build_object('has_note', new.resolution_note is not null)
             else '{}'::jsonb end);
  end if;
  return new;
end;
$$;
revoke all on function private.on_alert_audit() from public, anon, authenticated;

create trigger alerts_audit after insert or update of status on public.alerts
  for each row execute function private.on_alert_audit();

-- ─── Notes ───────────────────────────────────────────────────────────────────

create function private.on_note_audit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := (select org_id from public.patients where id = new.patient_id);
begin
  if tg_op = 'INSERT' then
    perform private.audit_as(auth.uid(), v_org, 'note.created', 'note', new.id, new.patient_id,
      null, jsonb_build_object('visibility', new.visibility, 'type', new.note_type));
    return new;
  end if;
  if new.visibility is distinct from old.visibility then
    perform private.audit_as(auth.uid(), v_org, 'note.visibility_changed', 'note', new.id, new.patient_id,
      jsonb_build_object('visibility', old.visibility), jsonb_build_object('visibility', new.visibility));
  end if;
  if new.body is distinct from old.body then
    perform private.audit_as(auth.uid(), v_org, 'note.edited', 'note', new.id, new.patient_id,
      jsonb_build_object('length', length(old.body)), jsonb_build_object('length', length(new.body)));
  end if;
  return new;
end;
$$;
revoke all on function private.on_note_audit() from public, anon, authenticated;

create trigger notes_audit after insert or update of visibility, body on public.notes
  for each row execute function private.on_note_audit();

-- ─── audit_events: edits and deletes are refused AND logged ──────────────────
-- Before: a row trigger raised an error. That refused the change but also rolled
-- back anything it tried to log, so attempts left no trace (decision 2026-12-05).
-- Now, two layers still refuse, and neither raises:
--   1. RLS: signed-in users get no UPDATE or DELETE policy, so no row matches.
--   2. A BEFORE ROW trigger returns NULL, so not even the service role, the
--      dashboard SQL editor or the table owner changes a row.
-- A BEFORE STATEMENT trigger fires once per attempt, even when no row matches,
-- and records who tried. The caller sees "0 rows changed".
-- TRUNCATE cannot be skipped without an error, so it still raises (unlogged).

drop trigger audit_events_no_update on public.audit_events;
drop trigger audit_events_no_delete on public.audit_events;

create function private.audit_events_refuse_row()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  return null;   -- skip this row: audit entries never change
end;
$$;

create function private.audit_events_log_attempt()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.audit_as(auth.uid(), private.my_org(), 'audit.tamper_refused', 'audit_event', null, null,
    null, null, 'denied',
    jsonb_build_object('operation', lower(tg_op), 'db_role', coalesce(nullif(current_setting('role', true), 'none'), session_user), 'code', 'INSERT_ONLY'));
  return null;
end;
$$;
revoke all on function private.audit_events_refuse_row(), private.audit_events_log_attempt()
  from public, anon, authenticated;

create trigger audit_events_refuse_update before update on public.audit_events
  for each row execute function private.audit_events_refuse_row();
create trigger audit_events_refuse_delete before delete on public.audit_events
  for each row execute function private.audit_events_refuse_row();
create trigger audit_events_log_update before update on public.audit_events
  for each statement execute function private.audit_events_log_attempt();
create trigger audit_events_log_delete before delete on public.audit_events
  for each statement execute function private.audit_events_log_attempt();

-- Signed-in users may *send* an update or delete so the attempt reaches the
-- statement trigger and is logged. No UPDATE/DELETE policy exists, so RLS matches
-- no rows. Anonymous callers still get a permission error. TRUNCATE stays revoked.
grant update, delete on public.audit_events to authenticated;
