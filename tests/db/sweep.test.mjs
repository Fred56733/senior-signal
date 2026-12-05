// Work item 5 — missed check-in sweep (R2), heartbeat watchdog, escalation.
// Time is passed in explicitly, so these tests do not depend on the clock.
// Fixture org timezone: America/New_York (EST in January, UTC-5).
// Fixture patients use the default deadline 10:00 + 30 minutes grace.
// Run: npm run test:db
import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as, asFails } from './harness.mjs'
import { FIXTURES, U, P } from './fixtures.mjs'

const DAY = '2030-01-15'
const at = (localHHMM, day = DAY) => `${day} ${localHHMM}:00-05`   // local EST time as timestamptz
const plus = (iso, minutes) => new Date(new Date(iso).getTime() + minutes * 60000).toISOString()

async function setup() {
  const db = await freshDb()
  await db.exec(FIXTURES)
  return db
}
const q = async (db, sql, params = []) => (await db.query(sql, params)).rows
const one = async (db, sql, params = []) => (await q(db, sql, params))[0]
const sweep = async (db, now) => (await one(db, `select private.sweep_missed_check_ins($1::timestamptz) r`, [now])).r

describe('missed check-in sweep (R2)', () => {
  let db
  before(async () => {
    db = await setup()
    // Robert already checked in that day; Helen has a pending record; Frank and Zed have none.
    await db.query(`insert into check_ins (patient_id, check_in_date, status, submitted_at) values ($1, $2, 'completed', $3)`,
      [P.robert, DAY, at('08:05')])
    await db.query(`insert into check_ins (patient_id, check_in_date, status) values ($1, $2, 'pending')`, [P.helen, DAY])
  })

  test('before deadline + grace nothing is marked, but a heartbeat is written', async () => {
    const r = await sweep(db, at('10:29'))
    assert.equal(r.marked_missed, 0)
    assert.equal(r.alerts_created, 0)
    assert.equal((await one(db, `select count(*)::int n from job_heartbeats where job_name = 'missed_checkin_sweep'`)).n, 1)
  })

  test('after deadline + grace: missed, one alert and one task each; completed day untouched', async () => {
    const r = await sweep(db, at('10:31'))
    assert.equal(r.marked_missed, 3)     // Helen (pending -> missed), Frank, Zed
    assert.equal(r.alerts_created, 3)
    const days = await q(db, `select patient_id, status from check_ins where check_in_date = $1 order by patient_id`, [DAY])
    const status = Object.fromEntries(days.map(d => [d.patient_id, d.status]))
    assert.equal(status[P.robert], 'completed')
    assert.equal(status[P.helen], 'missed')
    assert.equal(status[P.frank], 'missed')
    assert.equal(status[P.other], 'missed')
  })

  test('running the sweep again creates no duplicates', async () => {
    const r1 = await sweep(db, at('10:36'))
    const r2 = await sweep(db, at('10:41'))
    assert.deepEqual([r1.marked_missed, r1.alerts_created, r2.marked_missed, r2.alerts_created], [0, 0, 0, 0])
    const n = await one(db, `select
      (select count(*)::int from alerts where dedupe_key like 'missed_check_in:%') alerts,
      (select count(*)::int from tasks t join alerts a on a.id = t.record_id where a.dedupe_key like 'missed_check_in:%') tasks,
      (select count(*)::int from job_heartbeats) beats`)
    assert.deepEqual(n, { alerts: 3, tasks: 3, beats: 4 })
  })

  test('alert goes to the primary caretaker, or to the admin role when there is none', async () => {
    const helen = await one(db, `select owner_id, owner_role, severity from alerts where patient_id = $1 and dedupe_key like 'missed_check_in:%'`, [P.helen])
    assert.deepEqual(helen, { owner_id: U.maria, owner_role: 'caretaker', severity: 'high' })
    const zed = await one(db, `select owner_id, owner_role from alerts where patient_id = $1 and dedupe_key like 'missed_check_in:%'`, [P.other])
    assert.deepEqual(zed, { owner_id: null, owner_role: 'admin' })
    const task = await one(db, `select t.owner_id, t.owner_role from tasks t join alerts a on a.id = t.record_id where a.patient_id = $1`, [P.other])
    assert.deepEqual(task, { owner_id: null, owner_role: 'admin' })
  })

  test('the next day is a new day: one new alert per patient', async () => {
    const r = await sweep(db, at('10:31', '2030-01-16'))
    assert.equal(r.alerts_created, 4)
  })

  test('the assigned caretaker sees the alert; an unassigned caretaker does not', async () => {
    const maria = await as(db, U.maria, `select id from alerts where patient_id = $1 and dedupe_key like 'missed_check_in:%'`, [P.helen])
    const dan = await as(db, U.dan, `select id from alerts where patient_id = $1 and dedupe_key like 'missed_check_in:%'`, [P.helen])
    assert.equal(maria.length, 2)
    assert.equal(dan.length, 0)
  })

  test('clients cannot run the sweep', async () => {
    const msg = await asFails(db, U.admin, `select private.sweep_missed_check_ins()`)
    assert.match(msg, /permission denied/)
  })
})

describe('escalation of stale urgent/high alerts', () => {
  let db
  const T = at('12:00')
  before(async () => {
    db = await setup()
    // Start from no alerts: fixture alerts carry real-clock timestamps.
    await db.exec(`delete from tasks; delete from alerts;`)
    const ins = (title, severity, status, minutesAgo) => db.query(
      `insert into alerts (org_id, patient_id, alert_type, severity, title, status, owner_id, created_at)
       select org_id, id, 'custom', $2, $1, $3, $4, $5::timestamptz from patients where id = $6`,
      [title, severity, status, U.maria, plus(T, -minutesAgo), P.helen])
    await ins('urgent-16', 'urgent', 'new', 16)
    await ins('high-14', 'high', 'new', 14)
    await ins('normal-60', 'normal', 'new', 60)
    await db.query(`insert into alerts (org_id, patient_id, alert_type, severity, title, status, owner_id, started_at, created_at)
      select org_id, id, 'custom', 'urgent', 'in-progress-30', 'in_progress', $1, $2::timestamptz, $2::timestamptz from patients where id = $3`,
      [U.maria, plus(T, -30), P.helen])
  })
  const escalate = async now => (await one(db, `select private.escalate_stale_alerts($1::timestamptz) n`, [now])).n
  const escalated = async () => (await q(db, `select title from alerts where escalated_at is not null order by title`)).map(r => r.title)

  test('only new urgent/high alerts older than 15 minutes escalate', async () => {
    assert.equal(await escalate(T), 1)
    assert.deepEqual(await escalated(), ['urgent-16'])
  })

  test('escalation sets escalated_at, adds an admin task and an audit entry, and keeps status new', async () => {
    const a = await one(db, `select status from alerts where title = 'urgent-16'`)
    assert.equal(a.status, 'new')
    const t = await q(db, `select owner_role, kind from tasks where kind = 'escalation'`)
    assert.deepEqual(t, [{ owner_role: 'admin', kind: 'escalation' }])
    assert.equal((await one(db, `select count(*)::int n from audit_events where action = 'alert.escalated'`)).n, 1)
  })

  test('running it again escalates nothing twice', async () => {
    assert.equal(await escalate(plus(T, 0.5)), 0)
    assert.equal((await one(db, `select count(*)::int n from tasks where kind = 'escalation'`)).n, 1)
  })

  test('the 14-minute alert escalates once it passes 15 minutes', async () => {
    assert.equal(await escalate(plus(T, 2)), 1)
    assert.deepEqual(await escalated(), ['high-14', 'urgent-16'])
  })

  test('escalation does not bypass the state machine: start then resolve still works', async () => {
    const id = (await one(db, `select id from alerts where title = 'urgent-16'`)).id
    const s = await as(db, U.maria, `select public.transition_alert($1, 'start') r`, [id])
    assert.equal(s[0].r.status, 'in_progress')
  })
})

describe('sweep heartbeat watchdog', () => {
  let db
  const T = at('09:00')
  before(async () => { db = await setup() })
  const check = async now => (await one(db, `select private.check_sweep_heartbeat($1::timestamptz) n`, [now])).n
  const sysAlerts = async () => (await one(db, `select count(*)::int n from alerts where title = 'Missed check-in sweep has stopped'`)).n

  test('no heartbeat at all raises one alert per organization', async () => {
    assert.equal(await check(T), 2)
    assert.equal(await check(plus(T, 1)), 0)   // same outage, no duplicate
  })

  test('a fresh heartbeat raises nothing', async () => {
    await sweep(db, plus(T, 2))
    assert.equal(await check(plus(T, 11)), 0)  // 9 minutes since the last run
  })

  test('sweep stopped for 12 minutes raises the heartbeat alert, once', async () => {
    const before = await sysAlerts()
    assert.equal(await check(plus(T, 14)), 2)  // 12 minutes since the last run
    assert.equal(await check(plus(T, 15)), 0)
    assert.equal(await sysAlerts(), before + 2)
  })

  test('admin sees the system alert; caretakers do not', async () => {
    const admin = await as(db, U.admin, `select id from alerts where title = 'Missed check-in sweep has stopped'`)
    const maria = await as(db, U.maria, `select id from alerts where title = 'Missed check-in sweep has stopped'`)
    assert.ok(admin.length >= 1)
    assert.equal(maria.length, 0)
  })

  test('sweep_status reports the last run to admins only', async () => {
    const a = (await as(db, U.admin, `select public.sweep_status() r`))[0].r
    assert.ok(a.last_run)
    assert.equal(a.stale_minutes, 10)
    const m = (await as(db, U.maria, `select public.sweep_status() r`))[0].r
    assert.deepEqual(m, { error: 'NOT_ALLOWED' })
  })
})
