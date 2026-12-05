// Work item 6 — family sharing (FR-06, FR-07, R1): invite, approve/decline,
// categories, revoke (cancels drafts), independence mode, at database level.
// Design scenarios S5 and S6 run end to end in tests/scenarios/acceptance.test.mjs.
// Run: npm run test:db
import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as, asFails } from './harness.mjs'
import { FIXTURES, U, P } from './fixtures.mjs'

async function setup() {
  const db = await freshDb()
  await db.exec(FIXTURES)
  return db
}
const rpcOn = db => async (user, fn, args = {}) => {
  const keys = Object.keys(args)
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`
  return (await as(db, user, sql, Object.values(args)))[0].r
}
const oneOn = db => async (sql, params = []) => (await db.query(sql, params)).rows[0]
const markLinkId = async db =>
  (await db.query(`select id from family_links where family_user_id = $1 and patient_id = $2`, [U.mark, P.helen])).rows[0].id

describe('Sharing (S5): Helen\'s son sees nothing before approval, only check-in after', () => {
  let db, rpc, one, link
  before(async () => { db = await setup(); rpc = rpcOn(db); one = oneOn(db); link = await markLinkId(db) })

  test('before approval Mark sees no link, no patient and no view', async () => {
    assert.equal((await as(db, U.mark, `select id from family_links`)).length, 0)
    assert.equal((await as(db, U.mark, `select * from public.my_family_patients()`)).length, 0)
    const v = await rpc(U.mark, 'get_family_view', { p_patient_id: P.helen })
    assert.equal(v.error, 'NOT_LINKED')
  })

  test('only Helen can decide: caretaker, admin, other family and other patients are refused and logged', async () => {
    for (const who of [U.maria, U.admin, U.laura, U.robert, U.mark, U.gina]) {
      assert.deepEqual(await rpc(who, 'decide_family_link', { p_link_id: link, p_decision: 'approve' }), { error: 'NOT_ALLOWED' })
    }
    const n = (await one(`select count(*)::int n from audit_events where outcome = 'denied' and detail->>'via' = 'decide_family_link'`)).n
    assert.equal(n, 6)
  })

  test('Helen approves with check-in only; her task is closed; decision is audited', async () => {
    const r = await rpc(U.helen, 'decide_family_link', { p_link_id: link, p_decision: 'approve', p_categories: '{check_in}' })
    assert.deepEqual(r, { id: link, status: 'approved' })
    const row = await one(`select status, categories, approved_by, basis from family_links where id = $1`, [link])
    assert.deepEqual(row, { status: 'approved', categories: '{check_in}', approved_by: U.helen, basis: 'patient' })
    const a = await one(`select prior_value, new_value from audit_events where action = 'family_link.approved' and record_id = $1`, [link])
    assert.equal(a.prior_value.status, 'invited')
    assert.deepEqual(a.new_value.categories, ['check_in'])
  })

  test('after approval Mark gets only the check-in key, nothing else', async () => {
    const v = await rpc(U.mark, 'get_family_view', { p_patient_id: P.helen })
    assert.ok('check_ins' in v)
    assert.deepEqual(v.categories, ['check_in'])
    for (const k of ['care_status', 'alerts', 'notes', 'appointments', 'ai_updates']) assert.ok(!(k in v), k)
    assert.equal((await as(db, U.mark, `select id from notes where patient_id = $1`, [P.helen])).length, 0)
    assert.equal((await as(db, U.mark, `select id from alerts where patient_id = $1`, [P.helen])).length, 0)
  })

  test('a decided link cannot be decided again', async () => {
    const r = await rpc(U.helen, 'decide_family_link', { p_link_id: link, p_decision: 'decline' })
    assert.equal(r.error, 'INVALID_TRANSITION')
  })

  test('family cannot write links directly', async () => {
    // No update policy exists for family_links, so the statement matches no row.
    const rows = await as(db, U.mark, `update family_links set categories = '{check_in,notes}' where id = $1 returning id`, [link])
    assert.equal(rows.length, 0)
    assert.equal((await one(`select categories from family_links where id = $1`, [link])).categories, '{check_in}')
  })
})

describe('Sharing: invite, decline, representative, revoke', () => {
  let db, rpc, one
  before(async () => { db = await setup(); rpc = rpcOn(db); one = oneOn(db) })

  test('an unassigned caretaker cannot invite; the attempt is logged', async () => {
    const r = await rpc(U.dan, 'invite_family', { p_patient_id: P.helen, p_email: 'newcousin@ss.test' })
    assert.deepEqual(r, { error: 'NOT_ALLOWED' })
    assert.equal((await one(`select count(*)::int n from audit_events where detail->>'via' = 'invite_family'`)).n, 1)
  })

  test('family and patients cannot invite', async () => {
    assert.deepEqual(await rpc(U.laura, 'invite_family', { p_patient_id: P.helen, p_email: 'x@ss.test' }), { error: 'NOT_ALLOWED' })
    assert.deepEqual(await rpc(U.helen, 'invite_family', { p_patient_id: P.helen, p_email: 'x@ss.test' }), { error: 'NOT_ALLOWED' })
  })

  test('caretaker invite creates a pending link and a task for the patient', async () => {
    const r = await rpc(U.maria, 'invite_family', {
      p_patient_id: P.helen, p_email: '  NewCousin@SS.test ', p_relationship: 'cousin', p_categories: '{check_in,alerts}' })
    assert.equal(r.status, 'invited')
    assert.equal(r.has_account, false)
    const link = await one(`select status, invited_email, family_user_id, categories from family_links where id = $1`, [r.id])
    assert.deepEqual(link, { status: 'invited', invited_email: 'newcousin@ss.test', family_user_id: null, categories: '{check_in,alerts}' })
    const task = await one(`select kind, owner_id, status from tasks where record_type = 'family_link' and record_id = $1`, [r.id])
    assert.deepEqual(task, { kind: 'link_request', owner_id: U.helen, status: 'open' })
  })

  test('duplicate invites, bad emails and staff accounts are refused', async () => {
    assert.deepEqual(await rpc(U.maria, 'invite_family', { p_patient_id: P.helen, p_email: 'newcousin@ss.test' }), { error: 'ALREADY_LINKED' })
    assert.deepEqual(await rpc(U.maria, 'invite_family', { p_patient_id: P.helen, p_email: 'mark@ss.test' }), { error: 'ALREADY_LINKED' })
    assert.deepEqual(await rpc(U.maria, 'invite_family', { p_patient_id: P.helen, p_email: 'not-an-email' }), { error: 'INVALID_EMAIL' })
    assert.deepEqual(await rpc(U.maria, 'invite_family', { p_patient_id: P.helen, p_email: 'dan@ss.test' }), { error: 'INVALID_RECIPIENT' })
  })

  test('an invite without an account cannot be approved until the account exists', async () => {
    const id = (await one(`select id from family_links where invited_email = 'newcousin@ss.test'`)).id
    assert.deepEqual(await rpc(U.helen, 'decide_family_link', { p_link_id: id, p_decision: 'approve' }), { error: 'NO_ACCOUNT' })
  })

  test('Helen declines; the link grants nothing', async () => {
    const id = (await one(`select id from family_links where invited_email = 'newcousin@ss.test'`)).id
    assert.deepEqual(await rpc(U.helen, 'decide_family_link', { p_link_id: id, p_decision: 'decline' }), { id, status: 'declined' })
    assert.equal((await one(`select status from tasks where record_type = 'family_link' and record_id = $1`, [id])).status, 'done')
  })

  test('Frank is represented: the task goes to Gina, only Gina can approve, basis cites the document', async () => {
    const r = await rpc(U.maria, 'invite_family', { p_patient_id: P.frank, p_email: 'susan@ss.test', p_relationship: 'friend' })
    assert.equal(r.has_account, true)
    assert.equal((await one(`select owner_id from tasks where record_id = $1`, [r.id])).owner_id, U.gina)
    assert.deepEqual(await rpc(U.admin, 'decide_family_link', { p_link_id: r.id, p_decision: 'approve' }), { error: 'NOT_ALLOWED' })
    assert.deepEqual(await rpc(U.gina, 'decide_family_link', { p_link_id: r.id, p_decision: 'approve' }), { id: r.id, status: 'approved' })
    assert.equal((await one(`select basis from family_links where id = $1`, [r.id])).basis, 'representative: POA-2026-014')
    const s = (await as(db, U.susan, `select private.family_can($1, 'check_in') ok`, [P.frank]))[0].ok
    assert.equal(s, true)
  })

  test('expired invites cannot be approved', async () => {
    const r = await rpc(U.maria, 'invite_family', { p_patient_id: P.robert, p_email: 'laura@ss.test' })
    await db.query(`update family_links set expires_at = now() - interval '1 minute' where id = $1`, [r.id])
    assert.deepEqual(await rpc(U.robert, 'decide_family_link', { p_link_id: r.id, p_decision: 'approve' }), { error: 'EXPIRED' })
    assert.equal((await one(`select status from family_links where id = $1`, [r.id])).status, 'expired')
  })
})

describe('categories and revocation', () => {
  let db, rpc, one, laura, susan
  before(async () => {
    db = await setup(); rpc = rpcOn(db); one = oneOn(db)
    laura = (await one(`select id from family_links where family_user_id = $1`, [U.laura])).id
    susan = (await one(`select id from family_links where family_user_id = $1`, [U.susan])).id
    // Give Laura AI updates and a draft in review, so revocation has something to cancel.
    await db.query(`update family_links set categories = categories || '{ai_updates}' where id = $1`, [laura])
    await db.query(`insert into ai_drafts (patient_id, purpose, recipient_id, family_link_id, status, text)
                    values ($1, 'family_update', $2, $3, 'pending_review', 'LAURA-PENDING')`, [P.helen, U.laura, laura])
  })

  test('only the decider can change categories', async () => {
    assert.deepEqual(await rpc(U.laura, 'set_link_categories', { p_link_id: laura, p_categories: '{check_in,notes,alerts,care_status,appointments}' }),
      { error: 'NOT_ALLOWED' })
  })

  test('removing notes takes family-visible notes away at once', async () => {
    const before = (await as(db, U.laura, `select id from notes where patient_id = $1`, [P.helen])).length
    assert.ok(before > 0)
    const r = await rpc(U.helen, 'set_link_categories', { p_link_id: laura, p_categories: '{check_in,care_status,alerts,ai_updates}' })
    assert.equal(r.drafts_cancelled, 0)
    assert.equal((await as(db, U.laura, `select id from notes where patient_id = $1`, [P.helen])).length, 0)
    const a = await one(`select prior_value, new_value from audit_events where action = 'family_link.categories_changed'`)
    assert.ok(a.prior_value.categories.includes('notes'))
    assert.ok(!a.new_value.categories.includes('notes'))
  })

  test('an empty category list is refused (that would be a revoke)', async () => {
    assert.deepEqual(await rpc(U.helen, 'set_link_categories', { p_link_id: laura, p_categories: '{}' }), { error: 'NO_CATEGORIES' })
  })

  test('revocation is immediate and cancels pending drafts for that recipient only', async () => {
    const r = await rpc(U.helen, 'revoke_family_link', { p_link_id: laura, p_reason: 'Testing revoke' })
    assert.deepEqual(r, { id: laura, status: 'revoked', drafts_cancelled: 1 })
    assert.equal((await one(`select status, reason from ai_drafts where text = 'LAURA-PENDING'`)).status, 'cancelled')
    assert.equal((await one(`select status from ai_drafts where text = 'HELEN-DRAFT approved update'`)).status, 'approved')
    assert.equal((await one(`select status from ai_drafts where text = 'ROBERT-DRAFT pending'`)).status, 'pending_review')
    const v = await rpc(U.laura, 'get_family_view', { p_patient_id: P.helen })
    assert.equal(v.error, 'NOT_LINKED')
    assert.equal((await as(db, U.laura, `select id from ai_drafts`)).length, 0)
    assert.equal((await as(db, U.laura, `select id from check_ins where patient_id = $1`, [P.helen])).length, 0)
  })

  test('a revoked link cannot be revoked or edited again', async () => {
    assert.equal((await rpc(U.helen, 'revoke_family_link', { p_link_id: laura })).error, 'INVALID_TRANSITION')
    assert.equal((await rpc(U.helen, 'set_link_categories', { p_link_id: laura, p_categories: '{check_in}' })).error, 'INVALID_TRANSITION')
  })

  test('Robert cannot revoke Helen\'s links; Helen cannot revoke Robert\'s', async () => {
    const mark = await markLinkId(db)
    assert.deepEqual(await rpc(U.robert, 'revoke_family_link', { p_link_id: mark }), { error: 'NOT_ALLOWED' })
    assert.deepEqual(await rpc(U.helen, 'revoke_family_link', { p_link_id: susan }), { error: 'NOT_ALLOWED' })
  })

  test('sharing overview shows the decider their own patients only', async () => {
    const h = await rpc(U.helen, 'get_sharing_overview')
    assert.deepEqual(h.map(p => p.patient_id), [P.helen])
    assert.equal(h[0].acting_as, 'self')
    assert.ok(h[0].links.some(l => l.name === 'Laura Brooks' && l.status === 'revoked'))
    const g = await rpc(U.gina, 'get_sharing_overview')
    assert.deepEqual(g.map(p => [p.patient_id, p.acting_as]), [[P.frank, 'representative']])
    assert.deepEqual(await rpc(U.maria, 'get_sharing_overview'), [])
    assert.deepEqual(await rpc(U.laura, 'get_sharing_overview'), [])
  })
})

describe('independence mode (FR-07)', () => {
  let db, rpc, one
  before(async () => { db = await setup(); rpc = rpcOn(db); one = oneOn(db) })
  const args = over => ({ p_patient_id: P.robert, p_mode: 'represented', p_representative_id: U.susan,
    p_document_ref: 'POA-TEST-1', p_reason: 'Court-appointed guardian', ...over })

  test('only an admin of the same organization can change it; others are logged', async () => {
    for (const who of [U.maria, U.nurse, U.robert, U.susan, U.admin2]) {
      assert.deepEqual(await rpc(who, 'set_independence_mode', args()), { error: 'NOT_ALLOWED' })
    }
    assert.equal((await one(`select count(*)::int n from audit_events where detail->>'via' = 'set_independence_mode'`)).n, 5)
  })

  test('the patients table cannot be updated directly to change it', async () => {
    await asFails(db, U.admin, `update patients set independence_mode = 'represented' where id = $1`, [P.robert])
  })

  test('reason, document and a valid representative are required', async () => {
    assert.deepEqual(await rpc(U.admin, 'set_independence_mode', args({ p_reason: ' ' })), { error: 'REASON_REQUIRED' })
    assert.deepEqual(await rpc(U.admin, 'set_independence_mode', args({ p_document_ref: '' })), { error: 'DOCUMENT_REQUIRED' })
    assert.deepEqual(await rpc(U.admin, 'set_independence_mode', args({ p_representative_id: U.maria })), { error: 'INVALID_REPRESENTATIVE' })
    assert.deepEqual(await rpc(U.admin, 'set_independence_mode', args({ p_representative_id: U.robert })), { error: 'INVALID_REPRESENTATIVE' })
  })

  test('admin switches Robert to represented; earlier approvals must be confirmed by the new decider', async () => {
    const susanLink = (await one(`select id from family_links where family_user_id = $1`, [U.susan])).id
    const r = await rpc(U.admin, 'set_independence_mode', args())
    assert.deepEqual(r, { id: P.robert, mode: 'represented', links_to_reconfirm: 1 })
    const p = await one(`select independence_mode, representative_user_id, rep_document_ref from patients where id = $1`, [P.robert])
    assert.deepEqual(p, { independence_mode: 'represented', representative_user_id: U.susan, rep_document_ref: 'POA-TEST-1' })
    assert.equal((await one(`select status from family_links where id = $1`, [susanLink])).status, 'invited')
    // Robert's pending AI draft for Susan was cancelled with the old approval.
    assert.equal((await one(`select status from ai_drafts where text = 'ROBERT-DRAFT pending'`)).status, 'cancelled')
    assert.equal((await one(`select owner_id from tasks where record_id = $1 and status = 'open'`, [susanLink])).owner_id, U.susan)
    const a = await one(`select prior_value, new_value, detail from audit_events where action = 'patient.independence_mode_changed'`)
    assert.equal(a.prior_value.mode, 'independent')
    assert.equal(a.new_value.mode, 'represented')
    assert.equal(a.detail.reason, 'Court-appointed guardian')
  })

  test('Robert no longer decides; Susan (representative) does', async () => {
    const susanLink = (await one(`select id from family_links where family_user_id = $1`, [U.susan])).id
    assert.deepEqual(await rpc(U.robert, 'decide_family_link', { p_link_id: susanLink, p_decision: 'approve' }), { error: 'NOT_ALLOWED' })
    assert.deepEqual(await rpc(U.susan, 'decide_family_link', { p_link_id: susanLink, p_decision: 'approve' }), { id: susanLink, status: 'approved' })
  })

  test('a patient without an account cannot be made independent', async () => {
    const r = await rpc(U.admin, 'set_independence_mode', {
      p_patient_id: P.frank, p_mode: 'independent', p_representative_id: null, p_document_ref: 'REVOKED-POA', p_reason: 'POA ended' })
    assert.deepEqual(r, { error: 'PATIENT_HAS_NO_ACCOUNT' })
  })
})
