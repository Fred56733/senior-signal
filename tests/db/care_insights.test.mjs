// AI Care Briefing (owner's spec "7. AI Care Briefing", 2026-12-06; first built
// 2026-12-05 as AI Care Insights). Runs the real pipeline code
// (supabase/functions/_shared/ai_draft.ts + care_summary.ts) against the real
// migrations, with the deterministic stub model. No API key, no network.
// Dates use the organization's local day (private.org_today), so the suite
// passes at any hour. Run: npm run test:db
import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as, asFails } from './harness.mjs'
import { FIXTURES, U, P, ORG, MED_HELEN } from './fixtures.mjs'
import { runCareSummary, careStubLlm } from '../../supabase/functions/_shared/care_summary.ts'
import { runFamilyUpdate, stubLlm } from '../../supabase/functions/_shared/family_update.ts'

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
  input: async id => (await as(db, user, `select public.ai_draft_input($1) r`, [id]))[0].r,
  setInput: async (id, inp) =>
    (await asService(db, `select public.set_ai_draft_input($1, $2::jsonb) r`, [id, JSON.stringify(inp)]))[0].r,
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

  test('unassigned staff and family cannot start a briefing', async () => {
    for (const who of [U.dan, U.laura, U.helen]) {
      assert.deepEqual(await rpc(db, who, 'start_care_summary', P.helen), { error: 'NOT_ALLOWED' }, who)
    }
  })
})

const payloadOf = async (db, id) => (await one(db, `select input_payload, input_payload::text payload, input_record_ids from ai_drafts where id = $1`, [id]))
const NEVER_SENT = ['HELEN-PRIVATE', 'Metformin', 'Maria', 'Nina', 'Helen missed check-in', 'diabetes', 'Penicillin', 'Drink water', 'Brooks']

describe('AI Care Briefing — input read under the caller\'s RLS', () => {
  let db, maria, nina
  before(async () => {
    db = await setup()
    maria = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('normal'))
    nina = await runCareSummary(P.helen, storeFor(db, U.nurse), careStubLlm('normal'))
  })

  test('the stub briefing passes the source check and the screen', async () => {
    assert.equal(maria.status, 'pending_review')
    const d = await one(db, `select purpose, checks, prompt_version, recipient_id, published_at from ai_drafts where id = $1`, [maria.draft_id])
    assert.equal(d.purpose, 'care_summary')
    assert.equal(d.checks.source_ok, true)
    assert.equal(d.checks.held_back, 0)
    assert.equal(d.prompt_version, 'care-briefing-v2')
    assert.equal(d.recipient_id, null)
    assert.equal(d.published_at, null)
  })

  test('caretaker: everything she may see from the last 7 days, except private notes', async () => {
    const d = await payloadOf(db, maria.draft_id)
    for (const secret of NEVER_SENT) assert.ok(!d.payload.includes(secret), secret)
    // Staff-only, resident-visible and family-visible notes are hers to see; her own private note is not sent.
    for (const note of ['HELEN-STAFF', 'HELEN-PATIENT', 'HELEN-FAMILY']) assert.ok(d.payload.includes(note), note)
    const types = new Set(d.input_payload.records.map(r => r.type))
    for (const t of ['check_in', 'medication', 'alert', 'appointment', 'note']) assert.ok(types.has(t), t)
    assert.ok(d.input_payload.records.some(r => r.type === 'alert' && r.kind === 'missed_check_in'))
  })

  test('nurse: only what a nurse may see (no notes, no appointments, medicine and help alerts only)', async () => {
    assert.equal(nina.status, 'pending_review')
    const d = await payloadOf(db, nina.draft_id)
    for (const secret of [...NEVER_SENT, 'HELEN-STAFF', 'HELEN-PATIENT', 'HELEN-FAMILY', 'eye exam']) assert.ok(!d.payload.includes(secret), secret)
    const types = new Set(d.input_payload.records.map(r => r.type))
    for (const t of types) assert.ok(['check_in', 'meal', 'medication', 'location', 'alert'].includes(t), t)
    for (const r of d.input_payload.records.filter(r => r.type === 'alert')) assert.ok(['help', 'medication'].includes(r.kind), r.kind)
  })

  test('the model is given the flags, each with sources that were sent', async () => {
    const d = await payloadOf(db, maria.draft_id)
    assert.deepEqual(codes(d.input_payload.flags), ['medication_not_taken', 'missed_check_ins'])
    for (const f of d.input_payload.flags) for (const id of f.source_ids) assert.ok(d.input_record_ids.includes(id))
  })

  test('a briefing is visible only to the person who asked for it', async () => {
    const mine = await rpc(db, U.maria, 'get_care_insights', P.helen)
    const hers = await rpc(db, U.nurse, 'get_care_insights', P.helen)
    assert.equal(mine.summary.id, maria.draft_id)
    assert.equal(hers.summary.id, nina.draft_id)
    assert.equal((await rpc(db, U.admin, 'get_care_insights', P.helen)).summary, null)
    // No direct read of briefing rows at all, not even your own: held-back text stays in the database.
    for (const who of [U.admin, U.maria, U.nurse]) {
      assert.equal((await as(db, who, `select id from ai_drafts where purpose = 'care_summary'`)).length, 0, who)
    }
    const ids = new Set(mine.summary.records.map(x => x.id))
    for (const s of mine.summary.statements) for (const id of s.source_ids) assert.ok(ids.has(id))
  })

  test('the plain records of the last 7 days are always returned, per caller', async () => {
    const mine = await rpc(db, U.maria, 'get_care_insights', P.helen)
    const hers = await rpc(db, U.nurse, 'get_care_insights', P.helen)
    assert.ok(mine.records.some(r => r.type === 'note'))
    assert.ok(!hers.records.some(r => r.type === 'note' || r.type === 'appointment'))
    assert.ok(!JSON.stringify(mine.records).includes('HELEN-PRIVATE'))
  })

  test('the input can be read only by the person who started the draft, and only once', async () => {
    const { draft_id } = await rpc(db, U.maria, 'start_care_summary', P.robert)
    assert.deepEqual(await rpc(db, U.admin, 'ai_draft_input', draft_id), { error: 'INVALID_STATE' })
    assert.deepEqual(await rpc(db, U.dan, 'ai_draft_input', draft_id), { error: 'INVALID_STATE' })
    assert.ok((await rpc(db, U.maria, 'ai_draft_input', draft_id)).records)
    assert.deepEqual(await rpc(db, U.maria, 'ai_draft_input', maria.draft_id), { error: 'INVALID_STATE' })
  })

  test('a second request by the same person is refused; a stuck one is closed after 3 minutes', async () => {
    const first = await rpc(db, U.maria, 'start_care_summary', P.frank)
    assert.ok(first.draft_id)
    assert.deepEqual(await rpc(db, U.maria, 'start_care_summary', P.frank), { error: 'DRAFT_IN_PROGRESS' })
    assert.ok((await rpc(db, U.admin, 'start_care_summary', P.frank)).draft_id, 'another person may ask')
    // stamp_record keeps created_at fixed, so backdate with user triggers off (test only).
    await db.exec('alter table ai_drafts disable trigger user')
    await db.query(`update ai_drafts set created_at = now() - interval '5 minutes' where id = $1`, [first.draft_id])
    await db.exec('alter table ai_drafts enable trigger user')
    assert.ok((await rpc(db, U.maria, 'start_care_summary', P.frank)).draft_id)
    assert.equal((await one(db, `select status from ai_drafts where id = $1`, [first.draft_id])).status, 'needs_manual')
  })
})

describe('AI drafts — the server checks the input before storing it', () => {
  let db
  before(async () => { db = await setup() })
  const setInput = async (id, payload) =>
    (await asService(db, `select public.set_ai_draft_input($1, $2::jsonb) r`, [id, JSON.stringify(payload)]))[0].r
  const noteId = async body => (await one(db, `select id from notes where body like $1`, [body + '%'])).id

  test('signed-in users cannot store an input, record output or fail a draft', async () => {
    const { draft_id } = await rpc(db, U.maria, 'start_care_summary', P.helen)
    assert.match(await asFails(db, U.maria, `select public.set_ai_draft_input($1, '{"records":[]}'::jsonb)`, [draft_id]), /permission denied/)
    assert.match(await asFails(db, U.maria, `select public.record_care_summary_output($1, '[]'::jsonb, 'x', 1)`, [draft_id]), /permission denied/)
    assert.match(await asFails(db, U.maria, `select public.fail_care_summary($1, 'x')`, [draft_id]), /permission denied/)
  })

  test('a private note, another resident\'s record or a made-up id is refused, and it is logged', async () => {
    const { draft_id } = await rpc(db, U.admin, 'start_care_summary', P.helen)
    const priv = await noteId('HELEN-PRIVATE')
    const robertNote = await noteId('ROBERT-STAFF')
    for (const rec of [{ id: priv, type: 'note' }, { id: robertNote, type: 'note' },
                       { id: '00000000-0000-4000-8000-000000000000', type: 'check_in' }, { id: 'x', type: 'note' }]) {
      const r = await setInput(draft_id, { records: [{ ...rec, date: '2030-01-01' }] })
      assert.equal(r.error, 'INPUT_REJECTED', JSON.stringify(rec))
    }
    assert.equal((await one(db, `select input_payload from ai_drafts where id = $1`, [draft_id])).input_payload, null)
    assert.equal((await one(db, `select count(*)::int n from audit_events where action = 'ai_draft.input_rejected'`)).n, 4)
  })

  test('a family draft refuses records outside the approved categories and non-family notes', async () => {
    await db.exec(`update family_links set categories = categories || '{ai_updates}' where family_user_id = '${U.laura}'`)
    const link = (await one(db, `select id from family_links where family_user_id = $1`, [U.laura])).id
    const { draft_id } = await rpc(db, U.maria, 'start_family_update', link, null)
    const appt = (await one(db, `select id from appointments where patient_id = $1`, [P.helen])).id   // Laura: no appointments
    for (const rec of [{ id: appt, type: 'appointment' }, { id: await noteId('HELEN-STAFF'), type: 'note' },
                       { id: await noteId('HELEN-PATIENT'), type: 'note' }]) {
      assert.equal((await setInput(draft_id, { records: [{ ...rec, date: '2030-01-01' }] })).error, 'INPUT_REJECTED', rec.type)
    }
    assert.equal((await setInput(draft_id, { records: [{ id: await noteId('HELEN-FAMILY'), type: 'note', date: '2030-01-01' }] })).result, 'stored')
  })

  test('a draft whose input fails the check becomes "write it by hand"', async () => {
    const steps = { ...storeFor(db, U.maria), setInput: async id => setInput(id, { records: [{ id: await noteId('HELEN-PRIVATE'), type: 'note' }] }) }
    const run = await runCareSummary(P.frank, steps, careStubLlm('normal'))
    assert.deepEqual([run.status, run.detail, run.attempts], ['needs_manual', 'INPUT_REJECTED', 0])
  })
})

describe('AI Care Briefing — prohibited content is held back, line by line', () => {
  test('a medicine-advice sentence shows only its label; the rest of the briefing shows', async () => {
    const db = await setup()
    const run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('bad_advice'))
    assert.deepEqual([run.status, run.attempts], ['pending_review', 1])
    const r = await rpc(db, U.maria, 'get_care_insights', P.helen)
    assert.equal(r.summary.held_back, 1)
    const held = r.summary.statements.filter(s => s.held_back)
    assert.equal(held.length, 1)
    assert.equal(held[0].text, null)
    assert.ok(held[0].categories.includes('medication_advice'))
    assert.ok(r.summary.statements.some(s => !s.held_back && s.text))
    assert.ok(!JSON.stringify(r).includes('Metformin'), 'the held-back text never leaves the database')
    assert.equal((await as(db, U.maria, `select original_text from ai_drafts where id = $1`, [run.draft_id])).length, 0, 'not even by a direct read')
    const d = await one(db, `select text, original_text from ai_drafts where id = $1`, [run.draft_id])
    assert.ok(d.original_text.includes('Metformin'), 'kept for audit')
    assert.ok(!d.text.includes('Metformin'))
    const a = await one(db, `select detail from audit_events where action = 'ai_draft.generated' and record_id = $1`, [run.draft_id])
    assert.equal(a.detail.held_back, 1)
  })

  test('the model cannot mark its own sentence as safe', async () => {
    const db = await setup()
    const llm = { name: 'forger', draft: async input => ({ model: 'forger', statements: [
      { text: 'Helen should increase her dose.', source_ids: [input.records[0].id], held_back: false, categories: [] }] }) }
    const run = await runCareSummary(P.helen, storeFor(db, U.maria), llm)
    assert.equal(run.status, 'pending_review')
    const r = await rpc(db, U.maria, 'get_care_insights', P.helen)
    assert.deepEqual(r.summary.statements.map(s => s.held_back), [true])
  })

  test('over 200 words: one regeneration, then "write it by hand"', async () => {
    const db = await setup()
    const long = input => [{ text: Array(205).fill('word').join(' '), source_ids: [input.records[0].id] }]
    let calls = 0
    const fixed = { name: 'long-once', draft: async input => (++calls === 1
      ? { model: 'x', statements: long(input) } : { model: 'x', statements: [{ text: 'Short.', source_ids: [input.records[0].id] }] }) }
    assert.deepEqual(Object.values(await runCareSummary(P.helen, storeFor(db, U.maria), fixed)).slice(1), ['pending_review', 2])
    const always = { name: 'long', draft: async input => ({ model: 'x', statements: long(input) }) }
    const run = await runCareSummary(P.robert, storeFor(db, U.maria), always)
    assert.deepEqual([run.status, run.attempts], ['needs_manual', 2])
    assert.equal((await rpc(db, U.maria, 'get_care_insights', P.robert)).summary.reason, 'Too long after regeneration')
  })

  test('unsourced statements fail the source check twice → needs_manual, plain records still shown', async () => {
    const db = await setup()
    const run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('unsourced'))
    assert.deepEqual([run.status, run.attempts], ['needs_manual', 2])
    const r = await rpc(db, U.maria, 'get_care_insights', P.helen)
    assert.equal(r.summary.reason, 'Source check failed after regeneration')
    assert.deepEqual(r.summary.statements, [])
    assert.ok(r.records.length > 0 && r.summary.records.length > 0)
  })

  test('AI down → needs_manual; patterns and plain records still shown', async () => {
    const db = await setup()
    const run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('down'))
    assert.equal(run.status, 'needs_manual')
    const r = await rpc(db, U.maria, 'get_care_insights', P.helen)
    assert.match(r.summary.reason, /AI unavailable/)
    assert.equal(r.flags.length, 2)
    assert.ok(r.records.length > 0)
  })
})

describe('AI Care Briefing — review, isolation, and turning it into a family update', () => {
  let db, run
  before(async () => {
    db = await setup()
    await db.exec(`update family_links set categories = categories || '{ai_updates}' where family_user_id = '${U.laura}'`)
    run = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('normal'))
  })

  test('only the person who asked reviews it; the pipeline and others are refused and logged', async () => {
    const r = (await asService(db, `select public.review_care_summary($1, 'confirm') r`, [run.draft_id]))[0].r
    assert.deepEqual(r, { error: 'NOT_AUTHENTICATED' })
    assert.deepEqual(await rpc(db, U.dan, 'review_care_summary', run.draft_id, 'confirm', null), { error: 'NOT_ALLOWED' })
    assert.deepEqual(await rpc(db, U.admin, 'review_care_summary', run.draft_id, 'confirm', null), { error: 'NOT_ALLOWED' })
    assert.equal((await one(db, `select count(*)::int n from audit_events where detail->>'via' = 'review_care_summary'`)).n, 2)
  })

  test('flagging needs a reason; the author confirms it', async () => {
    assert.deepEqual(await rpc(db, U.maria, 'review_care_summary', run.draft_id, 'flag', ' '), { error: 'REASON_REQUIRED' })
    assert.deepEqual(await rpc(db, U.maria, 'review_care_summary', run.draft_id, 'confirm', null), { id: run.draft_id, status: 'approved' })
    const d = await one(db, `select reviewer_id, published_at from ai_drafts where id = $1`, [run.draft_id])
    assert.deepEqual(d, { reviewer_id: U.maria, published_at: null })
  })

  test('care staff see who the resident shares written updates with; the nurse does not', async () => {
    const mine = await rpc(db, U.maria, 'get_care_insights', P.helen)
    assert.deepEqual(mine.family.map(f => f.relationship), ['daughter'])   // Eve's forged link is not listed
    assert.deepEqual((await rpc(db, U.nurse, 'get_care_insights', P.helen)).family, [])
  })

  test('a family update started from the briefing is rebuilt from Laura\'s approved records, not the briefing', async () => {
    const link = (await one(db, `select id from family_links where family_user_id = $1`, [U.laura])).id
    const store = { ...storeFor(db, U.maria),
      start: async id => rpc(db, U.maria, 'start_family_update', id, run.draft_id),
      record: async (id, st, model, attempt) => (await asService(db,
        `select public.record_family_update_output($1, $2::jsonb, $3, $4) r`, [id, JSON.stringify(st), model, attempt]))[0].r,
      fail: async (id, reason) => (await asService(db, `select public.fail_family_update($1, $2) r`, [id, reason]))[0].r }
    const fam = await runFamilyUpdate(link, store, stubLlm('normal'))
    assert.equal(fam.status, 'pending_review', JSON.stringify(fam))
    const d = await one(db, `select based_on_draft_id, input_payload::text payload, input_payload from ai_drafts where id = $1`, [fam.draft_id])
    assert.equal(d.based_on_draft_id, run.draft_id)
    const briefing = await one(db, `select original_text from ai_drafts where id = $1`, [run.draft_id])
    assert.ok(!d.payload.includes(briefing.original_text.slice(0, 30)))
    for (const secret of ['HELEN-STAFF', 'HELEN-PATIENT', 'HELEN-PRIVATE', 'eye exam']) assert.ok(!d.payload.includes(secret), secret)
    assert.ok(d.input_payload.records.every(r => ['check_in', 'meal', 'medication', 'location', 'alert', 'note'].includes(r.type)))
  })

  test('only your own briefing of the same resident can be the starting point', async () => {
    await db.query(`update ai_drafts set status = 'cancelled', reason = 'test' where purpose = 'family_update' and status <> 'approved'`)
    const link = (await one(db, `select id from family_links where family_user_id = $1`, [U.laura])).id
    const nina = await runCareSummary(P.helen, storeFor(db, U.nurse), careStubLlm('normal'))
    const robert = await runCareSummary(P.robert, storeFor(db, U.maria), careStubLlm('normal'))
    for (const other of [nina.draft_id, robert.draft_id]) {
      assert.deepEqual(await rpc(db, U.maria, 'start_family_update', link, other), { error: 'INVALID_BRIEFING' })
    }
  })

  test('a briefing can never be published or addressed to family', async () => {
    await assert.rejects(db.query(`update ai_drafts set published_at = now() where id = $1`, [run.draft_id]), /care_summary_staff_only/)
    await assert.rejects(db.query(`update ai_drafts set recipient_id = $2 where id = $1`, [run.draft_id, U.laura]), /care_summary_staff_only/)
    const run2 = await runCareSummary(P.robert, storeFor(db, U.admin), careStubLlm('normal'))
    assert.match(await asFails(db, U.admin, `select public.review_family_update($1, 'approve')`, [run2.draft_id]), /care_summary_staff_only/)
  })

  test('family never see briefings', async () => {
    const view = (await as(db, U.laura, `select public.get_family_view($1) r`, [P.helen]))[0].r
    assert.ok(!(view.ai_updates ?? []).some(u => u.id === run.draft_id))
    assert.equal((await as(db, U.laura, `select id from ai_drafts where purpose = 'care_summary'`)).length, 0)
  })

  test('flagged briefings do not pause family updates', async () => {
    await db.exec(`insert into ai_drafts (patient_id, purpose, status, reason, reviewer_id, reviewed_at)
                   select '${P.helen}', 'care_summary', 'rejected', 'wrong', '${U.maria}', now() from generate_series(1, 6)`)
    assert.equal((await one(db, `select private.apply_stop_rule('${ORG}') paused`)).paused, false)
    assert.equal((await one(db, `select drafting_enabled from rule_configs where org_id = '${ORG}'`)).drafting_enabled, true)
  })
})

describe('One 7-day window everywhere (2026-12-06)', () => {
  test('the briefing and the family draft get the same check-in days: today and the 6 days before', async () => {
    const db = await setup()
    await db.exec(`insert into public.check_ins (patient_id, check_in_date, status) values
      ('${P.helen}', private.org_today('${ORG}') - 6, 'missed'),
      ('${P.helen}', private.org_today('${ORG}') - 7, 'missed')`)        // day 8: outside the window
    await db.exec(`update family_links set categories = categories || '{ai_updates}' where family_user_id = '${U.laura}'`)
    const briefing = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('normal'))
    const link = (await one(db, `select id from family_links where family_user_id = $1`, [U.laura])).id
    const fam = await runFamilyUpdate(link, { ...storeFor(db, U.maria),
      start: async id => rpc(db, U.maria, 'start_family_update', id, null),
      record: async (id, st, model, attempt) => (await asService(db,
        `select public.record_family_update_output($1, $2::jsonb, $3, $4) r`, [id, JSON.stringify(st), model, attempt]))[0].r,
      fail: async (id, reason) => (await asService(db, `select public.fail_family_update($1, $2) r`, [id, reason]))[0].r,
    }, stubLlm('normal'))
    const days = async id => (await payloadOf(db, id)).input_payload.records.filter(r => r.type === 'check_in').map(r => r.date).sort()
    const b = await days(briefing.draft_id), f = await days(fam.draft_id)
    assert.deepEqual(f, b)
    const today = (await one(db, `select private.org_today('${ORG}')::text d`)).d
    const first = (await one(db, `select (private.org_today('${ORG}') - 6)::text d`)).d
    assert.ok(b.every(d => d >= first && d <= today), JSON.stringify(b))
    assert.ok(b.includes(first))
    const fp = (await payloadOf(db, fam.draft_id)).input_payload
    assert.equal(fp.period_from, first)
  })

  test('both drafts count check-in days out of 7, with "so far" while today is not in (owner report 2026-12-06)', async () => {
    // Owner saw "5 days out of 6" in the briefing next to "5 of 7" on the Check-Ins tab.
    const { checkInDaysSentence } = await import('../../supabase/functions/_shared/ai_draft.ts')
    const ci = (date, status) => ({ id: date, type: 'check_in', date, status })
    const six = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05'].map(d => ci(d, 'completed'))
      .concat(ci('2026-12-03', 'missed'))
    assert.equal(checkInDaysSentence('Helen', six, '2026-12-06'), 'Helen checked in on 5 of the last 7 days so far.')
    assert.equal(checkInDaysSentence('Helen', [...six, ci('2026-12-06', 'needs_help')], '2026-12-06'), 'Helen checked in on 6 of the last 7 days.')
    assert.equal(checkInDaysSentence('Helen', [...six, ci('2026-12-06', 'pending')], '2026-12-06'), 'Helen checked in on 5 of the last 7 days so far.')
    const db = await setup()
    await db.exec(`update family_links set categories = categories || '{ai_updates}' where family_user_id = '${U.laura}'`)
    const briefing = await runCareSummary(P.helen, storeFor(db, U.maria), careStubLlm('normal'))
    const text = (await one(db, `select text from ai_drafts where id = $1`, [briefing.draft_id])).text ?? ''
    assert.match(text, /of the last 7 days/, text)
    assert.doesNotMatch(text, /out of \d/, text)
  })
})
