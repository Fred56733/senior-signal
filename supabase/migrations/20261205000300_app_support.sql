-- Senior Signal — support for switching the app to Supabase (items 1 and 4).

-- 1. Appointments are cancelled, not deleted (no client deletes anywhere).
alter table public.appointments
  add column status text not null default 'scheduled' check (status in ('scheduled', 'cancelled'));

-- 2. Audit rows must never be modified, so a patient referenced by the audit log
--    cannot be hard-deleted. Make that explicit instead of failing inside the
--    insert-only trigger via ON DELETE SET NULL. Patients are deactivated instead.
alter table public.audit_events drop constraint audit_events_patient_id_fkey;
alter table public.audit_events
  add constraint audit_events_patient_id_fkey
  foreign key (patient_id) references public.patients (id) on delete restrict;

-- 3. Realtime: stream row changes for the tables the app watches (FR-03:
--    an urgent alert reaches the caretaker's device within 10 seconds).
--    Supabase Realtime applies the same RLS policies to these events.
--    Guarded so the local test database (no Realtime) can apply this file too.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.alerts, public.check_ins, public.care_status_entries, public.notes,
      public.tasks, public.family_links, public.appointments, public.ai_drafts;
  end if;
end;
$$;
