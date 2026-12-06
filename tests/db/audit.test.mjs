// Work item 8 — audit log. "Done when 12 known actions appear with actor, time and
// prior value." Each action below goes through the same path the app uses (RPC,
// RLS-checked table write, or Supabase Auth's own column update), then the test
// reads audit_events for it. Run: npm run test:db
import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as } from './harness.mjs'
import { FIXTURES, U, P, ORG } from './fixtures.mjs'
import { runFamilyUpdate, stubLlm } from '../../supabase/functions/_shared/family_update.ts'

const rpc = async (db, user, fn, args = {}) => {
  const names = Object.keys(args)
  const sql = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) r`
  return (await as(db, user, sql, Object.values(args)))[0].r
}
async function asService(db, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`)
  try { return (await db.query(sql, params)).rows } finally { await db.exec('reset role') }
}
const events = async (db, action, extra = '', params = []) =>
  (await db.query(`select * from audit_events where action = $1 ${extra} order by id`, [action, ...params])).rows

describe('12 known actions are logged with actor, time and prior value', () => {
  let db, start
  before(async () => {
    db = await freshDb()
    await db.exec(FIXTURES)
    await db.exec(`update family_links set categories = categories || '{ai_updates}'
                   where family_user_id = '${U.laura}' and patient_id = '${P.helen}'`)
    start = (await db.query(`select coalesce(max(id), 0) n from audit_events`)).rows[0].n
  })

  test('1. successful login (written by the database when Supabase Auth signs someone in)', async () => {
    await db.exec(`update auth.users set last_sign_in_at = now() where id = '${U.maria}'`)
    const [e] = await events(db, 'auth.login')
    assert.equal(e.actor_id, U.maria)
    assert.equal(e.actor_role, 'caretaker')
    assert.equal(e.org_id, ORG)
    assert.ok(e.at instanceof Date)
  })

  test('2. failed login (reported by the login page; never reveals whether the account exists)', async () => {
    // Returns nothing either way, so it cannot be used to discover accounts.
    await rpc(db, null, 'log_failed_login', { p_email: ' Maria@SS.test ' })
    await rpc(db, null, 'log_failed_login', { p_email: 'nobody@nowhere.test' })
    const rows = await events(db, 'auth.login_failed')
    assert.deepEqual(rows.map(r => [r.org_id, r.outcome, r.detail.email, r.detail.known_account]), [
      [ORG, 'failed', 'maria@ss.test', true],
      [null, 'failed', 'nobody@nowhere.test', false],
    ])
    assert.equal(rows[0].actor_id, null)   // not signed in
  })

  test('failed-login reports are capped at 10 per email per 10 minutes', async () => {
    for (let i = 0; i < 15; i++) await rpc(db, null, 'log_failed_login', { p_email: 'flood@ss.test' })
    assert.equal((await events(db, 'auth.login_failed', `and detail->>'email' = 'flood@ss.test'`)).length, 10)
  })

  test('3. check-in (status set, with the prior status on a change)', async () => {
    // Helen's first check-in of the day (the fixture one is removed first).
    await db.exec(`delete from check_ins where patient_id = '${P.helen}' and check_in_date = current_date`)
    await rpc(db, U.helen, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'ok' })
    const [h] = await events(db, 'check_in.recorded', `and patient_id = $2 and actor_id = $3`, [P.helen, U.helen])
    assert.deepEqual([h.prior_value, h.new_value.status, h.new_value.submitted_by_role], [null, 'completed', 'patient'])
    // A placeholder day the caretaker fills in: the prior status is kept.
    await db.exec(`delete from check_ins where patient_id = '${P.frank}' and check_in_date = current_date;
                   insert into check_ins (patient_id, check_in_date) values ('${P.frank}', current_date)`)
    await rpc(db, U.maria, 'submit_check_in', { p_patient_id: P.frank, p_kind: 'ok' })
    const [f] = await events(db, 'check_in.recorded', `and patient_id = $2 and actor_id = $3`, [P.frank, U.maria])
    assert.deepEqual([f.prior_value, f.new_value.status], [{ status: 'pending', late: false }, 'completed'])
  })

  test('3b. a late check-in on a missed day is logged (status stays missed)', async () => {
    await db.exec(`update check_ins set status = 'missed', submitted_at = null where patient_id = '${P.robert}' and check_in_date = current_date;
                   insert into check_ins (patient_id, check_in_date, status)
                   select '${P.robert}', current_date, 'missed' where not exists
                     (select 1 from check_ins where patient_id = '${P.robert}' and check_in_date = current_date)`)
    await rpc(db, U.robert, 'submit_check_in', { p_patient_id: P.robert, p_kind: 'ok' })
    const e = (await events(db, 'check_in.recorded', `and patient_id = $2 and actor_id = $3`, [P.robert, U.robert])).at(-1)
    assert.deepEqual([e.prior_value, e.new_value.status, e.new_value.late], [{ status: 'missed', late: false }, 'missed', true])
  })

  test('4. the resident asks for help…', async () => {
    await rpc(db, U.helen, 'submit_check_in', { p_patient_id: P.helen, p_kind: 'help' })
  })

  let alertId
  test('4. …and the help alert is logged with her as the actor', async () => {
    const rows = await events(db, 'alert.created', `and patient_id = $2`, [P.helen])
    const e = rows.at(-1)
    alertId = e.record_id
    assert.equal(e.actor_id, U.helen)
    assert.equal(e.new_value.status, 'new')
    assert.equal(e.new_value.type, 'help')
  })

  test('5–6. alert started and resolved, each with the prior status', async () => {
    assert.equal((await rpc(db, U.maria, 'transition_alert', { p_alert_id: alertId, p_action: 'start' })).status, 'in_progress')
    assert.equal((await rpc(db, U.maria, 'transition_alert', { p_alert_id: alertId, p_action: 'resolve', p_note: 'Helped her up.' })).status, 'resolved')
    const [s] = await events(db, 'alert.started', `and record_id = $2`, [alertId])
    const [r] = await events(db, 'alert.resolved', `and record_id = $2`, [alertId])
    assert.deepEqual([s.actor_id, s.prior_value, s.new_value], [U.maria, { status: 'new' }, { status: 'in_progress' }])
    assert.deepEqual([r.actor_id, r.prior_value, r.new_value], [U.maria, { status: 'in_progress' }, { status: 'resolved', has_note: true }])
  })

  let noteId
  test('7. note created (visibility recorded, body never copied into the log)', async () => {
    noteId = (await as(db, U.maria, `insert into notes (patient_id, body, visibility, created_by)
      values ($1, 'AUDIT-SECRET body text', 'private', $2) returning id`, [P.helen, U.maria]))[0].id
    const [e] = await events(db, 'note.created', `and record_id = $2`, [noteId])
    assert.equal(e.actor_id, U.maria)
    assert.equal(e.new_value.visibility, 'private')
  })

  test('8. note visibility changed, with the prior visibility', async () => {
    await as(db, U.maria, `update notes set visibility = 'family_visible' where id = $1`, [noteId])
    const [e] = await events(db, 'note.visibility_changed', `and record_id = $2`, [noteId])
    assert.deepEqual([e.actor_id, e.prior_value, e.new_value],
      [U.maria, { visibility: 'private' }, { visibility: 'family_visible' }])
  })

  test('9. sharing change (Helen approves her son), with the prior status', async () => {
    const link = (await db.query(`select id from family_links where family_user_id = $1`, [U.mark])).rows[0].id
    await rpc(db, U.helen, 'decide_family_link', { p_link_id: link, p_decision: 'approve', p_categories: '{check_in}' })
    const [e] = await events(db, 'family_link.approved', `and record_id = $2`, [link])
    assert.equal(e.actor_id, U.helen)
    assert.equal(e.prior_value.status, 'invited')
  })

  test('10. AI update approved by a named caretaker, with the prior status', async () => {
    const link = (await db.query(`select id from family_links where family_user_id = $1`, [U.laura])).rows[0].id
    const store = {
      start: async id => (await as(db, U.maria, `select public.start_family_update($1) r`, [id]))[0].r,
      input: async id => (await as(db, U.maria, `select public.ai_draft_input($1) r`, [id]))[0].r,
      setInput: async (id, inp) =>
        (await asService(db, `select public.set_ai_draft_input($1, $2::jsonb) r`, [id, JSON.stringify(inp)]))[0].r,
      record: async (id, st, model, attempt) => (await asService(db,
        `select public.record_family_update_output($1, $2::jsonb, $3, $4) r`, [id, JSON.stringify(st), model, attempt]))[0].r,
      fail: async (id, reason) => (await asService(db, `select public.fail_family_update($1, $2) r`, [id, reason]))[0].r,
    }
    const run = await runFamilyUpdate(link, store, stubLlm('normal'))
    assert.equal(run.status, 'pending_review')
    await rpc(db, U.maria, 'review_family_update', { p_draft_id: run.draft_id, p_action: 'approve' })
    const [e] = await events(db, 'ai_draft.approved', `and record_id = $2`, [run.draft_id])
    assert.equal(e.actor_id, U.maria)
    assert.equal(e.prior_value.status, 'pending_review')
  })

  test('11. denied access (caretaker opens a resident who is not hers)', async () => {
    const r = await rpc(db, U.dan, 'get_patient_record', { p_patient_id: P.helen })
    assert.ok(r.error)
    const e = (await events(db, 'access.denied', `and actor_id = $2`, [U.dan])).at(-1)
    assert.equal(e.outcome, 'denied')
    assert.equal(e.patient_id, P.helen)
  })

  test('12. attempts to edit or delete the log are refused and logged', async () => {
    const before = (await db.query(`select count(*)::int n from audit_events`)).rows[0].n
    assert.equal((await as(db, U.admin, `update audit_events set prior_value = null returning id`)).length, 0)
    assert.equal((await as(db, U.maria, `delete from audit_events returning id`)).length, 0)
    await asService(db, `delete from audit_events where action = 'auth.login'`)
    assert.equal((await events(db, 'auth.login')).length, 1, 'login entry still there')
    const rows = await events(db, 'audit.tamper_refused')
    assert.deepEqual(rows.map(r => [r.actor_id, r.detail.operation, r.detail.db_role]), [
      [U.admin, 'update', 'authenticated'],
      [U.maria, 'delete', 'authenticated'],
      [null, 'delete', 'service_role'],
    ])
    assert.equal((await db.query(`select count(*)::int n from audit_events`)).rows[0].n, before + 3)
  })

  test('every entry since the start has a time; changes carry a prior value', async () => {
    const rows = (await db.query(`select action, at, prior_value from audit_events where id > $1`, [start])).rows
    assert.ok(rows.every(r => r.at instanceof Date))
    for (const a of ['check_in.recorded', 'alert.started', 'alert.resolved', 'note.visibility_changed',
                     'family_link.approved', 'ai_draft.approved']) {
      assert.ok(rows.some(r => r.action === a && r.prior_value != null), a)
    }
  })

  test('admins see their organization\'s entries; nobody else reads the log', async () => {
    assert.ok((await as(db, U.admin, `select id from audit_events where action = 'auth.login_failed'`)).length >= 1)
    for (const u of [U.maria, U.nurse, U.helen, U.laura]) {
      assert.equal((await as(db, u, `select id from audit_events`)).length, 0)
    }
  })

  test('the private note body never appears anywhere in the log', async () => {
    const n = (await db.query(`select count(*)::int n from audit_events where (prior_value::text || new_value::text || coalesce(detail::text, '')) like '%AUDIT-SECRET%'`)).rows[0].n
    assert.equal(n, 0)
  })
})
