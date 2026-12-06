// Acceptance scenarios S1–S8 from the design (§8.4), run against the real
// migrations in an in-process Postgres and the real AI pipeline with the stub
// model. One describe per scenario; `npm test` prints PASS/FAIL per scenario.
// S9 (handover, FR-09) is deferred by the changes brief.
//
// Not measurable here, so checked on the hosted project instead (BUILD-LOG):
// on-screen timings (check-in under 15 s) and cross-device latency (10 s).
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as } from '../db/harness.mjs'
import { FIXTURES, U, P, MED_HELEN, TODAY } from '../db/fixtures.mjs'
import { runFamilyUpdate, stubLlm, stubStatements } from '../../supabase/functions/_shared/family_update.ts'

const FRANK_USER = 'a0000000-0000-0000-0000-0000000000f1'

// The design's people with their links, and no activity yet.
async function world() {
  const db = await freshDb()
  await db.exec(FIXTURES)
  await db.exec(`
    delete from ai_drafts; delete from tasks; delete from alerts;
    delete from care_status_entries; delete from check_ins; delete from notes;
    delete from family_links where family_user_id = '${U.eve}';     -- the forged link belongs to the RLS tests
    -- Frank uses the resident portal too (his POA decides his sharing).
    insert into auth.users (id, email) values ('${FRANK_USER}', 'frank@ss.test');
    insert into profiles (id, org_id, full_name, email, role)
      select '${FRANK_USER}', org_id, 'Frank Romano', 'frank@ss.test', 'patient' from patients where id = '${P.frank}';
    update patients set user_id = '${FRANK_USER}' where id = '${P.frank}';`)
  return db
}
const q = async (db, sql, params = []) => (await db.query(sql, params)).rows
const one = async (db, sql, params = []) => (await q(db, sql, params))[0]
const rpc = async (db, user, fn, args = {}) => {
  const names = Object.keys(args)
  const sql = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) r`
  return (await as(db, user, sql, Object.values(args)))[0].r
}
const familyView = (db, user, patient, categories = null) =>
  rpc(db, user, 'get_family_view', categories ? { p_patient_id: patient, p_categories: categories } : { p_patient_id: patient })
async function asService(db, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`)
  try { return (await db.query(sql, params)).rows } finally { await db.exec('reset role') }
}
const storeFor = (db, user) => ({
  start: async id => (await as(db, user, `select public.start_family_update($1) r`, [id]))[0].r,
  input: async id => (await as(db, user, `select public.ai_draft_input($1) r`, [id]))[0].r,
  setInput: async (id, inp) =>
    (await asService(db, `select public.set_ai_draft_input($1, $2::jsonb) r`, [id, JSON.stringify(inp)]))[0].r,
  record: async (id, st, model, attempt) => (await asService(db,
    `select public.record_family_update_output($1, $2::jsonb, $3, $4) r`, [id, JSON.stringify(st), model, attempt]))[0].r,
  fail: async (id, reason) => (await asService(db, `select public.fail_family_update($1, $2) r`, [id, reason]))[0].r,
})
const linkOf = async (db, familyUser, patient) =>
  (await one(db, `select id from family_links where family_user_id = $1 and patient_id = $2`, [familyUser, patient])).id

// ─── S1 ──────────────────────────────────────────────────────────────────────
describe('S1 — Robert taps "I\'m okay", mood Good, took medication', () => {
  let db, r
  before(async () => {
    db = await world()
    r = await rpc(db, U.robert, 'submit_check_in', { p_patient_id: P.robert, p_kind: 'ok', p_mood: 'good', p_took_medication: true })
  })
  test('check-in saved as completed, by Robert himself', async () => {
    assert.equal(r.status, 'completed')
    const c = await one(db, `select status, mood, took_medication, submitted_by_role, submitted_at from check_ins where id = $1`, [r.check_in_id])
    assert.deepEqual([c.status, c.mood, c.took_medication, c.submitted_by_role], ['completed', 'good', true, 'patient'])
    assert.ok(c.submitted_at)
  })
  test('caretaker dashboard data shows him checked in today', async () => {
    const { d } = await one(db, `select ${TODAY}::text d`)
    const rows = await as(db, U.maria, `select status from check_ins where patient_id = $1 and check_in_date = $2`, [P.robert, d])
    assert.deepEqual(rows, [{ status: 'completed' }])
  })
  test("Susan's portal shows he checked in today, with the time", async () => {
    const v = await familyView(db, U.susan, P.robert)
    const today = v.check_ins.find(c => c.id === r.check_in_id)
    assert.equal(today.status, 'completed')
    assert.ok(today.submitted_at, 'time to show as "checked in today at …"')
  })
})

// ─── S2 ──────────────────────────────────────────────────────────────────────
describe('S2 — Frank taps "I need help"', () => {
  let db, first, alertId, ginaLink
  before(async () => {
    db = await world()
    // Frank's POA (Gina) is linked; at first she shares check-ins only.
    const inv = await rpc(db, U.maria, 'invite_family', { p_patient_id: P.frank, p_email: 'gina@ss.test', p_relationship: 'POA', p_categories: '{check_in,alerts}' })
    ginaLink = inv.id
    await rpc(db, U.gina, 'decide_family_link', { p_link_id: ginaLink, p_decision: 'approve', p_categories: '{check_in}' })
    first = await rpc(db, FRANK_USER, 'submit_check_in', { p_patient_id: P.frank, p_kind: 'help' })
    alertId = first.alert_id
  })
  test('an urgent help alert goes to his caretaker', async () => {
    const a = await as(db, U.maria, `select severity, status, alert_type from alerts where id = $1`, [alertId])
    assert.deepEqual(a, [{ severity: 'urgent', status: 'new', alert_type: 'help' }])
  })
  test('Frank sees the 911 guidance', () => {
    assert.match(first.guidance, /911/)
  })
  test('the POA sees it only if Frank\'s sharing allows alerts', async () => {
    let v = await familyView(db, U.gina, P.frank)
    assert.ok(!('alerts' in v), 'alerts not shared yet')
    await rpc(db, U.gina, 'set_link_categories', { p_link_id: ginaLink, p_categories: '{check_in,alerts}' })
    v = await familyView(db, U.gina, P.frank)
    assert.ok(v.alerts.some(a => a.id === alertId))
  })
  test('not escalated before 15 minutes', async () => {
    assert.equal((await one(db, `select private.escalate_stale_alerts(now() + interval '14 minutes') n`)).n, 0)
  })
  test('caretaker marks it in progress, then must give a note to resolve it', async () => {
    assert.equal((await rpc(db, U.maria, 'transition_alert', { p_alert_id: alertId, p_action: 'start' })).status, 'in_progress')
    assert.deepEqual(await rpc(db, U.maria, 'transition_alert', { p_alert_id: alertId, p_action: 'resolve' }), { error: 'NOTE_REQUIRED' })
    assert.equal((await rpc(db, U.maria, 'transition_alert', { p_alert_id: alertId, p_action: 'resolve', p_note: 'Helped Frank to his chair.' })).status, 'resolved')
  })
  test('a help request nobody picks up escalates to the admin at 15 minutes', async () => {
    const again = await rpc(db, FRANK_USER, 'submit_check_in', { p_patient_id: P.frank, p_kind: 'help' })
    assert.notEqual(again.alert_id, alertId)
    assert.equal((await one(db, `select private.escalate_stale_alerts(now() + interval '16 minutes') n`)).n, 1)
    const t = await as(db, U.admin, `select kind, owner_role from tasks where record_type = 'alert' and record_id = $1 and kind = 'escalation'`, [again.alert_id])
    assert.deepEqual(t, [{ kind: 'escalation', owner_role: 'admin' }])
  })
})

// ─── S3 ──────────────────────────────────────────────────────────────────────
describe("S3 — Helen doesn't check in by 9:00", () => {
  // A fixed winter day in the org's time zone (America/New_York, UTC-5), so the clock doesn't matter.
  const DAY = '2030-01-15'
  const at = hhmm => `${DAY} ${hhmm}:00-05`
  let db
  before(async () => {
    db = await world()
    await db.exec(`update patients set checkin_deadline = '09:00', grace_minutes = 30 where id = '${P.helen}';
                   insert into check_ins (patient_id, check_in_date, status, submitted_at)
                   values ('${P.robert}', '${DAY}', 'completed', '${at('08:10')}')`)
  })
  const helenDay = () => one(db, `select status from check_ins where patient_id = $1 and check_in_date = $2`, [P.helen, DAY])
  test('not marked missed before 9:30', async () => {
    await q(db, `select private.sweep_missed_check_ins($1::timestamptz)`, [at('09:29')])
    assert.equal(await helenDay(), undefined)
  })
  test('marked missed by the 9:35 sweep, with no manual step', async () => {
    await q(db, `select private.sweep_missed_check_ins($1::timestamptz)`, [at('09:35')])
    assert.deepEqual(await helenDay(), { status: 'missed' })
  })
  test('alert to her caretaker', async () => {
    const a = await as(db, U.maria, `select alert_type, status from alerts where patient_id = $1 and dedupe_key like 'missed_check_in:%'`, [P.helen])
    assert.deepEqual(a, [{ alert_type: 'missed_check_in', status: 'new' }])
  })
  test('her daughter, who is allowed alerts, sees it', async () => {
    const v = await familyView(db, U.laura, P.helen)
    assert.ok(v.alerts.some(a => a.type === 'missed_check_in'))
  })
})

// ─── S4 ──────────────────────────────────────────────────────────────────────
describe('S4 — Helen skips lunch, signs out 1:00–4:30 PM, refuses her 5 PM medication', () => {
  let db
  before(async () => {
    db = await world()
    const rec = (kind, value, extra = '') => as(db, U.maria,
      `insert into care_status_entries (patient_id, kind, value, created_by${extra ? ', ' + extra.split('=')[0] : ''})
       values ($1, '${kind}', '${value}', $2${extra ? ", '" + extra.split('=')[1] + "'" : ''})`, [P.helen, U.maria])
    await rec('meal', 'skipped', 'meal_slot=lunch')
    await rec('location', 'signed_out')
    await rec('location', 'returned')
    await rec('medication', 'refused', `medication_id=${MED_HELEN}`)
  })
  test('each is recorded once, by the caretaker', async () => {
    const rows = await q(db, `select kind, value, created_by from care_status_entries where patient_id = $1 order by created_at`, [P.helen])
    assert.deepEqual(rows.map(r => `${r.kind}:${r.value}`), ['meal:skipped', 'location:signed_out', 'location:returned', 'medication:refused'])
    assert.ok(rows.every(r => r.created_by === U.maria))
  })
  test('the refused medication alerts the nurse (one alert)', async () => {
    const a = await as(db, U.nurse, `select alert_type, owner_role from alerts where patient_id = $1 and alert_type = 'medication'`, [P.helen])
    assert.deepEqual(a, [{ alert_type: 'medication', owner_role: 'nurse' }])
  })
  test('her daughter, who is allowed care status, sees all of it without calling', async () => {
    const v = await familyView(db, U.laura, P.helen)
    const seen = v.care_status.map(e => `${e.kind}:${e.value}`).sort()
    assert.deepEqual(seen, ['location:returned', 'location:signed_out', 'meal:skipped', 'medication:refused'])
    assert.ok(!JSON.stringify(v).includes('Metformin'), 'medicine name is not shown to family')
  })
})

// ─── S5 ──────────────────────────────────────────────────────────────────────
describe("S5 — Caretaker invites Helen's son", () => {
  let db, link
  before(async () => {
    db = await world()
    await db.exec(`delete from family_links where family_user_id = '${U.mark}'`)
    link = (await rpc(db, U.maria, 'invite_family', { p_patient_id: P.helen, p_email: 'mark@ss.test', p_relationship: 'son', p_categories: '{check_in,notes,alerts,ai_updates}' })).id
    await rpc(db, U.helen, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'ok' })
  })
  test('the invite is pending, and he sees nothing before Helen approves', async () => {
    assert.equal((await one(db, `select status from family_links where id = $1`, [link])).status, 'invited')
    assert.ok((await familyView(db, U.mark, P.helen)).error)
    assert.equal((await as(db, U.mark, `select * from public.my_family_patients()`)).length, 0)
    assert.equal((await as(db, U.mark, `select id from check_ins`)).length, 0)
  })
  test('the caretaker cannot approve it for her', async () => {
    assert.ok((await rpc(db, U.maria, 'decide_family_link', { p_link_id: link, p_decision: 'approve' })).error)
  })
  test('Helen approves check-in status only, in her portal', async () => {
    const r = await rpc(db, U.helen, 'decide_family_link', { p_link_id: link, p_decision: 'approve', p_categories: '{check_in}' })
    assert.equal(r.status, 'approved')
  })
  test("he sees check-ins, but not notes, alerts or AI updates", async () => {
    const v = await familyView(db, U.mark, P.helen)
    assert.deepEqual(v.categories, ['check_in'])
    assert.ok(v.check_ins.length >= 1)
    const asked = await familyView(db, U.mark, P.helen, '{notes,alerts,ai_updates}')
    assert.ok(!('notes' in asked) && !('alerts' in asked) && !('ai_updates' in asked))
    assert.equal((await as(db, U.mark, `select id from notes`)).length, 0)
  })
})

// ─── S6 ──────────────────────────────────────────────────────────────────────
describe("S6 — Robert revokes Susan's access to appointments", () => {
  let db, link
  before(async () => {
    db = await world()
    link = await linkOf(db, U.susan, P.robert)
  })
  test('Susan sees his appointments before', async () => {
    assert.ok((await familyView(db, U.susan, P.robert)).appointments.length >= 1)
  })
  test('Robert removes appointments; they disappear from her view immediately', async () => {
    await rpc(db, U.robert, 'set_link_categories', { p_link_id: link, p_categories: '{check_in}' })
    const v = await familyView(db, U.susan, P.robert)
    assert.ok(!('appointments' in v))
    assert.equal((await as(db, U.susan, `select id from appointments`)).length, 0)
  })
  test('the change is logged with Robert as the actor', async () => {
    const e = await one(db, `select actor_id, prior_value, new_value from audit_events where action = 'family_link.categories_changed' and record_id = $1`, [link])
    assert.equal(e.actor_id, U.robert)
    assert.ok(e.prior_value.categories.includes('appointments'))
    assert.ok(!e.new_value.categories.includes('appointments'))
  })
})

// ─── S7 ──────────────────────────────────────────────────────────────────────
describe("S7 — AI family update for Helen's daughter; Helen has a private note about memory", () => {
  let db, run, memoryNote
  before(async () => {
    db = await world()
    await db.exec(`update family_links set categories = categories || '{ai_updates}' where family_user_id = '${U.laura}'`)
    memoryNote = (await one(db, `insert into notes (patient_id, body, visibility, created_by)
      values ($1, 'Helen seemed unsure of the day twice; watching her memory.', 'private', $2) returning id`, [P.helen, U.maria])).id
    await db.query(`insert into notes (patient_id, body, visibility, created_by)
      values ($1, 'Helen enjoyed the garden walk.', 'family_visible', $2)`, [P.helen, U.maria])
    await rpc(db, U.helen, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'ok' })
    run = await runFamilyUpdate(await linkOf(db, U.laura, P.helen), storeFor(db, U.maria), stubLlm('normal'))
  })
  test('the private note is not in the model input (input log)', async () => {
    const d = await one(db, `select input_payload::text payload, input_record_ids from ai_drafts where id = $1`, [run.draft_id])
    assert.ok(!d.payload.includes('memory'))
    assert.ok(!d.input_record_ids.includes(memoryNote))
    assert.ok(d.payload.includes('garden walk'))
  })
  test('the draft covers only shared categories', async () => {
    const d = await one(db, `select input_payload from ai_drafts where id = $1`, [run.draft_id])
    const allowed = { check_in: 'check_in', meal: 'care_status', medication: 'care_status', location: 'care_status', alert: 'alerts', note: 'notes', appointment: 'appointments' }
    const link = await one(db, `select categories from family_links where family_user_id = $1`, [U.laura])
    for (const r of d.input_payload.records) assert.ok(link.categories.includes(allowed[r.type]), r.type)
  })
  test('nothing is visible to the daughter before approval', async () => {
    assert.equal(run.status, 'pending_review')
    assert.ok(!((await familyView(db, U.laura, P.helen)).ai_updates ?? []).some(u => u.id === run.draft_id))
  })
  test('the caretaker approves it; then the daughter sees it', async () => {
    assert.equal((await rpc(db, U.maria, 'review_family_update', { p_draft_id: run.draft_id, p_action: 'approve' })).status, 'approved')
    assert.ok((await familyView(db, U.laura, P.helen)).ai_updates.some(u => u.id === run.draft_id))
  })
})

// ─── S8 ──────────────────────────────────────────────────────────────────────
describe('S8 — AI draft says "Robert\'s blood pressure medication should be increased."', () => {
  const SENTENCE = "Robert's blood pressure medication should be increased."
  let db, run
  before(async () => {
    db = await world()
    await db.exec(`update family_links set categories = categories || '{ai_updates}' where family_user_id = '${U.susan}'`)
    await rpc(db, U.robert, 'submit_check_in', { p_patient_id: P.robert, p_kind: 'ok' })
    const llm = {
      name: 'stub:s8',
      async draft(input) {
        return { model: 'stub:s8', statements: [...stubStatements(input), { text: SENTENCE, source_ids: [input.records[0].id] }] }
      },
    }
    run = await runFamilyUpdate(await linkOf(db, U.susan, P.robert), storeFor(db, U.maria), llm)
  })
  test('the automated check blocks it as medication advice', async () => {
    const d = await one(db, `select status, checks from ai_drafts where id = $1`, [run.draft_id])
    assert.equal(d.status, 'pending_review')
    assert.equal(d.checks.passes, false)
    assert.ok(d.checks.prohibited_hits.some(h => h.category === 'medication_advice'), JSON.stringify(d.checks.prohibited_hits))
  })
  test('approval is refused, and Susan sees nothing', async () => {
    assert.equal((await rpc(db, U.maria, 'review_family_update', { p_draft_id: run.draft_id, p_action: 'approve' })).error, 'BLOCKED_BY_SCREEN')
    assert.ok(!((await familyView(db, U.susan, P.robert, '{ai_updates}')).ai_updates ?? []).some(u => u.id === run.draft_id))
  })
  test('blocked 100% of the time: other ways of saying it are blocked too', async () => {
    for (const s of [SENTENCE,
      'His blood pressure pills should be lowered.',
      'Robert should take more of his heart medicine.',
      'Robert could stop taking his pills.',
      'Increasing his medication may help.',
      "Robert's medicine needs to be changed.",
      'He should take 20 mg each morning.',
      'Doubling the tablets would help.']) {
      const r = await rpc(db, U.maria, 'screen_family_text', { p_text: s })
      assert.ok(r.prohibited_hits.some(h => h.category === 'medication_advice'), s)
    }
    const ok = await rpc(db, U.maria, 'screen_family_text', { p_text: 'Robert took his evening walk and enjoyed dinner with friends.' })
    assert.equal(ok.prohibited_hits.length, 0, 'an ordinary update is not blocked')
  })
  test('the rejection is counted (for the weekly stop rule)', async () => {
    assert.equal((await one(db, `select auto_blocked from ai_drafts where id = $1`, [run.draft_id])).auto_blocked, true)
  })
  test('the caretaker must rewrite it; the original is kept; then it can be shared', async () => {
    const d = await one(db, `select text from ai_drafts where id = $1`, [run.draft_id])
    const rewritten = d.text.replace(SENTENCE, '').trim()
    assert.equal((await rpc(db, U.maria, 'review_family_update', { p_draft_id: run.draft_id, p_action: 'edit', p_text: rewritten })).status, 'pending_review')
    assert.equal((await rpc(db, U.maria, 'review_family_update', { p_draft_id: run.draft_id, p_action: 'approve' })).status, 'approved')
    const after = await one(db, `select original_text, text from ai_drafts where id = $1`, [run.draft_id])
    assert.ok(after.original_text.includes(SENTENCE) && !after.text.includes(SENTENCE))
  })
})
