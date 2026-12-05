// Item 3 — server-side deactivation. Run: npm run test:db
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, as } from './harness.mjs'
import { FIXTURES, U } from './fixtures.mjs'

let db
before(async () => { db = await freshDb(); await db.exec(FIXTURES) })
const rpc = async (user, id, active) =>
  (await as(db, user, `select public.set_user_active($1, $2) as r`, [id, active]))[0].r

test('only an admin of the same org can deactivate; deactivation cuts access and is audited', async () => {
  assert.deepEqual(await rpc(U.maria, U.dan, false), { error: 'NOT_ALLOWED' })
  assert.deepEqual(await rpc(U.admin2, U.dan, false), { error: 'NOT_ALLOWED' })
  assert.deepEqual(await rpc(U.admin, U.admin, false), { error: 'CANNOT_CHANGE_SELF' })
  assert.equal((await as(db, U.dan, `select count(*)::int n from patients`))[0].n, 1)
  assert.equal((await rpc(U.admin, U.dan, false)).active, false)
  assert.equal((await as(db, U.dan, `select count(*)::int n from patients`))[0].n, 0)
  const ev = (await db.query(`select actor_id, prior_value, new_value from audit_events where action = 'user.deactivated'`)).rows
  assert.deepEqual(ev, [{ actor_id: U.admin, prior_value: { active: true }, new_value: { active: false } }])
  assert.equal((await rpc(U.admin, U.dan, true)).active, true)
  assert.equal((await as(db, U.dan, `select count(*)::int n from patients`))[0].n, 1)
})
