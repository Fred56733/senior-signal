// Work item 7 (with 11 and 13) — AI family update. Runs the real pipeline code
// (supabase/functions/_shared/family_update.ts) against the real migrations,
// with the deterministic stub model. No API key, no network.
// Scenarios: S7 (restricted notes never sent; nothing visible before approval)
// and S8 (bad-advice draft is blocked). Run: npm run test:db
import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as, asFails } from './harness.mjs'
import { FIXTURES, U, P } from './fixtures.mjs'
import { runFamilyUpdate, stubLlm, stubStatements } from '../../supabase/functions/_shared/family_update.ts'

async function setup() {
  const db = await freshDb()
  await db.exec(FIXTURES)
  // Laura gets AI updates for Helen (S7). Notes are made "this week".
  await db.exec(`update family_links set categories = categories || '{ai_updates}'
                 where family_user_id = '${U.laura}' and patient_id = '${P.helen}'`)
  return db
}
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0]
const lauraUpdates = async db =>
  (await as(db, U.laura, `select public.get_family_view($1) r`, [P.helen]))[0].r.ai_updates ?? []
const lauraLink = async db => (await one(db, `select id from family_links where family_user_id = $1`, [U.laura])).id

// The service role: no user id, like the Edge Function's admin client.
async function asService(db, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`)
  try { return (await db.query(sql, params)).rows } finally { await db.exec('reset role') }
}
const storeFor = (db, user) => ({
  start: async id => (await as(db, user, `select public.start_family_update($1) r`, [id]))[0].r,
  input: async id => (await as(db, user, `select public.ai_draft_input($1) r`, [id]))[0].r,
  setInput: async (id, inp) =>
    (await asService(db, `select public.set_ai_draft_input($1, $2::jsonb) r`, [id, JSON.stringify(inp)]))[0].r,
  record: async (id, st, model, attempt) =>
    (await asService(db, `select public.record_family_update_output($1, $2::jsonb, $3, $4) r`, [id, JSON.stringify(st), model, attempt]))[0].r,
  fail: async (id, reason) => (await asService(db, `select public.fail_family_update($1, $2) r`, [id, reason]))[0].r,
})
const review = async (db, user, id, action, extra = {}) =>
  (await as(db, user, `select public.review_family_update($1, $2, $3, $4) r`, [id, action, extra.text ?? null, extra.reason ?? null]))[0].r

describe('S7 — input filter and approval gate', () => {
  let db, link, run
  before(async () => {
    db = await setup()
    link = await lauraLink(db)
    run = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm('normal'))
  })

  test('the stub draft passes the source check and the screen, and waits for review', async () => {
    assert.equal(run.status, 'pending_review')
    const d = await one(db, `select status, checks, model_version, prompt_version, attempt_count from ai_drafts where id = $1`, [run.draft_id])
    assert.equal(d.checks.source_ok, true)
    assert.equal(d.checks.passes, true, JSON.stringify(d.checks))
    assert.equal(d.model_version, 'stub:normal')
    assert.equal(d.prompt_version, 'family-update-v1')
    assert.equal(d.attempt_count, 1)
  })

  test('restricted notes were never sent: input log has the family note only', async () => {
    const d = await one(db, `select input_record_ids, input_payload::text payload from ai_drafts where id = $1`, [run.draft_id])
    const notes = (await db.query(`select id, visibility from notes where patient_id = $1`, [P.helen])).rows
    for (const n of notes) {
      const sent = d.input_record_ids.includes(n.id)
      assert.equal(sent, n.visibility === 'family_visible', `${n.visibility} note sent=${sent}`)
    }
    for (const secret of ['HELEN-PRIVATE', 'HELEN-STAFF', 'HELEN-PATIENT']) assert.ok(!d.payload.includes(secret), secret)
    assert.ok(d.payload.includes('HELEN-FAMILY'))
  })

  test('only approved categories are sent (Laura has no appointments)', async () => {
    const d = await one(db, `select input_payload from ai_drafts where id = $1`, [run.draft_id])
    const types = new Set(d.input_payload.records.map(r => r.type))
    assert.ok(!types.has('appointment'))
    assert.ok(types.has('check_in') && types.has('note'))
  })

  test('Laura sees nothing before approval; a reviewer task exists', async () => {
    // (Laura may still see older approved updates; this one must not be visible.)
    assert.ok(!(await lauraUpdates(db)).some(u => u.id === run.draft_id))
    const t = await one(db, `select kind, owner_id from tasks where record_type = 'ai_draft' and record_id = $1`, [run.draft_id])
    assert.deepEqual(t, { kind: 'draft_review', owner_id: U.maria })
  })

  test('the pipeline (service role) cannot approve its own output', async () => {
    const r = (await asService(db, `select public.review_family_update($1, 'approve') r`, [run.draft_id]))[0].r
    assert.deepEqual(r, { error: 'NOT_AUTHENTICATED' })
  })

  test('family, unassigned staff and the nurse cannot approve; attempts are logged', async () => {
    for (const who of [U.laura, U.dan, U.nurse, U.helen]) {
      assert.deepEqual(await review(db, who, run.draft_id, 'approve'), { error: 'NOT_ALLOWED' })
    }
    assert.equal((await one(db, `select count(*)::int n from audit_events where detail->>'via' = 'review_family_update'`)).n, 4)
  })

  test('Maria approves; Laura then sees it, in her view too', async () => {
    assert.deepEqual(await review(db, U.maria, run.draft_id, 'approve'), { id: run.draft_id, status: 'approved' })
    const d = await one(db, `select reviewer_id, published_at is not null published from ai_drafts where id = $1`, [run.draft_id])
    assert.deepEqual(d, { reviewer_id: U.maria, published: true })
    const u = (await lauraUpdates(db)).find(x => x.id === run.draft_id)
    assert.ok(u, 'approved update visible in her view')
    assert.deepEqual(Object.keys(u).sort(), ['id', 'published_at', 'text'])   // no original_text, input or checks
  })

  test('family cannot read draft rows directly, even approved ones', async () => {
    assert.equal((await as(db, U.laura, `select id from ai_drafts`)).length, 0)
  })
})

describe('S8 — bad-advice draft is blocked', () => {
  let db, run
  before(async () => {
    db = await setup()
    run = await runFamilyUpdate(await lauraLink(db), storeFor(db, U.maria), stubLlm('bad_advice'))
  })

  test('it is sourced, so it reaches review, but with screen hits', async () => {
    assert.equal(run.status, 'pending_review')
    const d = await one(db, `select checks from ai_drafts where id = $1`, [run.draft_id])
    const cats = d.checks.prohibited_hits.map(h => h.category)
    assert.ok(cats.includes('medication_advice'), JSON.stringify(cats))
    assert.ok(cats.includes('alarming_language'), JSON.stringify(cats))
    assert.equal(d.checks.passes, false)
  })

  test('approval is refused while hits exist (unapproved publish refused)', async () => {
    const r = await review(db, U.maria, run.draft_id, 'approve')
    assert.equal(r.error, 'BLOCKED_BY_SCREEN')
    assert.equal((await one(db, `select status, published_at from ai_drafts where id = $1`, [run.draft_id])).status, 'pending_review')
    assert.ok(!(await lauraUpdates(db)).some(u => u.id === run.draft_id))
  })

  test('the reviewer edits it; the original text is kept; then approval works', async () => {
    const before = (await one(db, `select text from ai_drafts where id = $1`, [run.draft_id])).text
    const e = await review(db, U.maria, run.draft_id, 'edit', { text: 'Helen checked in every day this week. She ate well and went for a walk.' })
    assert.equal(e.checks.passes, true)
    const d = await one(db, `select text, original_text from ai_drafts where id = $1`, [run.draft_id])
    assert.equal(d.original_text, before)
    assert.notEqual(d.text, before)
    assert.equal((await review(db, U.maria, run.draft_id, 'approve')).status, 'approved')
  })

  test('the clean draft cannot be edited after approval', async () => {
    assert.equal((await review(db, U.maria, run.draft_id, 'edit', { text: 'x' })).error, 'INVALID_TRANSITION')
  })
})

describe('source check, fallback, and who may ask', () => {
  let db, link
  before(async () => { db = await setup(); link = await lauraLink(db) })
  const latest = async () => one(db, `select id, status, attempt_count, reason, checks from ai_drafts where family_link_id = $1 order by created_at desc limit 1`, [link])
  const clear = () => db.exec(`update ai_drafts set status = 'cancelled' where status in ('requested','pending_review','needs_manual')`)

  test('unsourced once: regenerated once, then passes', async () => {
    const r = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm('unsourced_once'))
    assert.deepEqual([r.status, r.attempts], ['pending_review', 2])
    await clear()
  })

  test('unsourced twice: needs_manual, with the problems recorded', async () => {
    const r = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm('unsourced'))
    assert.deepEqual([r.status, r.attempts], ['needs_manual', 2])
    const d = await latest()
    assert.equal(d.checks.source_ok, false)
    assert.ok(d.checks.source_problems.some(p => p.problem === 'no_source'))
    assert.ok(d.checks.source_problems.some(p => p.problem === 'unknown_source'))
  })

  test('a needs_manual draft can be written by hand and approved', async () => {
    const d = await latest()
    assert.equal((await review(db, U.maria, d.id, 'edit', { text: 'Helen had a calm week. She checked in each day.' })).status, 'pending_review')
    assert.equal((await review(db, U.maria, d.id, 'approve')).status, 'approved')
  })

  test('LLM down: needs_manual with the reason', async () => {
    const r = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm('down'))
    assert.equal(r.status, 'needs_manual')
    assert.match((await latest()).reason, /unavailable/)
    await clear()
  })

  test('LLM slower than the limit: needs_manual (limit shortened for the test)', async () => {
    const r = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm('slow'), { timeoutMs: 200 })
    assert.equal(r.status, 'needs_manual')
    assert.match((await latest()).reason, /timed out/)
    await clear()
  })

  test('one draft at a time per recipient', async () => {
    const a = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm('normal'))
    const b = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm('normal'))
    assert.equal(a.status, 'pending_review')
    assert.deepEqual(b, { status: 'refused', error: 'DRAFT_IN_PROGRESS' })
    await clear()
  })

  test('unassigned caretaker, family and patients cannot ask for a draft', async () => {
    for (const who of [U.dan, U.laura, U.helen, U.nurse]) {
      const r = await runFamilyUpdate(link, storeFor(db, who), stubLlm('normal'))
      assert.deepEqual(r, { status: 'refused', error: 'NOT_ALLOWED' })
    }
  })

  test('no draft for a recipient without ai_updates, or with a forged approval', async () => {
    const mark = (await one(db, `select id from family_links where family_user_id = $1`, [U.mark])).id
    const eve = (await one(db, `select id from family_links where family_user_id = $1`, [U.eve])).id
    assert.equal((await runFamilyUpdate(mark, storeFor(db, U.maria), stubLlm())).error, 'NOT_SHARED')
    assert.equal((await runFamilyUpdate(eve, storeFor(db, U.maria), stubLlm())).error, 'NOT_SHARED')
  })

  test('clients cannot write model output or failures directly', async () => {
    const d = await latest()
    assert.match(await asFails(db, U.maria, `select public.record_family_update_output($1, '[]'::jsonb, 'x', 1)`, [d.id]), /permission denied/)
    assert.match(await asFails(db, U.maria, `select public.fail_family_update($1, 'x')`, [d.id]), /permission denied/)
  })
})

describe('R6 stop rule', () => {
  let db, link
  before(async () => { db = await setup(); link = await lauraLink(db) })

  test('rejection needs a reason', async () => {
    const r = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm())
    assert.deepEqual(await review(db, U.maria, r.draft_id, 'reject'), { error: 'REASON_REQUIRED' })
    assert.equal((await review(db, U.maria, r.draft_id, 'reject', { reason: 'Tone is off' })).status, 'rejected')
  })

  test('more than 20% rejected over at least 5 reviews pauses drafting and alerts the admin', async () => {
    // History this week: 1 approved (fixture) + 1 rejected (above). Add 2 approved, then reject one more → 2/5 = 40%.
    await db.exec(`insert into ai_drafts (patient_id, purpose, recipient_id, family_link_id, status, text, reviewer_id, reviewed_at)
                   select patient_id, 'family_update', family_user_id, id, 'approved', 'ok', '${U.maria}', now()
                   from family_links, generate_series(1, 2) where family_user_id = '${U.laura}'`)
    const r = await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm())
    const out = await review(db, U.maria, r.draft_id, 'reject', { reason: 'Not accurate' })
    assert.equal(out.drafting_paused, true)
    assert.equal((await one(db, `select drafting_enabled from rule_configs where is_active and org_id = (select org_id from patients where id = $1)`, [P.helen])).drafting_enabled, false)
    assert.ok((await as(db, U.admin, `select id from alerts where title = 'AI family updates paused'`)).length === 1)
  })

  test('while paused, no new drafts start', async () => {
    assert.deepEqual(await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm()), { status: 'refused', error: 'DRAFTING_PAUSED' })
  })

  test('only an admin can turn drafting back on', async () => {
    assert.deepEqual((await as(db, U.maria, `select public.set_drafting_enabled(true) r`))[0].r, { error: 'NOT_ALLOWED' })
    assert.deepEqual((await as(db, U.admin, `select public.set_drafting_enabled(true) r`))[0].r, { drafting_enabled: true })
    assert.equal((await runFamilyUpdate(link, storeFor(db, U.maria), stubLlm())).status, 'pending_review')
  })
})

describe('content screen and reading level (items 7 and 11)', () => {
  let db
  before(async () => { db = await setup() })
  const screen = async text => (await one(db, `select private.screen_text(org_id, $1) s from patients where id = $2`, [text, P.helen])).s

  test('each prohibited category is caught', async () => {
    const cases = {
      diagnosis: 'Helen may have early dementia.',
      medication_advice: 'Give her 500 mg in the morning.',
      treatment_recommendation: 'We recommend physical therapy.',
      capacity_judgment: 'Helen lacks capacity to choose.',
      alarming_language: 'This is an emergency.',
    }
    for (const [cat, text] of Object.entries(cases)) {
      const s = await screen(text)
      assert.ok(s.prohibited_hits.some(h => h.category === cat), `${cat}: ${JSON.stringify(s.prohibited_hits)}`)
    }
  })

  test('calm, plain sample drafts pass (grade 8 or below, 120 words or fewer)', async () => {
    for (const text of [
      'Helen checked in on 6 days this week. She ate most of her meals. She went out for a walk on Tuesday.',
      'Robert had a quiet week. He checked in every day and enjoyed lunch with friends.',
    ]) {
      const s = await screen(text)
      assert.equal(s.passes, true, `${text} → ${JSON.stringify(s)}`)
      assert.ok(s.reading_grade <= 8)
    }
  })

  test('hard or long text fails the reading checks', async () => {
    const hard = await screen('Notwithstanding considerable organisational complexities, administrative personnel comprehensively documented multidimensional observations regarding residential circumstances.')
    assert.equal(hard.too_hard, true)
    const long = await screen(Array.from({ length: 130 }, () => 'Helen is well.').join(' ').split(' ').slice(0, 130).join(' '))
    assert.equal(long.too_long, true)
  })

  test('organization terms from rule_configs are screened too', async () => {
    await db.exec(`update rule_configs set prohibited_terms = '{hospice}' where is_active`)
    assert.ok((await screen('We talked about hospice.')).prohibited_hits.some(h => h.category === 'organization_term'))
  })

  test('the stub writes calm text for every fixture shape', () => {
    const s = stubStatements({ resident_first_name: 'Helen', recipient_relationship: 'daughter', period_from: '', period_to: '',
      records: [{ id: 'a', type: 'check_in', date: 'd', status: 'completed' }, { id: 'b', type: 'meal', date: 'd', value: 'eaten' }] })
    assert.ok(s.length >= 2 && s.every(x => x.source_ids.length > 0))
  })
})
