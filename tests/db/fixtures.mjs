// Synthetic test fixtures that follow the design's residents (Assignment 2, FR table):
//   Robert Miller (independent) — daughter Susan approved for check_in + appointments.
//   Helen Brooks (independent)  — daughter Laura approved for check_in, care_status,
//                                 alerts, notes. Son Mark invited, NOT approved.
//   Frank Romano (represented)  — POA Gina is his documented representative.
// Plus: caretaker Maria (all three), caretaker Dan (Robert only), nurse Nina, admin Alex,
// a forged link (approved by a caretaker, not the patient), and a second organization.

export const U = {
  admin:  'a0000000-0000-0000-0000-000000000001',
  maria:  'a0000000-0000-0000-0000-000000000002',
  dan:    'a0000000-0000-0000-0000-000000000003',
  nurse:  'a0000000-0000-0000-0000-000000000004',
  robert: 'a0000000-0000-0000-0000-000000000005',
  helen:  'a0000000-0000-0000-0000-000000000006',
  susan:  'a0000000-0000-0000-0000-000000000007',
  laura:  'a0000000-0000-0000-0000-000000000008',
  mark:   'a0000000-0000-0000-0000-000000000009',
  gina:   'a0000000-0000-0000-0000-00000000000a',
  eve:    'a0000000-0000-0000-0000-00000000000b',
  admin2: 'a0000000-0000-0000-0000-00000000000c',
}
export const ORG = 'b0000000-0000-0000-0000-000000000001'
export const ORG2 = 'b0000000-0000-0000-0000-000000000002'
// The facility's date (America/New_York), for SQL the test runs as superuser. Never use
// current_date: it is the database's date, which differs from the facility's between
// 7 pm and midnight New York time. npm run test:tz checks this at any hour.
export const TODAY = `private.org_today('${ORG}')`
export const P = {
  robert: 'c0000000-0000-0000-0000-000000000001',
  helen:  'c0000000-0000-0000-0000-000000000002',
  frank:  'c0000000-0000-0000-0000-000000000003',
  other:  'c0000000-0000-0000-0000-000000000004',
}
export const MED_HELEN = 'd0000000-0000-0000-0000-000000000001'

export const FIXTURES = `
insert into auth.users (id, email) values
  ('${U.admin}','admin@ss.test'), ('${U.maria}','maria@ss.test'), ('${U.dan}','dan@ss.test'),
  ('${U.nurse}','nina@ss.test'), ('${U.robert}','robert@ss.test'), ('${U.helen}','helen@ss.test'),
  ('${U.susan}','susan@ss.test'), ('${U.laura}','laura@ss.test'), ('${U.mark}','mark@ss.test'),
  ('${U.gina}','gina@ss.test'), ('${U.eve}','eve@ss.test'), ('${U.admin2}','admin2@other.test');

insert into public.organizations (id, name) values
  ('${ORG}', 'Synthetic Pines Assisted Living'), ('${ORG2}', 'Other Facility');

insert into public.profiles (id, org_id, full_name, email, role) values
  ('${U.admin}', '${ORG}', 'Alex Admin',      'admin@ss.test',  'admin'),
  ('${U.maria}', '${ORG}', 'Maria Caretaker', 'maria@ss.test',  'caretaker'),
  ('${U.dan}',   '${ORG}', 'Dan Caretaker',   'dan@ss.test',    'caretaker'),
  ('${U.nurse}', '${ORG}', 'Nina Nurse',      'nina@ss.test',   'nurse'),
  ('${U.robert}','${ORG}', 'Robert Miller',   'robert@ss.test', 'patient'),
  ('${U.helen}', '${ORG}', 'Helen Brooks',    'helen@ss.test',  'patient'),
  ('${U.susan}', '${ORG}', 'Susan Miller',    'susan@ss.test',  'family'),
  ('${U.laura}', '${ORG}', 'Laura Brooks',    'laura@ss.test',  'family'),
  ('${U.mark}',  '${ORG}', 'Mark Brooks',     'mark@ss.test',   'family'),
  ('${U.gina}',  '${ORG}', 'Gina Romano',     'gina@ss.test',   'family'),
  ('${U.eve}',   '${ORG}', 'Eve Forged',      'eve@ss.test',    'family'),
  ('${U.admin2}','${ORG2}','Other Admin',     'admin2@other.test','admin');

insert into public.patients (id, org_id, user_id, first_name, last_name, date_of_birth,
                             independence_mode, representative_user_id, rep_document_ref) values
  ('${P.robert}', '${ORG}',  '${U.robert}', 'Robert', 'Miller', '1948-03-10', 'independent', null, null),
  ('${P.helen}',  '${ORG}',  '${U.helen}',  'Helen',  'Brooks', '1943-06-21', 'independent', null, null),
  ('${P.frank}',  '${ORG}',  null,          'Frank',  'Romano', '1946-11-02', 'represented', '${U.gina}', 'POA-2026-014'),
  ('${P.other}',  '${ORG2}', null,          'Zed',    'Other',  '1940-01-01', 'independent', null, null);

insert into public.caretaker_assignments (patient_id, caretaker_id) values
  ('${P.robert}', '${U.maria}'), ('${P.helen}', '${U.maria}'), ('${P.frank}', '${U.maria}'),
  ('${P.robert}', '${U.dan}');
-- An ended assignment must grant nothing: Dan used to cover Helen.
insert into public.caretaker_assignments (patient_id, caretaker_id, active_from, active_to) values
  ('${P.helen}', '${U.dan}', now() - interval '30 days', now() - interval '1 day');

insert into public.family_links (patient_id, family_user_id, relationship, status, categories,
                                 approved_by, approved_at, basis) values
  ('${P.robert}', '${U.susan}', 'daughter', 'approved', '{check_in,appointments}', '${U.robert}', now(), 'patient'),
  ('${P.helen}',  '${U.laura}', 'daughter', 'approved', '{check_in,care_status,alerts,notes}', '${U.helen}', now(), 'patient'),
  -- forged: approved by a caretaker instead of the patient → must grant nothing (R1.2)
  ('${P.helen}',  '${U.eve}',   'friend',   'approved', '{check_in,care_status,alerts,notes,appointments,ai_updates}', '${U.maria}', now(), 'patient');
insert into public.family_links (patient_id, family_user_id, relationship, status, categories) values
  ('${P.helen}',  '${U.mark}',  'son',      'invited',  '{check_in}');

insert into public.care_info (patient_id, conditions, allergies) values
  ('${P.helen}', 'Type 2 diabetes', 'Penicillin'),
  ('${P.robert}', 'Hypertension', 'None'),
  ('${P.frank}', 'Mild cognitive impairment', 'None');

insert into public.medications (id, patient_id, name, schedule_label) values
  ('${MED_HELEN}', '${P.helen}', 'Metformin', 'evening');

insert into public.check_ins (patient_id, check_in_date, status, mood, submitted_at) values
  ('${P.helen}',  ${TODAY}, 'completed', 'good', now()),
  ('${P.robert}', ${TODAY}, 'completed', 'okay', now());

-- The refused medication below creates Helen's nurse alert + tasks via the R4 trigger.
insert into public.care_status_entries (patient_id, kind, value, meal_slot, medication_id, created_by) values
  ('${P.helen}', 'meal',       'skipped', 'lunch', null,           '${U.maria}'),
  ('${P.helen}', 'medication', 'refused', null,    '${MED_HELEN}', '${U.maria}'),
  ('${P.helen}', 'location',   'signed_out', null, null,           '${U.maria}');

insert into public.notes (patient_id, body, visibility, created_by) values
  ('${P.helen}',  'HELEN-PRIVATE maria scratch note',     'private',         '${U.maria}'),
  ('${P.helen}',  'HELEN-STAFF caretaker only note',      'caretaker_only',  '${U.maria}'),
  ('${P.helen}',  'HELEN-FAMILY family visible note',     'family_visible',  '${U.maria}'),
  ('${P.helen}',  'HELEN-PATIENT patient visible note',   'patient_visible', '${U.maria}'),
  ('${P.robert}', 'ROBERT-PRIVATE dan scratch note',      'private',         '${U.dan}'),
  ('${P.robert}', 'ROBERT-STAFF caretaker only note',     'caretaker_only',  '${U.dan}');

insert into public.appointments (patient_id, title, starts_at) values
  ('${P.helen}',  'Helen eye exam', now() + interval '2 days'),
  ('${P.robert}', 'Robert cardiology', now() + interval '3 days');

insert into public.reminders (patient_id, title, remind_on, remind_at) values
  ('${P.helen}', 'Drink water', ${TODAY}, '14:00');

insert into public.alerts (org_id, patient_id, alert_type, severity, title, owner_role) values
  ('${ORG}', '${P.helen}',  'missed_check_in', 'high', 'Helen missed check-in', 'caretaker'),
  ('${ORG}', '${P.robert}', 'help',            'urgent', 'Robert requested help', 'caretaker'),
  ('${ORG}', null,          'custom',          'high', 'Sweep heartbeat missing', 'admin'),
  ('${ORG2}','${P.other}',  'help',            'urgent', 'Other org alert', 'caretaker');

insert into public.tasks (org_id, patient_id, kind, owner_id, owner_role, due_at) values
  ('${ORG}', '${P.helen}', 'alert', '${U.maria}', null, now() + interval '15 minutes'),
  ('${ORG}', '${P.helen}', 'link_request', '${U.helen}', null, now() + interval '1 day');

insert into public.ai_drafts (patient_id, purpose, recipient_id, family_link_id, status, text,
                              reviewer_id, reviewed_at, published_at)
select '${P.helen}', 'family_update', '${U.laura}', fl.id, 'approved', 'HELEN-DRAFT approved update', '${U.maria}', now(), now()
from public.family_links fl where fl.family_user_id = '${U.laura}';
insert into public.ai_drafts (patient_id, purpose, recipient_id, family_link_id, status, text)
select '${P.robert}', 'family_update', '${U.susan}', fl.id, 'pending_review', 'ROBERT-DRAFT pending'
from public.family_links fl where fl.family_user_id = '${U.susan}';

insert into public.rule_configs (org_id, version, is_active) values ('${ORG}', 1, true);
insert into public.audit_events (org_id, action) values ('${ORG}', 'fixture.event'), ('${ORG2}', 'other.org.event');
`
