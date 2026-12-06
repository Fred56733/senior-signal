// Work item 4 — check-in and alert state machines, R4 medication rule,
// messages and RSVPs. Run: npm run test:db
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as, asFails } from './harness.mjs'
import { FIXTURES, U, P, MED_HELEN } from './fixtures.mjs'

let db
before(async () => {
  db = await freshDb()
  await db.exec(FIXTURES)
})
const rpc = async (user, fn, args) => {
  const keys = Object.keys(args)
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`
  return (await as(db, user, sql, Object.values(args)))[0].r
}
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]

// ─── Check-in state machine (I-01, I-02) ────────────────────────────────────

test('caretaker checks Frank in on his behalf; role is recorded', async () => {
  const r = await rpc(U.maria, 'submit_check_in', { p_patient_id: P.frank, p_kind: 'ok', p_mood: 'good' })
  assert.equal(r.status, 'completed')
  const row = await one(`select submitted_by, submitted_by_role from check_ins where id = $1`, [r.check_in_id])
  assert.deepEqual(row, { submitted_by: U.maria, submitted_by_role: 'caretaker' })
})

test('a second "ok" the same day returns the existing record', async () => {
  const a = await rpc(U.maria, 'submit_check_in', { p_patient_id: P.frank, p_kind: 'ok' })
  const b = await rpc(U.maria, 'submit_check_in', { p_patient_id: P.frank, p_kind: 'ok', p_mood: 'not_great' })
  assert.equal(a.check_in_id, b.check_in_id)
  assert.equal((await one(`select count(*)::int n from check_ins where patient_id = $1 and check_in_date = current_date`, [P.frank])).n, 1)
})

test('patient cannot check in for someone else; denial is logged', async () => {
  assert.deepEqual(await rpc(U.helen, 'submit_check_in', { p_patient_id: P.robert, p_kind: 'ok' }), { error: 'NOT_OWN_PATIENT' })
  assert.deepEqual(await rpc(U.dan, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'help' }), { error: 'NOT_OWN_PATIENT' })
  assert.deepEqual(await rpc(U.laura, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'ok' }), { error: 'NOT_OWN_PATIENT' })
  const n = (await one(`select count(*)::int n from audit_events where outcome = 'denied' and detail->>'via' = 'submit_check_in'`)).n
  assert.equal(n, 3)
})

test('"help" is always accepted, even after checking in, and opens ONE urgent alert + task', async () => {
  // Helen already checked in "completed" today (fixture).
  const r1 = await rpc(U.helen, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'help', p_notes: 'Dizzy' })
  assert.ok(r1.alert_id)
  assert.equal(r1.guidance, 'If this is an emergency, call 911 now.')
  const alert = await one(`select severity, alert_type, owner_id, status, message from alerts where id = $1`, [r1.alert_id])
  assert.equal(alert.severity, 'urgent'); assert.equal(alert.alert_type, 'help')
  assert.equal(alert.owner_id, U.maria); assert.equal(alert.status, 'new')
  assert.match(alert.message, /Dizzy/)
  const task = await one(`select owner_id, due_at > now() + interval '14 minutes' as due_ok from tasks where record_id = $1`, [r1.alert_id])
  assert.deepEqual(task, { owner_id: U.maria, due_ok: true })
  // Pressing help again reuses the open alert instead of spamming.
  const r2 = await rpc(U.helen, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'help' })
  assert.equal(r2.alert_id, r1.alert_id)
})

test('the assigned caretaker sees the help alert; the unassigned one does not', async () => {
  const seen = await as(db, U.maria, `select id from alerts where patient_id = $1 and alert_type = 'help'`, [P.helen])
  assert.equal(seen.length, 1)
  assert.equal((await as(db, U.dan, `select id from alerts where patient_id = $1`, [P.helen])).length, 0)
})

test('late check-in after "missed" keeps missed and sets late = true', async () => {
  await db.exec(`update check_ins set status = 'missed', submitted_at = null, mood = null where patient_id = '${P.robert}' and check_in_date = current_date`)
  const r = await rpc(U.robert, 'submit_check_in', { p_patient_id: P.robert, p_kind: 'ok', p_mood: 'good' })
  assert.equal(r.status, 'missed')
  assert.equal(r.late, true)
  const row = await one(`select status, late, mood from check_ins where id = $1`, [r.check_in_id])
  assert.deepEqual(row, { status: 'missed', late: true, mood: 'good' })
})

test('invalid check-in kind is rejected', async () => {
  assert.deepEqual(await rpc(U.helen, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'fine' }), { error: 'INVALID_VALUE' })
})

// ─── Alert state machine (I-08, FR-05) ──────────────────────────────────────

test('alert: new -> resolved directly is INVALID_TRANSITION', async () => {
  const { id } = await one(`select id from alerts where patient_id = $1 and alert_type = 'help'`, [P.helen])
  assert.equal((await rpc(U.maria, 'transition_alert', { p_alert_id: id, p_action: 'resolve', p_note: 'x' })).error, 'INVALID_TRANSITION')
})

test('alert: unassigned caretaker cannot transition it (logged)', async () => {
  const { id } = await one(`select id from alerts where patient_id = $1 and alert_type = 'help'`, [P.helen])
  assert.deepEqual(await rpc(U.dan, 'transition_alert', { p_alert_id: id, p_action: 'start' }), { error: 'NOT_ALLOWED' })
  assert.deepEqual(await rpc(U.laura, 'transition_alert', { p_alert_id: id, p_action: 'start' }), { error: 'NOT_ALLOWED' })
})

test('alert with NO owner_id is still refused to outsiders (NULL must not mean allowed)', async () => {
  const { id } = await one(`select id from alerts where title = 'Sweep heartbeat missing'`)
  for (const u of [U.dan, U.maria, U.nurse, U.laura, U.helen]) {
    assert.deepEqual(await rpc(u, 'transition_alert', { p_alert_id: id, p_action: 'start' }), { error: 'NOT_ALLOWED' }, `user ${u}`)
  }
  assert.equal((await rpc(U.admin, 'transition_alert', { p_alert_id: id, p_action: 'start' })).status, 'in_progress')
})

test('alert: start -> resolve needs a note -> resolved closes its task', async () => {
  const { id } = await one(`select id from alerts where patient_id = $1 and alert_type = 'help'`, [P.helen])
  assert.equal((await rpc(U.maria, 'transition_alert', { p_alert_id: id, p_action: 'start' })).status, 'in_progress')
  assert.equal((await rpc(U.maria, 'transition_alert', { p_alert_id: id, p_action: 'start' })).error, 'INVALID_TRANSITION')
  assert.deepEqual(await rpc(U.maria, 'transition_alert', { p_alert_id: id, p_action: 'resolve', p_note: '   ' }), { error: 'NOTE_REQUIRED' })
  assert.equal((await rpc(U.maria, 'transition_alert', { p_alert_id: id, p_action: 'resolve', p_note: 'Sat with her; BP fine.' })).status, 'resolved')
  const a = await one(`select status, resolved_by, resolution_note from alerts where id = $1`, [id])
  assert.deepEqual(a, { status: 'resolved', resolved_by: U.maria, resolution_note: 'Sat with her; BP fine.' })
  assert.equal((await one(`select status from tasks where record_id = $1`, [id])).status, 'done')
  assert.equal((await rpc(U.maria, 'transition_alert', { p_alert_id: id, p_action: 'resolve', p_note: 'again' })).error, 'INVALID_TRANSITION')
})

test('table trigger blocks invalid transitions even for server code (owner role)', async () => {
  const { id } = await one(`insert into alerts (org_id, patient_id, alert_type, severity, title)
                            select org_id, id, 'custom', 'normal', 't' from patients where id = $1 returning id`, [P.frank])
  await assert.rejects(db.exec(`update alerts set status = 'resolved', resolved_at = now(), resolution_note = 'x' where id = '${id}'`), /INVALID_TRANSITION/)
  await db.exec(`update alerts set status = 'in_progress' where id = '${id}'`)
  await assert.rejects(db.exec(`update alerts set status = 'new' where id = '${id}'`), /INVALID_TRANSITION/)
})

test('direct client updates to alerts are still impossible (RLS)', async () => {
  const rows = await as(db, U.admin, `update alerts set status = 'in_progress' returning id`)
  assert.equal(rows.length, 0)
})

// ─── R4: refused medication → nurse alert (S4, FR-11) ───────────────────────

test('S4: refused medication creates a high nurse alert + nurse task + caretaker copy', async () => {
  const [{ id: entry }] = await as(db, U.maria,
    `insert into care_status_entries (patient_id, kind, value, medication_id) values ($1, 'medication', 'refused', $2) returning id`,
    [P.helen, MED_HELEN])
  const a = await one(`select id, severity, owner_role, alert_type from alerts where source_record_id = $1`, [entry])
  assert.deepEqual({ ...a, id: undefined }, { id: undefined, severity: 'high', owner_role: 'nurse', alert_type: 'medication' })
  const tasks = (await db.query(`select owner_id, owner_role from tasks where record_id = $1 order by owner_role nulls last`, [a.id])).rows
  assert.deepEqual(tasks, [{ owner_id: null, owner_role: 'nurse' }, { owner_id: U.maria, owner_role: null }])
  // Nurse sees it and can act on it; Laura (alerts category) sees it; Susan does not.
  assert.equal((await as(db, U.nurse, `select id from alerts where id = $1`, [a.id])).length, 1)
  assert.equal((await as(db, U.nurse, `select id from tasks where record_id = $1`, [a.id])).length, 1)
  assert.equal((await rpc(U.nurse, 'transition_alert', { p_alert_id: a.id, p_action: 'start' })).status, 'in_progress')
  assert.equal((await as(db, U.laura, `select id from alerts where id = $1`, [a.id])).length, 1)
  assert.equal((await as(db, U.susan, `select id from alerts where id = $1`, [a.id])).length, 0)
})

test('given medication and meals create no alert', async () => {
  const before = (await one(`select count(*)::int n from alerts`)).n
  await as(db, U.maria, `insert into care_status_entries (patient_id, kind, value, medication_id) values ($1, 'medication', 'given', $2)`, [P.helen, MED_HELEN])
  await as(db, U.maria, `insert into care_status_entries (patient_id, kind, value, meal_slot) values ($1, 'meal', 'skipped', 'lunch')`, [P.helen])
  assert.equal((await one(`select count(*)::int n from alerts`)).n, before)
})

// ─── Messages and RSVPs ─────────────────────────────────────────────────────

test('family with an approved link can message; unapproved son cannot', async () => {
  assert.ok((await rpc(U.laura, 'send_message', { p_patient_id: P.helen, p_text: 'Is Mom okay today?' })).alert_id)
  assert.deepEqual(await rpc(U.mark, 'send_message', { p_patient_id: P.helen, p_text: 'hi' }), { error: 'NOT_LINKED' })
  assert.deepEqual(await rpc(U.laura, 'send_message', { p_patient_id: P.helen, p_text: '  ' }), { error: 'INVALID_VALUE' })
})

test('RSVP: Susan (appointments shared) can; Laura (not shared) cannot', async () => {
  const { id: robertAppt } = await one(`select id from appointments where patient_id = $1`, [P.robert])
  const { id: helenAppt } = await one(`select id from appointments where patient_id = $1`, [P.helen])
  assert.equal((await rpc(U.susan, 'rsvp_appointment', { p_appointment_id: robertAppt, p_status: 'confirmed' })).rsvp_status, 'confirmed')
  assert.deepEqual(await rpc(U.laura, 'rsvp_appointment', { p_appointment_id: helenAppt, p_status: 'confirmed' }), { error: 'CATEGORY_NOT_SHARED' })
  assert.equal((await rpc(U.helen, 'rsvp_appointment', { p_appointment_id: helenAppt, p_status: 'declined' })).rsvp_status, 'declined')
})

test('signed-out callers cannot use any core-loop function', async () => {
  await asFails(db, null, `select public.submit_check_in('${P.helen}', 'help')`)
  await asFails(db, null, `select public.send_message('${P.helen}', 'x')`)
})

test('a message title names the resident once when they send it, and both people when family sends it (owner report 2026-12-06)', async () => {
  const own = await rpc(U.helen, 'send_message', { p_patient_id: P.helen, p_text: 'Please come by.' })
  const a = await one(`select title, severity, alert_type from alerts where id = $1`, [own.alert_id])
  assert.equal(a.title, 'Message from Helen Brooks')
  assert.equal(a.severity, 'normal')
  const fam = await rpc(U.laura, 'send_message', { p_patient_id: P.helen, p_text: 'How was lunch?' })
  assert.equal((await one(`select title from alerts where id = $1`, [fam.alert_id])).title, 'Message from Laura Brooks about Helen Brooks')
})
