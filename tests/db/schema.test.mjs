// Work item 1 — schema constraints from the design (§7.3). Run: npm run test:db
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb } from './harness.mjs'
import { FIXTURES, U, P, ORG, MED_HELEN, TODAY } from './fixtures.mjs'

let db
before(async () => {
  db = await freshDb()
  await db.exec(FIXTURES)
})
const q = async (sql) => (await db.query(sql)).rows
const rejects = (sql, pattern) => assert.rejects(db.exec(sql), pattern)

test('RLS is enabled on every public table', async () => {
  const off = await q(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)
  assert.deepEqual(off, [])
})

test('FR-07 represented patient needs a representative and a document reference', async () => {
  await rejects(`insert into patients (org_id, first_name, last_name, date_of_birth, independence_mode, representative_user_id)
                 values ('${ORG}', 'No', 'Doc', '1940-01-01', 'represented', '${U.gina}')`, /patients_representation_documented/)
})

test('CheckIn is unique per patient and date', async () => {
  await rejects(`insert into check_ins (patient_id, check_in_date, status, submitted_at)
                 values ('${P.helen}', ${TODAY}, 'completed', now())`, /check_ins_patient_id_check_in_date_key/)
})

test('CareStatusEntry value must match its kind (FR-11)', async () => {
  await rejects(`insert into care_status_entries (patient_id, kind, value) values ('${P.helen}', 'meal', 'eaten')`, /care_status_value_matches_kind/)
  await rejects(`insert into care_status_entries (patient_id, kind, value) values ('${P.helen}', 'medication', 'given')`, /care_status_value_matches_kind/)
  await rejects(`insert into care_status_entries (patient_id, kind, value) values ('${P.helen}', 'location', 'skipped')`, /care_status_value_matches_kind/)
  await db.exec(`insert into care_status_entries (patient_id, kind, value, medication_id) values ('${P.helen}', 'medication', 'given', '${MED_HELEN}')`)
})

test('FR-08 note visibility is required and defaults to caretaker_only', async () => {
  const [row] = await q(`insert into notes (patient_id, body) values ('${P.helen}', 'x') returning visibility`)
  assert.equal(row.visibility, 'caretaker_only')
  await rejects(`insert into notes (patient_id, body, visibility) values ('${P.helen}', 'x', null)`, /not-null/)
})

test('FR-05 alert cannot be resolved without a note', async () => {
  const [a] = await q(`insert into alerts (org_id, patient_id, alert_type, severity, title)
                       values ('${ORG}', '${P.helen}', 'help', 'urgent', 't') returning id`)
  await db.exec(`update alerts set status = 'in_progress' where id = '${a.id}'`)
  await rejects(`update alerts set status = 'resolved', resolved_at = now() where id = '${a.id}'`, /alerts_resolution_note_required/)
  await db.exec(`update alerts set status = 'resolved', resolved_at = now(), resolution_note = 'Checked on her.' where id = '${a.id}'`)
})

test('alert dedupe_key prevents duplicates (sweep idempotency, I-09)', async () => {
  await db.exec(`insert into alerts (org_id, alert_type, severity, title, dedupe_key) values ('${ORG}', 'custom', 'high', 'a', 'dup-1')`)
  await rejects(`insert into alerts (org_id, alert_type, severity, title, dedupe_key) values ('${ORG}', 'custom', 'high', 'b', 'dup-1')`, /alerts_dedupe_key_key/)
})

test('FamilyLink: approved needs approver + basis; one live link per person; known categories only', async () => {
  await rejects(`insert into family_links (patient_id, family_user_id, status) values ('${P.frank}', '${U.susan}', 'approved')`, /family_links_check1/)
  await rejects(`insert into family_links (patient_id, family_user_id) values ('${P.helen}', '${U.mark}')`, /family_links_one_live/)
  await rejects(`insert into family_links (patient_id, invited_email, categories) values ('${P.helen}', 'x@y', '{medical_records}')`, /invalid input value for enum/)
})

test('AIDraft: family update needs recipient + link; rejection needs a reason', async () => {
  await rejects(`insert into ai_drafts (patient_id, purpose) values ('${P.helen}', 'family_update')`, /ai_drafts_check/)
  const [d] = await q(`insert into ai_drafts (patient_id, purpose, status) values ('${P.helen}', 'care_summary', 'pending_review') returning id`)
  await rejects(`update ai_drafts set status = 'rejected' where id = '${d.id}'`, /ai_drafts_check1/)
})

test('RuleConfig: one active version per organization', async () => {
  await rejects(`insert into rule_configs (org_id, version, is_active) values ('${ORG}', 2, true)`, /rule_configs_one_active/)
})

test('CareInfo edits write field-level history with the editor (FR-10)', async () => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${U.maria}', false);
                 update care_info set conditions = 'Type 2 diabetes (diet-controlled)' where patient_id = '${P.helen}';
                 select set_config('request.jwt.claim.sub', '', false);`)
  const hist = await q(`select field, prior_value, new_value, editor from care_info_history where patient_id = '${P.helen}'`)
  assert.deepEqual(hist, [{ field: 'conditions', prior_value: 'Type 2 diabetes', new_value: 'Type 2 diabetes (diet-controlled)', editor: U.maria }])
})

test('NFR-07 created_by / created_at cannot be rewritten; updated_at moves', async () => {
  const [before] = await q(`select id, created_by, created_at, updated_at from notes where body like 'HELEN-STAFF%'`)
  await db.exec(`update notes set created_by = '${U.dan}', created_at = '2000-01-01', body = 'HELEN-STAFF edited' where id = '${before.id}'`)
  const [after] = await q(`select created_by, created_at, updated_at from notes where id = '${before.id}'`)
  assert.equal(after.created_by, before.created_by)
  assert.equal(+after.created_at, +before.created_at)
  assert.ok(+after.updated_at >= +before.updated_at)
})

test('audit_events is insert-only, even for the database owner', async () => {
  // Update and delete are skipped row by row (so the attempt can be logged); truncate still errors.
  const before = await q(`select id, action from audit_events order by id`)
  await db.exec(`update audit_events set action = 'x'`)
  await db.exec(`delete from audit_events`)
  const after = await q(`select id, action from audit_events where action <> 'audit.tamper_refused' order by id`)
  assert.deepEqual(after, before)
  assert.equal((await q(`select count(*)::int n from audit_events where action = 'audit.tamper_refused'`))[0].n, 2)
  await rejects(`truncate audit_events`, /insert-only/)
})
