-- Senior Signal — core schema (Work item 1)
-- Source: Assignment 2 Solution Design, §7.3 Information structures, §7.5 state machines.
--
-- Scope of this migration: tables, enums, constraints, indexes, timestamp stamping,
-- care-info history, and insert-only audit enforcement.
-- NOT in this migration (separate, reviewed migrations follow):
--   * RLS policies (item 2). RLS is ENABLED here on every table with no policies,
--     so the anon/authenticated roles can read and write nothing until policies land.
--   * Alert / check-in / family-link / draft state-machine triggers (items 4, 6, 7).
--   * Audit-writing triggers (item 8). Only the insert-only guard is here.
--   * Sweep scheduling with pg_cron (item 5).
--
-- Convention (NFR-07): every record carries id, created_by, created_at, updated_at.
-- created_by is NULL only when a system job (sweep, seed) wrote the row.
-- Append-only logs (audit_events, care_info_history, job_heartbeats) carry `at`
-- instead of updated_at because they are never updated.

-- ─── Enums ───────────────────────────────────────────────────────────────────

create type public.user_role         as enum ('admin', 'caretaker', 'nurse', 'patient', 'family');
create type public.independence_mode as enum ('independent', 'represented');
create type public.family_link_status as enum ('invited', 'approved', 'declined', 'revoked', 'expired');
create type public.sharing_category  as enum ('check_in', 'care_status', 'alerts', 'appointments', 'notes', 'ai_updates');
create type public.check_in_status   as enum ('pending', 'completed', 'needs_help', 'missed');
create type public.mood              as enum ('good', 'okay', 'not_great');
create type public.care_kind         as enum ('meal', 'medication', 'location');
create type public.note_type         as enum ('general', 'handover', 'incident');
create type public.note_visibility   as enum ('private', 'caretaker_only', 'family_visible', 'patient_visible');
create type public.alert_type        as enum ('help', 'missed_check_in', 'medication', 'custom');
create type public.alert_severity    as enum ('urgent', 'high', 'normal');
create type public.alert_status      as enum ('new', 'in_progress', 'resolved');
create type public.task_kind         as enum ('alert', 'draft_review', 'handover_ack', 'link_request', 'escalation');
create type public.task_status       as enum ('open', 'done', 'cancelled');
create type public.draft_purpose     as enum ('care_summary', 'family_update');
create type public.draft_status      as enum ('requested', 'pending_review', 'needs_manual', 'approved', 'rejected', 'cancelled');
create type public.audit_outcome     as enum ('success', 'denied', 'failed');

-- ─── Shared trigger functions ────────────────────────────────────────────────

-- Sets created_at/updated_at, defaults created_by to the caller, and stops
-- callers from rewriting who created a row or when.
create function public.stamp_record()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
    new.updated_at := new.created_at;
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- ─── Organizations and people ────────────────────────────────────────────────

create table public.organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  timezone   text not null default 'America/New_York',   -- check-in dates are local to this
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per auth user. Role lives here, not in client state.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  org_id     uuid not null references public.organizations (id),
  full_name  text not null check (length(trim(full_name)) > 0),
  email      text not null,
  role       public.user_role not null,
  phone      text,
  active     boolean not null default true,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_org_role_idx on public.profiles (org_id, role);

alter table public.organizations
  add constraint organizations_created_by_fkey foreign key (created_by) references public.profiles (id);

-- Patient (§7.3). user_id is the resident's own login, if they have one.
create table public.patients (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references public.organizations (id),
  user_id                uuid unique references public.profiles (id),
  first_name             text not null,
  last_name              text not null,
  full_name              text generated always as (first_name || ' ' || last_name) stored,
  date_of_birth          date not null,
  phone                  text,
  address                text,
  checkin_deadline       time not null default '10:00',
  grace_minutes          integer not null default 30 check (grace_minutes between 0 and 240),
  independence_mode      public.independence_mode not null default 'independent',
  representative_user_id uuid references public.profiles (id),
  rep_document_ref       text,
  active                 boolean not null default true,
  created_by             uuid references public.profiles (id),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  -- FR-07: a represented patient must have a documented representative.
  constraint patients_representation_documented check (
    independence_mode = 'independent'
    or (representative_user_id is not null and length(trim(coalesce(rep_document_ref, ''))) > 0)
  )
);
create index patients_org_idx on public.patients (org_id);

-- CaretakerAssignment (§7.3). Drives caretaker scope (FR-01).
create table public.caretaker_assignments (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients (id) on delete cascade,
  caretaker_id uuid not null references public.profiles (id),
  active_from  timestamptz not null default now(),
  active_to    timestamptz,
  created_by   uuid references public.profiles (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (active_to is null or active_to > active_from)
);
create unique index caretaker_assignments_one_open
  on public.caretaker_assignments (patient_id, caretaker_id) where active_to is null;
create index caretaker_assignments_caretaker_idx on public.caretaker_assignments (caretaker_id);

-- FamilyLink (§7.3). Takes effect only when approved by the patient (independent)
-- or the representative (represented). The "who may approve" rule is enforced in
-- the sharing RPC (item 6), not here.
create table public.family_links (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients (id) on delete cascade,
  family_user_id uuid references public.profiles (id),
  invited_email  text,
  relationship   text,
  status         public.family_link_status not null default 'invited',
  categories     public.sharing_category[] not null default '{}',
  invited_by     uuid references public.profiles (id),
  approved_by    uuid references public.profiles (id),
  approved_at    timestamptz,
  basis          text,          -- e.g. 'patient' or 'representative: <document ref>'
  decided_at     timestamptz,   -- approve / decline time
  revoked_by     uuid references public.profiles (id),
  revoked_at     timestamptz,
  expires_at     timestamptz not null default (now() + interval '14 days'),
  created_by     uuid references public.profiles (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (family_user_id is not null or invited_email is not null),
  check (status <> 'approved' or (approved_by is not null and approved_at is not null and basis is not null)),
  check (status <> 'revoked'  or (revoked_by  is not null and revoked_at  is not null))
);
-- At most one live link per patient and family member.
create unique index family_links_one_live
  on public.family_links (patient_id, family_user_id) where status in ('invited', 'approved');
create index family_links_family_idx on public.family_links (family_user_id);

-- ─── Care records ────────────────────────────────────────────────────────────

-- CareInfo (§7.3). One row per patient. Editable only by admins and caretakers (FR-10, via RLS).
create table public.care_info (
  patient_id              uuid primary key references public.patients (id) on delete cascade,
  conditions              text,
  medications_summary     text,
  allergies               text,
  primary_doctor          text,
  preferred_hospital      text,
  emergency_contact_name  text,
  emergency_contact_phone text,
  mobility_notes          text,
  instructions            text,
  created_by              uuid references public.profiles (id),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- CareInfo history row {field, prior_value, new_value, editor, at}. Written by trigger only.
create table public.care_info_history (
  id          bigint generated always as identity primary key,
  patient_id  uuid not null references public.patients (id) on delete cascade,
  field       text not null,
  prior_value text,
  new_value   text,
  editor      uuid references public.profiles (id),
  at          timestamptz not null default now()
);
create index care_info_history_patient_idx on public.care_info_history (patient_id, at desc);

create function public.record_care_info_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := to_jsonb(old);
  new_row jsonb := to_jsonb(new);
  k text;
begin
  for k in select jsonb_object_keys(new_row) loop
    continue when k in ('patient_id', 'created_by', 'created_at', 'updated_at');
    if old_row -> k is distinct from new_row -> k then
      insert into public.care_info_history (patient_id, field, prior_value, new_value, editor)
      values (new.patient_id, k, old_row ->> k, new_row ->> k, auth.uid());
    end if;
  end loop;
  return new;
end;
$$;

-- Scheduled medications, referenced by CareStatusEntry.medication_id (§7.3).
create table public.medications (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients (id) on delete cascade,
  name           text not null,
  dose_text      text,
  schedule_label text,           -- e.g. 'morning', 'evening'
  scheduled_time time,
  active         boolean not null default true,
  created_by     uuid references public.profiles (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index medications_patient_idx on public.medications (patient_id);

-- CheckIn (§7.3). Unique per patient and date. A late check-in after "missed"
-- keeps the missed status and sets late = true (enforced by the item 4 trigger).
create table public.check_ins (
  id                uuid primary key default gen_random_uuid(),
  patient_id        uuid not null references public.patients (id) on delete cascade,
  check_in_date     date not null,
  status            public.check_in_status not null default 'pending',
  mood              public.mood,
  took_medication   boolean,
  notes             text,
  submitted_by      uuid references public.profiles (id),
  submitted_by_role public.user_role,
  submitted_at      timestamptz,
  late              boolean not null default false,
  created_by        uuid references public.profiles (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (patient_id, check_in_date),
  check (status not in ('completed', 'needs_help') or submitted_at is not null)
);

-- CareStatusEntry (§7.3, FR-11).
create table public.care_status_entries (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients (id) on delete cascade,
  kind          public.care_kind not null,
  value         text not null,
  meal_slot     text check (meal_slot in ('breakfast', 'lunch', 'dinner', 'snack')),
  medication_id uuid references public.medications (id),
  observed_at   timestamptz not null default now(),
  notes         text,
  created_by    uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint care_status_value_matches_kind check (
       (kind = 'meal'       and value in ('eaten', 'partly', 'skipped') and meal_slot is not null and medication_id is null)
    or (kind = 'medication' and value in ('given', 'refused', 'missed') and medication_id is not null and meal_slot is null)
    or (kind = 'location'   and value in ('on_site', 'signed_out', 'returned') and meal_slot is null and medication_id is null)
  )
);
create index care_status_patient_idx on public.care_status_entries (patient_id, observed_at desc);

-- Note (§7.3, FR-08). Visibility is required; default caretaker_only.
create table public.notes (
  id         uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  body       text not null check (length(trim(body)) > 0),
  note_type  public.note_type not null default 'general',
  visibility public.note_visibility not null default 'caretaker_only',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notes_patient_idx on public.notes (patient_id, created_at desc);

-- Appointments (kept from the prototype; 'appointments' is a sharing category).
create table public.appointments (
  id                    uuid primary key default gen_random_uuid(),
  patient_id            uuid not null references public.patients (id) on delete cascade,
  title                 text not null,
  doctor_name           text,
  location              text,
  starts_at             timestamptz not null,
  notes                 text,
  transportation_needed boolean not null default false,
  rsvp_status           text not null default 'pending' check (rsvp_status in ('pending', 'confirmed', 'declined')),
  rsvp_by               uuid references public.profiles (id),
  rsvp_at               timestamptz,
  created_by            uuid references public.profiles (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index appointments_patient_idx on public.appointments (patient_id, starts_at);

-- Reminders (kept from the prototype; recurrence is deferred per the brief).
create table public.reminders (
  id               uuid primary key default gen_random_uuid(),
  patient_id       uuid not null references public.patients (id) on delete cascade,
  title            text not null,
  reminder_type    text not null default 'custom'
                   check (reminder_type in ('medication', 'appointment', 'daily_task', 'hydration', 'meal', 'exercise', 'custom')),
  remind_on        date not null,
  remind_at        time not null,
  repeat_frequency text not null default 'once' check (repeat_frequency in ('once', 'daily', 'weekly', 'monthly')),
  notes            text,
  notify_patient   boolean not null default true,
  notify_family    boolean not null default false,
  status           text not null default 'active' check (status in ('active', 'completed', 'skipped', 'inactive')),
  created_by       uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index reminders_patient_idx on public.reminders (patient_id, remind_on);

-- ─── Work: alerts and tasks ──────────────────────────────────────────────────

-- Alert (§7.3). patient_id is nullable only for system alerts (e.g. sweep heartbeat down).
create table public.alerts (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id),
  patient_id         uuid references public.patients (id) on delete cascade,
  alert_type         public.alert_type not null,
  severity           public.alert_severity not null,
  title              text not null,
  message            text,
  status             public.alert_status not null default 'new',
  owner_id           uuid references public.profiles (id),
  owner_role         public.user_role,       -- e.g. 'nurse' for medication alerts (R4)
  started_by         uuid references public.profiles (id),
  started_at         timestamptz,
  resolved_by        uuid references public.profiles (id),
  resolved_at        timestamptz,
  resolution_note    text,
  escalated_at       timestamptz,
  source_record_type text,
  source_record_id   uuid,
  dedupe_key         text unique,            -- idempotency for sweep and rules (I-09)
  created_by         uuid references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- FR-05: resolution requires a note.
  constraint alerts_resolution_note_required check (
    status <> 'resolved'
    or (resolved_at is not null and length(trim(coalesce(resolution_note, ''))) > 0)
  )
);
create index alerts_org_status_idx on public.alerts (org_id, status, severity);
create index alerts_patient_idx on public.alerts (patient_id, created_at desc);

-- Task (§7.3). Every open task has an owner (person or role) and a due time.
create table public.tasks (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id),
  patient_id     uuid references public.patients (id) on delete cascade,
  kind           public.task_kind not null,
  owner_id       uuid references public.profiles (id),
  owner_role     public.user_role,
  record_type    text,
  record_id      uuid,
  due_at         timestamptz not null,
  status         public.task_status not null default 'open',
  priority_score integer not null default 0,
  reason_text    text,
  dedupe_key     text unique,
  completed_by   uuid references public.profiles (id),
  completed_at   timestamptz,
  created_by     uuid references public.profiles (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (owner_id is not null or owner_role is not null)
);
create index tasks_owner_open_idx on public.tasks (owner_id, status, due_at);
create index tasks_org_open_idx on public.tasks (org_id, status, due_at);

-- ─── AI drafts ───────────────────────────────────────────────────────────────

-- AIDraft (§7.3, FR-13). Never visible to family until approved; original text kept on edit.
create table public.ai_drafts (
  id               uuid primary key default gen_random_uuid(),
  patient_id       uuid not null references public.patients (id) on delete cascade,
  purpose          public.draft_purpose not null,
  recipient_id     uuid references public.profiles (id),
  family_link_id   uuid references public.family_links (id),
  status           public.draft_status not null default 'requested',
  text             text,
  original_text    text,
  statements       jsonb not null default '[]'::jsonb,   -- [{text, source_ids[]}]
  checks           jsonb not null default '{}'::jsonb,   -- {source_ok, prohibited_hits[]}
  input_record_ids uuid[] not null default '{}',
  model_version    text,
  prompt_version   text,
  attempt_count    integer not null default 0,
  reviewer_id      uuid references public.profiles (id),
  reviewed_at      timestamptz,
  reason           text,          -- rejection or cancellation reason
  published_at     timestamptz,
  created_by       uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (purpose <> 'family_update' or (recipient_id is not null and family_link_id is not null)),
  check (status <> 'rejected' or length(trim(coalesce(reason, ''))) > 0),
  check (status <> 'approved' or (reviewer_id is not null and reviewed_at is not null))
);
create index ai_drafts_patient_idx on public.ai_drafts (patient_id, created_at desc);
create index ai_drafts_recipient_idx on public.ai_drafts (recipient_id, status);

-- ─── Config, heartbeats, audit ───────────────────────────────────────────────

-- RuleConfig (§7.3, NFR-11). Versioned; exactly one active version per organization.
create table public.rule_configs (
  id                       uuid primary key default gen_random_uuid(),
  org_id                   uuid not null references public.organizations (id),
  version                  integer not null,
  is_active                boolean not null default false,
  grace_minutes            integer not null default 30,
  escalation_minutes       integer not null default 15,
  handover_ack_hours       integer not null default 2,
  heartbeat_stale_minutes  integer not null default 10,
  score_weights            jsonb not null default
    '{"missed_check_in":40,"medication_refused_or_missed":30,"meals_skipped_2plus":20,"open_alert":15,"appointment_today":10}'::jsonb,
  prompt_version           text not null default 'family-update-v1',
  prohibited_terms         text[] not null default '{}',
  drafting_enabled         boolean not null default true,     -- R6 stop rule flag
  rejection_rate_threshold numeric(4,3) not null default 0.200,
  approved_by              uuid references public.profiles (id),
  approved_at              timestamptz,
  created_by               uuid references public.profiles (id),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (org_id, version)
);
create unique index rule_configs_one_active on public.rule_configs (org_id) where is_active;

-- Sweep heartbeat (R2 step 4, NFR-15).
create table public.job_heartbeats (
  id       bigint generated always as identity primary key,
  job_name text not null,
  ran_at   timestamptz not null default now(),
  counts   jsonb not null default '{}'::jsonb
);
create index job_heartbeats_job_idx on public.job_heartbeats (job_name, ran_at desc);

-- AuditEvent (§7.3). Insert-only (FR-16, NFR-07).
create table public.audit_events (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  org_id      uuid references public.organizations (id),
  actor_id    uuid references public.profiles (id),
  actor_role  public.user_role,
  action      text not null,
  record_type text,
  record_id   uuid,
  patient_id  uuid references public.patients (id) on delete set null,
  prior_value jsonb,
  new_value   jsonb,
  outcome     public.audit_outcome not null default 'success',
  detail      jsonb
);
create index audit_events_at_idx on public.audit_events (at desc);
create index audit_events_patient_idx on public.audit_events (patient_id, at desc);
create index audit_events_actor_idx on public.audit_events (actor_id, at desc);

create function public.audit_events_insert_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_events is insert-only (% refused)', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger audit_events_no_update before update on public.audit_events
  for each row execute function public.audit_events_insert_only();
create trigger audit_events_no_delete before delete on public.audit_events
  for each row execute function public.audit_events_insert_only();
create trigger audit_events_no_truncate before truncate on public.audit_events
  for each statement execute function public.audit_events_insert_only();

revoke update, delete, truncate on public.audit_events from public, anon, authenticated;

-- ─── Triggers: stamping and history ──────────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array[
    'organizations', 'profiles', 'patients', 'caretaker_assignments', 'family_links',
    'care_info', 'medications', 'check_ins', 'care_status_entries', 'notes',
    'appointments', 'reminders', 'alerts', 'tasks', 'ai_drafts', 'rule_configs'
  ] loop
    execute format(
      'create trigger %I before insert or update on public.%I
         for each row execute function public.stamp_record()',
      t || '_stamp', t);
  end loop;
end;
$$;

create trigger care_info_history_on_update after update on public.care_info
  for each row execute function public.record_care_info_history();

-- ─── Row Level Security: on everywhere, deny by default ─────────────────────
-- Policies are added in the item 2 migration. Until then only the service role
-- (server-side) can read or write.

do $$
declare t text;
begin
  foreach t in array array[
    'organizations', 'profiles', 'patients', 'caretaker_assignments', 'family_links',
    'care_info', 'care_info_history', 'medications', 'check_ins', 'care_status_entries',
    'notes', 'appointments', 'reminders', 'alerts', 'tasks', 'ai_drafts',
    'rule_configs', 'job_heartbeats', 'audit_events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;
