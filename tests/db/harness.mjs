// Test harness: a fresh in-process Postgres (PGlite) with a minimal stand-in for
// Supabase's auth schema and API roles, then every migration in order.
// No Docker, no network, no secrets. What this does NOT cover: Supabase Auth
// itself, PostgREST, Realtime, and Edge Functions. Those are covered by the
// end-to-end scenario script against the hosted project (item 10).
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const migrationsDir = join(here, '..', '..', 'supabase', 'migrations')

// Mirrors what Supabase provides before any project migration runs.
const SUPABASE_STUB = `
create schema auth;
create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`

export async function freshDb() {
  const db = new PGlite()
  // TEST_DB_TZ runs the database clock in another time zone. npm run test:tz uses
  // UTC+14 (its date differs from New York's from 5 am to midnight New York time)
  // and UTC-11 (differs from midnight to 6 am), so at any hour one of the two runs
  // fails if code or a test uses current_date instead of private.org_today().
  if (process.env.TEST_DB_TZ) await db.exec(`set timezone to '${process.env.TEST_DB_TZ.replace(/'/g, '')}'`)
  await db.exec(SUPABASE_STUB)
  for (const f of readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(migrationsDir, f), 'utf8'))
  }
  return db
}

// Run SQL as a signed-in user (role `authenticated`, auth.uid() = userId),
// or as `anon` when userId is null. Always resets to the superuser afterwards.
export async function as(db, userId, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${userId ?? ''}', false);`)
  await db.exec(userId ? 'set role authenticated' : 'set role anon')
  try {
    return (await db.query(sql, params)).rows
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
  }
}

// Same as `as`, but expects the statement to fail; returns the error message.
export async function asFails(db, userId, sql, params = []) {
  try {
    await as(db, userId, sql, params)
  } catch (e) {
    return e.message
  }
  throw new Error(`expected failure, but succeeded: ${sql}`)
}
