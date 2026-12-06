// Work item 2 — RLS tests for every role (FR-01, FR-06, FR-08, rule R1).
// Run: npm run test:db
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as, asFails } from './harness.mjs'
import { FIXTURES, U, P, ORG, TODAY } from './fixtures.mjs'

let db
before(async () => {
  db = await freshDb()
  await db.exec(FIXTURES)
})

const ids = rows => rows.map(r => r.id).sort()
const count = async (user, table, where = 'true') =>
  (await as(db, user, `select count(*)::int as n from public.${table} where ${where}`))[0].n
const noteBodies = async (user, patient) =>
  (await as(db, user, `select body from public.notes where patient_id = $1 order by body`, [patient])).map(r => r.body.split(' ')[0])
const deniedEvents = async (actor) =>
  (await db.query(`select detail from public.audit_events where outcome = 'denied' and actor_id = $1 order by id`, [actor])).rows

// ─── FR-01: unassigned caretaker requesting Helen ────────────────────────────

test('FR-01 unassigned caretaker (Dan): Helen by direct query returns nothing', async () => {
  assert.equal(await count(U.dan, 'patients', `id = '${P.helen}'`), 0)
  assert.equal(await count(U.dan, 'care_info', `patient_id = '${P.helen}'`), 0)
  assert.equal(await count(U.dan, 'notes', `patient_id = '${P.helen}'`), 0)
  assert.equal(await count(U.dan, 'check_ins', `patient_id = '${P.helen}'`), 0)
  assert.equal(await count(U.dan, 'care_status_entries', `patient_id = '${P.helen}'`), 0)
  assert.equal(await count(U.dan, 'alerts', `patient_id = '${P.helen}'`), 0)
  assert.equal(await count(U.dan, 'appointments', `patient_id = '${P.helen}'`), 0)
  assert.equal(await count(U.dan, 'family_links', `patient_id = '${P.helen}'`), 0)
})

test('FR-01 unassigned caretaker: an ENDED assignment grants nothing', async () => {
  // Fixture has Dan's Helen assignment ending yesterday.
  assert.equal(await count(U.dan, 'patients'), 1) // Robert only
})

test('FR-01 unassigned caretaker: search across notes never returns Helen', async () => {
  const hits = await as(db, U.dan, `select patient_id from public.notes where body ilike '%note%'`)
  assert.ok(hits.length > 0, 'Dan should still find his own Robert notes')
  assert.ok(hits.every(h => h.patient_id === P.robert))
})

test('FR-01 unassigned caretaker: opening Helen by URL (RPC) is refused AND logged', async () => {
  const [{ r }] = await as(db, U.dan, `select public.get_patient_record($1) as r`, [P.helen])
  assert.deepEqual(r, { error: 'NOT_IN_SCOPE' })
  const logged = await deniedEvents(U.dan)
  assert.equal(logged.length, 1)
  assert.equal(logged[0].detail.via, 'get_patient_record')
})

test('assigned caretaker (Dan) can open Robert via RPC; nothing logged', async () => {
  const [{ r }] = await as(db, U.dan, `select public.get_patient_record($1) as r`, [P.robert])
  assert.equal(r.patient.full_name, 'Robert Miller')
  assert.equal(r.care_info.conditions, 'Hypertension')
  assert.equal((await deniedEvents(U.dan)).length, 1) // still just the Helen denial
})

// ─── FR-01 / FR-06: family ───────────────────────────────────────────────────

test("FR-06 Helen's son (invited, not approved) sees nothing at all", async () => {
  for (const t of ['patients', 'care_info', 'check_ins', 'care_status_entries', 'notes',
                   'alerts', 'appointments', 'family_links', 'ai_drafts', 'medications']) {
    assert.equal(await count(U.mark, t), 0, `Mark should see 0 rows in ${t}`)
  }
  assert.equal((await as(db, U.mark, `select * from public.my_family_patients()`)).length, 0)
})

test("FR-06 Helen's son: family view by URL is refused AND logged", async () => {
  const [{ r }] = await as(db, U.mark, `select public.get_family_view($1) as r`, [P.helen])
  assert.deepEqual(r, { error: 'NOT_LINKED' })
  const logged = await deniedEvents(U.mark)
  assert.equal(logged.length, 1)
  assert.equal(logged[0].detail.code, 'NOT_LINKED')
})

test('FR-01 family member of Robert (Susan) cannot reach Helen by query, search, or RPC', async () => {
  assert.equal(await count(U.susan, 'check_ins', `patient_id = '${P.helen}'`), 0)
  assert.equal(await count(U.susan, 'notes', `body ilike '%HELEN%'`), 0)
  const [{ r }] = await as(db, U.susan, `select public.get_family_view($1) as r`, [P.helen])
  assert.deepEqual(r, { error: 'NOT_LINKED' })
  const [{ r: r2 }] = await as(db, U.susan, `select public.get_patient_record($1) as r`, [P.helen])
  assert.deepEqual(r2, { error: 'NOT_IN_SCOPE' })
})

test('family never reads the patients or care_info tables directly', async () => {
  assert.equal(await count(U.laura, 'patients'), 0)
  assert.equal(await count(U.laura, 'care_info'), 0)
  assert.equal(await count(U.laura, 'medications'), 0)
})

test('Susan: family view contains ONLY check_in and appointments keys (absent, not hidden)', async () => {
  const [{ r }] = await as(db, U.susan, `select public.get_family_view($1) as r`, [P.robert])
  assert.equal(r.patient.full_name, 'Robert Miller')
  assert.ok('check_ins' in r && 'appointments' in r)
  for (const k of ['care_status', 'alerts', 'notes', 'ai_updates']) assert.ok(!(k in r), `${k} must be absent`)
  // Direct table reads agree with the RPC.
  assert.equal(await count(U.susan, 'alerts', `patient_id = '${P.robert}'`), 0)
  assert.equal(await count(U.susan, 'notes', `patient_id = '${P.robert}'`), 0)
  assert.equal(await count(U.susan, 'appointments', `patient_id = '${P.robert}'`), 1)
})

test('Susan: requesting the notes category is refused and logged', async () => {
  const before = (await deniedEvents(U.susan)).length
  const [{ r }] = await as(db, U.susan, `select public.get_family_view($1, '{notes,check_in}') as r`, [P.robert])
  assert.deepEqual(r.refused, ['notes'])
  assert.ok(!('notes' in r))
  assert.ok('check_ins' in r)
  const after = await deniedEvents(U.susan)
  assert.equal(after.length, before + 1)
  assert.equal(after.at(-1).detail.code, 'CATEGORY_NOT_SHARED')
})

test('Laura (Helen, 4 categories): sees only family_visible notes, no appointments, no drafts', async () => {
  assert.deepEqual(await noteBodies(U.laura, P.helen), ['HELEN-FAMILY'])
  assert.equal(await count(U.laura, 'check_ins', `patient_id = '${P.helen}'`), 1)
  assert.equal(await count(U.laura, 'care_status_entries', `patient_id = '${P.helen}'`), 3)
  assert.equal(await count(U.laura, 'alerts', `patient_id = '${P.helen}'`), 2)
  assert.equal(await count(U.laura, 'appointments'), 0)       // not shared
  assert.equal(await count(U.laura, 'ai_drafts'), 0)          // no ai_updates category
  const [{ r }] = await as(db, U.laura, `select public.get_family_view($1) as r`, [P.helen])
  assert.deepEqual(Object.keys(r).sort(), ['alerts', 'care_status', 'categories', 'check_ins', 'notes', 'patient'])
  assert.deepEqual(r.notes.map(n => n.body.split(' ')[0]), ['HELEN-FAMILY'])
})

test('R1.2 forged link (approved by a caretaker, not the patient) grants nothing', async () => {
  for (const t of ['check_ins', 'care_status_entries', 'notes', 'alerts', 'appointments', 'ai_drafts']) {
    assert.equal(await count(U.eve, t), 0, `Eve should see 0 rows in ${t}`)
  }
  const [{ r }] = await as(db, U.eve, `select public.get_family_view($1) as r`, [P.helen])
  assert.deepEqual(r, { error: 'NOT_LINKED' })
})

// ─── FR-08: notes visibility ─────────────────────────────────────────────────

test('FR-08 private notes: author only (not admin, not other caretakers)', async () => {
  assert.deepEqual(await noteBodies(U.maria, P.helen), ['HELEN-FAMILY', 'HELEN-PATIENT', 'HELEN-PRIVATE', 'HELEN-STAFF'])
  assert.deepEqual(await noteBodies(U.admin, P.helen), ['HELEN-FAMILY', 'HELEN-PATIENT', 'HELEN-STAFF'])
  assert.deepEqual(await noteBodies(U.maria, P.robert), ['ROBERT-STAFF'])   // Dan's private note hidden
  assert.deepEqual(await noteBodies(U.dan, P.robert), ['ROBERT-PRIVATE', 'ROBERT-STAFF'])
})

test('FR-08 patient sees patient_visible and family_visible only', async () => {
  assert.deepEqual(await noteBodies(U.helen, P.helen), ['HELEN-FAMILY', 'HELEN-PATIENT'])
})

test('FR-08 private and caretaker_only never reach family or patient, including search', async () => {
  for (const u of [U.laura, U.susan, U.mark, U.eve, U.helen, U.robert, U.gina, U.nurse]) {
    const leaked = await as(db, u, `select body from public.notes where body ilike '%PRIVATE%' or body ilike '%STAFF%'`)
    assert.equal(leaked.length, 0, `user ${u} leaked ${JSON.stringify(leaked)}`)
  }
})

// ─── Patient, representative, nurse, admin ───────────────────────────────────

test('patient (Helen) sees only her own record', async () => {
  assert.deepEqual(ids(await as(db, U.helen, `select id from public.patients`)), [P.helen])
  assert.equal(await count(U.helen, 'check_ins', `patient_id <> '${P.helen}'`), 0)
  assert.equal(await count(U.helen, 'care_info'), 1)
  assert.equal(await count(U.helen, 'alerts'), 0)
  assert.equal(await count(U.helen, 'reminders'), 1)
  const [{ r }] = await as(db, U.helen, `select public.get_patient_record($1) as r`, [P.robert])
  assert.deepEqual(r, { error: 'NOT_IN_SCOPE' })
})

test('patient sees own family links (to manage sharing), including the pending invite', async () => {
  assert.equal(await count(U.helen, 'family_links'), 3) // Laura, Eve, Mark
})

test("representative (Gina, Frank's POA) sees Frank's row and links, not his care info", async () => {
  assert.deepEqual(ids(await as(db, U.gina, `select id from public.patients`)), [P.frank])
  assert.equal(await count(U.gina, 'care_info'), 0)
  const [{ r }] = await as(db, U.gina, `select public.get_patient_record($1) as r`, [P.frank])
  assert.equal(r.patient.full_name, 'Frank Romano')
  assert.equal(r.care_info, null)
})

test('nurse: all org patients, health data, medication/help alerts only; no notes or family data', async () => {
  assert.equal(await count(U.nurse, 'patients'), 3)
  assert.equal(await count(U.nurse, 'care_info'), 3)
  assert.equal(await count(U.nurse, 'care_status_entries'), 3)
  const alerts = await as(db, U.nurse, `select alert_type from public.alerts order by alert_type`)
  assert.deepEqual(alerts.map(a => a.alert_type), ['help', 'medication'])
  for (const t of ['notes', 'appointments', 'reminders', 'family_links', 'ai_drafts', 'audit_events']) {
    assert.equal(await count(U.nurse, t), 0, `nurse should see 0 rows in ${t}`)
  }
  assert.equal(await count(U.nurse, 'tasks'), 1) // the task owned by the nurse role
})

test('admin sees all patients in own org only, and the audit log for own org only', async () => {
  assert.equal(await count(U.admin, 'patients'), 3)
  assert.equal(await count(U.admin, 'patients', `id = '${P.other}'`), 0)
  assert.equal(await count(U.admin, 'alerts'), 4) // incl. the org-level heartbeat alert
  assert.ok(await count(U.admin, 'audit_events') >= 1)
  assert.equal(await count(U.admin, 'audit_events', `action = 'other.org.event'`), 0)
  assert.equal(await count(U.admin2, 'patients'), 1)
})

test('audit log and heartbeats are invisible to non-admins', async () => {
  for (const u of [U.maria, U.nurse, U.helen, U.laura]) {
    assert.equal(await count(u, 'audit_events'), 0)
    assert.equal(await count(u, 'job_heartbeats'), 0)
  }
})

test('anon (signed out) sees nothing', async () => {
  for (const t of ['patients', 'notes', 'profiles', 'organizations', 'alerts', 'audit_events']) {
    assert.equal(await count(null, t), 0)
  }
  await asFails(db, null, `select public.get_family_view('${P.helen}')`)
})

test('deactivated staff lose all access immediately', async () => {
  await db.exec(`update public.profiles set active = false where id = '${U.dan}'`)
  try {
    assert.equal(await count(U.dan, 'patients'), 0)
    assert.equal(await count(U.dan, 'notes'), 0)
  } finally {
    await db.exec(`update public.profiles set active = true where id = '${U.dan}'`)
  }
})

test('profiles: family sees self and assigned caretakers, not other families or staff emails org-wide', async () => {
  const seen = ids(await as(db, U.laura, `select id from public.profiles`))
  assert.deepEqual(seen, [U.maria, U.laura].sort())
  const susanSees = ids(await as(db, U.susan, `select id from public.profiles`))
  assert.deepEqual(susanSees, [U.maria, U.dan, U.susan].sort())
})

// ─── Writes ──────────────────────────────────────────────────────────────────

test('family and patients cannot write notes or care status', async () => {
  await asFails(db, U.laura, `insert into public.notes (patient_id, body) values ('${P.helen}', 'x')`)
  await asFails(db, U.helen, `insert into public.notes (patient_id, body, visibility) values ('${P.helen}', 'x', 'patient_visible')`)
  await asFails(db, U.helen, `insert into public.care_status_entries (patient_id, kind, value) values ('${P.helen}', 'location', 'on_site')`)
})

test('unassigned caretaker cannot write to Helen; assigned caretaker can', async () => {
  await asFails(db, U.dan, `insert into public.notes (patient_id, body) values ('${P.helen}', 'x')`)
  const [row] = await as(db, U.maria, `insert into public.notes (patient_id, body) values ('${P.helen}', 'Maria new note') returning visibility, created_by`)
  assert.equal(row.visibility, 'caretaker_only')
  assert.equal(row.created_by, U.maria)
})

test('cannot forge created_by on a note', async () => {
  await asFails(db, U.maria, `insert into public.notes (patient_id, body, created_by) values ('${P.helen}', 'x', '${U.dan}')`)
})

test("caretaker cannot edit another author's note (Dan's on Robert)", async () => {
  const rows = await as(db, U.maria, `update public.notes set body = 'hijack' where body like 'ROBERT-STAFF%' returning id`)
  assert.equal(rows.length, 0)
})

test('nobody can delete notes or audit events from the client', async () => {
  await asFails(db, U.maria, `delete from public.notes where patient_id = '${P.helen}'`)
  // Audit entries: the attempt is accepted as a statement, changes nothing, and is logged.
  const before = (await db.query(`select count(*)::int n, max(id) last from public.audit_events`)).rows[0]
  assert.equal((await as(db, U.admin, `delete from public.audit_events returning id`)).length, 0)
  assert.equal((await as(db, U.admin, `update public.audit_events set action = 'x' returning id`)).length, 0)
  const kept = (await db.query(`select count(*)::int n from public.audit_events where id <= $1`, [before.last])).rows[0]
  assert.equal(kept.n, before.n)
  assert.equal((await db.query(`select count(*)::int n from public.audit_events where action = 'x'`)).rows[0].n, 0)
  const logged = (await db.query(`select actor_id, outcome, detail->>'operation' op from public.audit_events
                                  where action = 'audit.tamper_refused' and id > $1 order by id`, [before.last])).rows
  assert.deepEqual(logged, [
    { actor_id: U.admin, outcome: 'denied', op: 'delete' },
    { actor_id: U.admin, outcome: 'denied', op: 'update' },
  ])
  // Not signed in: no permission at all.
  await asFails(db, null, `delete from public.audit_events`)
})

test('FR-07 independence mode cannot be changed by direct update, even by admin', async () => {
  await asFails(db, U.admin, `update public.patients set independence_mode = 'represented' where id = '${P.robert}'`)
  await asFails(db, U.admin, `update public.patients set representative_user_id = '${U.susan}' where id = '${P.robert}'`)
})

test('FR-10 care info: caretaker can edit, nurse and patient cannot', async () => {
  const ok = await as(db, U.maria, `update public.care_info set allergies = 'Penicillin, latex' where patient_id = '${P.helen}' returning patient_id`)
  assert.equal(ok.length, 1)
  assert.equal((await as(db, U.nurse, `update public.care_info set allergies = 'x' where patient_id = '${P.helen}' returning patient_id`)).length, 0)
  assert.equal((await as(db, U.helen, `update public.care_info set allergies = 'x' where patient_id = '${P.helen}' returning patient_id`)).length, 0)
})

test('family links, alerts, tasks, drafts, check-ins: no direct client writes', async () => {
  // No update policy: RLS turns the update into a no-op (0 rows), not an error.
  assert.equal((await as(db, U.mark, `update public.family_links set status = 'approved' where family_user_id = '${U.mark}' returning id`)).length, 0)
  assert.equal(await count(U.helen, 'family_links', `family_user_id = '${U.mark}' and status = 'invited'`), 1)
  await asFails(db, U.mark, `insert into public.family_links (patient_id, family_user_id, status) values ('${P.helen}', '${U.mark}', 'invited')`)
  assert.equal((await as(db, U.maria, `update public.alerts set status = 'in_progress' returning id`)).length, 0)
  const tomorrow = (await db.query(`select (${TODAY} + 1)::text d`)).rows[0].d
  await asFails(db, U.helen, `insert into public.check_ins (patient_id, check_in_date, status, submitted_at) values ('${P.helen}', '${tomorrow}', 'completed', now())`)
  await asFails(db, U.maria, `insert into public.ai_drafts (patient_id, purpose) values ('${P.helen}', 'care_summary')`)
})

test('users cannot change their own role or organization', async () => {
  await asFails(db, U.laura, `update public.profiles set role = 'admin' where id = '${U.laura}'`)
  await asFails(db, U.laura, `update public.profiles set org_id = '${ORG}' where id = '${U.laura}'`)
  const [row] = await as(db, U.laura, `update public.profiles set full_name = 'Laura B.' where id = '${U.laura}' returning full_name`)
  assert.equal(row.full_name, 'Laura B.')
})

test('private helper functions are not callable by anon', async () => {
  await asFails(db, null, `select private.family_can('${P.helen}', null)`)
})

test('patient and approved family see only their own resident\'s caretaker assignments', async () => {
  const helenSees = await as(db, U.helen, `select patient_id from public.caretaker_assignments`)
  assert.ok(helenSees.length >= 1 && helenSees.every(r => r.patient_id === P.helen))
  const lauraSees = await as(db, U.laura, `select patient_id from public.caretaker_assignments`)
  assert.ok(lauraSees.every(r => r.patient_id === P.helen))
  assert.equal(await count(U.mark, 'caretaker_assignments'), 0)
  assert.equal(await count(U.eve, 'caretaker_assignments'), 0)
})
