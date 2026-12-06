// AI Care Insights for staff (scope change 2026-12-05). Runs the real pipeline
// code (supabase/functions/_shared/care_summary.ts) against the real migrations,
// with the deterministic stub model. No API key, no network.
// Dates use the organization's local day (private.org_today), so the suite
// passes at any hour. Run: npm run test:db
import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as, asFails } from './harness.mjs'
import { FIXTURES, U, P, ORG, MED_HELEN } from './fixtures.mjs'
import { runCareSummary, careStubLlm } from '../../supabase/functions/_shared/care_summary.ts'

// Extra history so the rules have something to find:
//   Helen  — 2 missed check-ins, medicine refused twice (one from the fixtures).
//   Robert — 2 help requests (one from the fixtures).
//   Frank  — on-time check-ins two hours later this week than last week.
const HISTORY = `
insert into public.check_ins (patient_id, check_in_date, status) values
  ('${P.helen}', private.org_today('${ORG}') - 1, 'missed'),
  ('${P.helen}', private.org_today('${ORG}') - 2, 'missed');
insert into public.care_status_entries (patient_id, kind, value, medication_id, observed_at, created_by) values
  ('${P.helen}', 'medication', 'refused', '${MED_HELEN}', now() - interval '2 days', '${U.maria}');
insert into public.alerts (org_id, patient_id, alert_type, severity, title, owner_role, created_at) values
  ('${ORG}', '${P.robert}', 'help', 'urgent', 'Robert requested help again', 'caretaker', now() - interval '1 day');
insert into public.check_ins (patient_id, check_in_date, status, mood, submitted_at)
select '${P.frank}', d, 'completed', 'good',
       ((d::text || case when d > private.org_today('${ORG}') - 7 then ' 10:00' else ' 08:00' end)::timestamp
         at time zone 'America/New_York')
from (select private.org_today('${ORG}') - g as d from generate_series(1, 3) g
      union all select private.org_today('${ORG}') - g from generate_series(8, 10) g) days;
`

async function setup() {
  const db = await freshDb()
  await db.exec(FIXTURES)
  await db.exec(HISTORY)
  return db
}
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0]
const rpc = async (db, user, fn, ...args) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ')
  return (await as(db, user, `select public.${fn}(${ph}) r`, args))[0].r
}
async function asService(db, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`)
  try { return (await db.query(sql, params)).rows } finally { await db.exec('reset role') }
}
const storeFor = (db, user) => ({
  start: async id => rpc(db, user, 'start_care_summary', id),
  record: async (id, st, model, attempt) =>
    (await asService(db, `select public.record_care_summary_output($1, $2::jsonb, $3, $4) r`, [id, JSON.stringify(st), model, attempt]))[0].r,
  fail: async (id, reason) => (await asService(db, `select public.fail_care_summary($1, $2) r`, [id, reason]))[0].r,
})
const codes = flags => flags.map(f => f.code).sort()

describe('Pattern flags (fixed rules)', () => {
  let db
  before(async () => { db = await setup() })

  test('each resident gets the flags their records support', async () => {
    const helen = await rpc(db, U.maria, 'get_care_insights', P.helen)
    const robert = await rpc(db, U.maria, 'get_care_insights', P.robert)
    const frank = await rpc(db, U.maria, 'get_care_insights', P.frank)
    assert.deepEqual(codes(helen.flags), ['medication_not_taken', 'missed_check_ins'])
    assert.deepEqual(codes(robert.flags), ['help_requests'])
    assert.deepEqual(codes(frank.flags), ['later_check_ins'])
    assert.equal(frank.flags[0].count, 120)
  })

  test('every flag cites real records of that resident', async () => {
    const helen = await rpc(db, U.maria, 'get_care_insights', P.helen)
    const missed = helen.flags.find(f => f.code === 'missed_check_ins')
    assert.equal(missed.source_ids.length, 2)
    const rows = (await db.query(`select patient_id, status from check_ins where id = any($1::uuid[])`, [missed.source_ids])).rows
    assert.ok(rows.length === 2 && rows.every(r => r.patient_id === P.helen && r.status === 'missed'))
  })

  test('thresholds come from the active rule config', async () => {
    await db.exec(`update rule_configs set insight_thresholds = insight_thresholds || '{"missed_check_ins": 3}' where org_id = '${ORG}'`)
    const helen = await rpc(db, U.maria, 'get_care_insights', P.helen)
    assert.deepEqual(codes(helen.flags), ['medication_not_taken'])
    await db.exec(`update rule_configs set insight_thresholds = insight_thresholds || '{"missed_check_ins": 2}' where org_id = '${ORG}'`)
  })
})

describe('Who can see insights', () => {
  let db
  before(async () => { db = await setup() })

  test('assigned caretaker, admin and nurse can open a resident', async () => {
    for (const who of [U.maria, U.admin, U.nurse]) {
      const r = await rpc(db, who, 'get_care_insights', P.helen)
      assert.equal(r.patient_id, P.helen, who)
    }
  })

  test('unassigned staff, residents, family and other orgs are refused, and it is logged', async () => {
    for (const who of [U.dan, U.helen, U.laura, U.admin2]) {
      assert.deepEqual(await rpc(db, who, 'get_care_insights', P.helen), { error: 'NOT_IN_SCOPE' }, who)
    }
    assert.equal((await one(db, `select count(*)::int n from audit_events where detail->>'via' = 'get_care_insights' and outcome = 'denied'`)).n, 4)
    assert.deepEqual(await rpc(db, null, 'get_care_insights', P.helen).catch(e => ({ error: e.message })),
      { error: 'permission denied for function get_care_insights' })
  })

  test('the overview lists only residents in scope, most flags first', async () => {
    const maria = await rpc(db, U.maria, 'get_care_insights_overview')
    // Ties on flag count are ordered by last name (Miller before Romano).
    assert.deepEqual(maria.map(r => r.first_name), ['Helen', 'Robert', 'Frank'])
    assert.deepEqual((await rpc(db, U.dan, 'get_care_insights_overview')).map(r => r.first_name), ['Robert'])
    assert.equal((await rpc(db, U.nurse, 'get_care_insights_overview')).length, 3)
    assert.deepEqual(await rpc(db, U.laura, 'get_care_insights_overview'), [])
    assert.deepEqual(await rpc(db, U.helen, 'get_care_insights_overview'), [])
  })

  test('unassigned staff and family cannot start a summary', async () => {
    for (const who of [U.dan, U.laura, U.helen]) {
      assert.deepEqual(await rpc(db, who, 'start_care_summary', P.helen), { error: 'NOT_ALLOWED' }, who)
    }
  })
})

describe('AI care summary — input filter and checks', () => {
  let db, run
  before(async () => {
    db = await setup()
    run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('normal'))
  })

  test('the stub summary passes the source check and the screen', async () => {
    assert.equal(run.status, 'pending_review')
    const d = await one(db, `select purpose, checks, prompt_version, recipient_id, published_at from ai_drafts where id = $1`, [run.draft_id])
    assert.equal(d.purpose, 'care_summary')
    assert.equal(d.checks.passes, true, JSON.stringify(d.checks))
    assert.equal(d.prompt_version, 'care-summary-v1')
    assert.equal(d.recipient_id, null)
    assert.equal(d.published_at, null)
  })

  test('no notes, free text, medicine names, staff names or alert titles are sent', async () => {
    const d = await one(db, `select input_payload, input_payload::text payload from ai_drafts where id = $1`, [run.draft_id])
    for (const secret of ['HELEN-PRIVATE', 'HELEN-STAFF', 'HELEN-FAMILY', 'HELEN-PATIENT', 'Metformin', 'Maria',
                          'Helen missed check-in', 'diabetes', 'Penicillin', 'eye exam', 'Drink water']) {
      assert.ok(!d.payload.toLowerCase().includes(secret.toLowerCase()), secret)
    }
    const types = new Set(d.input_payload.records.map(r => r.type))
    for (const t of types) assert.ok(['check_in', 'meal', 'medication', 'location', 'alert'].includes(t), t)
    const kinds = new Set(d.input_payload.records.filter(r => r.type === 'alert').map(r => r.kind))
    for (const k of kinds) assert.ok(['help', 'medication'].includes(k), k)
  })

  test('the model is given the flags, each with sources that were sent', async () => {
    const d = await one(db, `select input_payload, input_record_ids from ai_drafts where id = $1`, [run.draft_id])
    assert.deepEqual(codes(d.input_payload.flags), ['medication_not_taken', 'missed_check_ins'])
    for (const f of d.input_payload.flags) for (const id of f.source_ids) assert.ok(d.input_record_ids.includes(id))
  })

  test('staff see the statements with their sources', async () => {
    const r = await rpc(db, U.nurse, 'get_care_insights', P.helen)
    assert.equal(r.summary.status, 'pending_review')
    assert.ok(r.summary.statements.length >= 2)
    const ids = new Set(r.summary.records.map(x => x.id))
    for (const s of r.summary.statements) for (const id of s.source_ids) assert.ok(ids.has(id))
  })

  test('a second request while one is running is refused; a stuck one is closed after 3 minutes', async () => {
    const first = await rpc(db, U.maria, 'start_care_summary', P.robert)
    assert.ok(first.draft_id)
    assert.deepEqual(await rpc(db, U.admin, 'start_care_summary', P.robert), { error: 'DRAFT_IN_PROGRESS' })
    // stamp_record keeps created_at fixed, so backdate with user triggers off (test only).
    await db.exec('alter table ai_drafts disable trigger user')
    await db.query(`update ai_drafts set created_at = now() - interval '5 minutes' where id = $1`, [first.draft_id])
    await db.exec('alter table ai_drafts enable trigger user')
    assert.ok((await rpc(db, U.admin, 'start_care_summary', P.robert)).draft_id)
    assert.equal((await one(db, `select status from ai_drafts where id = $1`, [first.draft_id])).status, 'needs_manual')
  })
})

describe('AI care summary — failures never show bad text', () => {
  test('medicine advice is retried once, then withheld', async () => {
    const db = await setup()
    const run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('bad_advice'))
    assert.deepEqual([run.status, run.attempts], ['needs_manual', 2])
    const r = await rpc(db, U.maria, 'get_care_insights', P.helen)
    assert.equal(r.summary.reason, 'Blocked by the content screen')
    assert.deepEqual(r.summary.statements, [])
    assert.ok(r.summary.problem_categories.includes('medication_advice'))
    assert.ok(!JSON.stringify(r).includes('Metformin'))
    assert.equal((await one(db, `select count(*)::int n from audit_events where action = 'ai_draft.blocked'`)).n, 1)
  })

  test('a screen failure on the first try is fixed by the regeneration', async () => {
    const db = await setup()
    const run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('bad_advice_once'))
    assert.deepEqual([run.status, run.attempts], ['pending_review', 2])
  })

  test('unsourced statements fail the source check twice → needs_manual', async () => {
    const db = await setup()
    const run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('unsourced'))
    assert.deepEqual([run.status, run.attempts], ['needs_manual', 2])
    assert.equal((await rpc(db, U.maria, 'get_care_insights', P.helen)).summary.reason, 'Source check failed after regeneration')
  })

  test('AI down → needs_manual, flags still shown', async () => {
    const db = await setup()
    const run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('down'))
    assert.equal(run.status, 'needs_manual')
    const r = await rpc(db, U.maria, 'get_care_insights', P.helen)
    assert.match(r.summary.reason, /AI unavailable/)
    assert.equal(r.flags.length, 2)
  })

  test('signed-in users cannot record model output', async () => {
    const db = await setup()
    const { draft_id } = await rpc(db, U.maria, 'start_care_summary', P.helen)
    const msg = await asFails(db, U.maria, `select public.record_care_summary_output($1, '[]'::jsonb, 'x', 1)`, [draft_id])
    assert.match(msg, /permission denied/)
    assert.match(await asFails(db, U.maria, `select public.fail_care_summary($1, 'x')`, [draft_id]), /permission denied/)
  })
})

describe('AI care summary — review, isolation from family updates', () => {
  let db, run
  before(async () => {
    db = await setup()
    run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('normal'))
  })

  test('the pipeline cannot review its own output; unassigned staff are refused and logged', async () => {
    const r = (await asService(db, `select public.review_care_summary($1, 'confirm') r`, [run.draft_id]))[0].r
    assert.deepEqual(r, { error: 'NOT_AUTHENTICATED' })
    assert.deepEqual(await rpc(db, U.dan, 'review_care_summary', run.draft_id, 'confirm', null), { error: 'NOT_ALLOWED' })
    assert.equal((await one(db, `select count(*)::int n from audit_events where detail->>'via' = 'review_care_summary'`)).n, 1)
  })

  test('flagging needs a reason; the nurse confirms it', async () => {
    assert.deepEqual(await rpc(db, U.maria, 'review_care_summary', run.draft_id, 'flag', ' '), { error: 'REASON_REQUIRED' })
    assert.deepEqual(await rpc(db, U.nurse, 'review_care_summary', run.draft_id, 'confirm', null), { id: run.draft_id, status: 'approved' })
    const d = await one(db, `select reviewer_id, published_at from ai_drafts where id = $1`, [run.draft_id])
    assert.deepEqual(d, { reviewer_id: U.nurse, published_at: null })
  })

  test('a care summary can never be published or addressed to family', async () => {
    await assert.rejects(db.query(`update ai_drafts set published_at = now() where id = $1`, [run.draft_id]), /care_summary_staff_only/)
    await assert.rejects(db.query(`update ai_drafts set recipient_id = $2 where id = $1`, [run.draft_id, U.laura]), /care_summary_staff_only/)
    const run2 = await runCareSummary(P.robert, storeFor(db, U.maria), careStubLlm('normal'))
    assert.match(await asFails(db, U.maria, `select public.review_family_update($1, 'approve')`, [run2.draft_id]), /care_summary_staff_only/)
  })

  test('family never see care summaries', async () => {
    await db.exec(`update family_links set categories = categories || '{ai_updates}' where family_user_id = '${U.laura}'`)
    const view = (await as(db, U.laura, `select public.get_family_view($1) r`, [P.helen]))[0].r
    assert.ok(!(view.ai_updates ?? []).some(u => u.id === run.draft_id))
    assert.equal((await as(db, U.laura, `select id from ai_drafts where purpose = 'care_summary'`)).length, 0)
  })

  test('flagged care summaries do not pause family updates', async () => {
    await db.exec(`insert into ai_drafts (patient_id, purpose, status, reason, reviewer_id, reviewed_at)
                   select '${P.helen}', 'care_summary', 'rejected', 'wrong', '${U.maria}', now() from generate_series(1, 6)`)
    assert.equal((await one(db, `select private.apply_stop_rule('${ORG}') paused`)).paused, false)
    assert.equal((await one(db, `select drafting_enabled from rule_configs where org_id = '${ORG}'`)).drafting_enabled, true)
  })
})
