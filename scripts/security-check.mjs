// Item 12 — security properties, checked against the real build and the hosted
// project. Prints PASS/FAIL per property; exits 1 if any fail.
//   npm run check:security        (builds first, then runs this)
// Needs only the public values in .env.local (URL and anon key). Never reads or
// prints the service-role key. Role-based access is checked by `npm run smoke:remote`.
import tls from 'node:tls'
import { execSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const anonKey = process.env.VITE_SUPABASE_ANON_KEY
if (!url || !anonKey) { console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (.env.local)'); process.exit(2) }
const host = new URL(url).host

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const section = t => console.log(`\n── ${t}`)

// ─── Transport ───────────────────────────────────────────────────────────────
section('Transport (NFR-02: TLS 1.2+ in transit)')
const handshake = opts => new Promise(res => {
  const s = tls.connect({ host, port: 443, servername: host, ...opts }, () => { res({ ok: true, proto: s.getProtocol() }); s.end() })
  s.on('error', e => res({ ok: false, code: e.code }))
})
check('API address uses https', new URL(url).protocol === 'https:')
const def = await handshake({})
check('default connection negotiates TLS 1.2 or newer', def.ok && ['TLSv1.2', 'TLSv1.3'].includes(def.proto), def.proto)
const t12 = await handshake({ minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2' })
check('TLS 1.2 is accepted', t12.ok, t12.proto ?? t12.code)
// Lower the client's own floor so that a refusal comes from the server, not from Node.
const t11 = await handshake({ minVersion: 'TLSv1', maxVersion: 'TLSv1.1', ciphers: 'DEFAULT:@SECLEVEL=0' })
check('TLS 1.1 is refused by the server', !t11.ok && /ALERT|PROTOCOL_VERSION|NO_PROTOCOLS/.test(t11.code ?? ''), t11.code ?? t11.proto)
const plain = await fetch(`http://${host}/rest/v1/`, { redirect: 'manual' }).catch(() => null)
check('plain http is redirected to https, never served',
  !plain || (plain.status >= 300 && plain.status < 400 && (plain.headers.get('location') ?? '').startsWith('https://')),
  plain ? `${plain.status}` : 'connection refused')

// ─── Keys ────────────────────────────────────────────────────────────────────
section('Keys (brief: only the public anon key ships; service-role and LLM keys stay server-side)')
const files = dir => readdirSync(dir).flatMap(f => {
  const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]
})
const jwtRoles = text => [...text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)].map(m => {
  try { return JSON.parse(Buffer.from(m[1], 'base64url').toString()).role ?? 'none' } catch { return 'unreadable' }
})
const bundle = files('dist').filter(f => /\.(js|html|css|map)$/.test(f)).map(f => readFileSync(f, 'utf8')).join('\n')
const bundleRoles = jwtRoles(bundle)
check('built app contains the anon key', bundleRoles.includes('anon'))
check('built app contains no other key (no service_role JWT)', bundleRoles.every(r => r === 'anon'), bundleRoles.join(',') || 'none')
check('built app contains no LLM key', !/sk-ant-[A-Za-z0-9]/.test(bundle) && !/ANTHROPIC_API_KEY\s*[:=]\s*["'][^"']+/.test(bundle))
check('built app does not reference the service-role variable', !/SERVICE_ROLE/.test(bundle))

const tracked = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(Boolean)
check('no .env file with real values is committed', !tracked.some(f => /(^|\/)\.env(\.|$)/.test(f) && !/example/.test(f)),
  tracked.filter(f => /(^|\/)\.env/.test(f)).join(', ') || 'none tracked')
const repoText = tracked.filter(f => !/\.(png|jpg|pdf|ico|woff2?)$/.test(f)).map(f => { try { return readFileSync(f, 'utf8') } catch { return '' } }).join('\n')
check('no service_role JWT anywhere in the repository', !jwtRoles(repoText).includes('service_role'))
check('no LLM key anywhere in the repository', !/sk-ant-[A-Za-z0-9]{8,}/.test(repoText))

// ─── URLs ────────────────────────────────────────────────────────────────────
section('URLs (NFR-02: no patient identifiers or health data in URLs)')
const src = files('src').filter(f => /\.(tsx?|jsx?)$/.test(f)).map(f => [f, readFileSync(f, 'utf8')])
const routeParams = [...readFileSync('src/App.tsx', 'utf8').matchAll(/path="[^"]*:(\w+)/g)].map(m => m[1])
check('route parameters are opaque record ids only', routeParams.every(p => ['id', 'token'].includes(p)), routeParams.join(', '))
// Every interpolation inside a navigate()/Link target must be an id.
const bad = []
for (const [f, text] of src) {
  for (const m of text.matchAll(/(?:navigate\(|to=\{)\s*`([^`]*)`/g)) {
    for (const v of m[1].matchAll(/\$\{([^}]+)\}/g)) if (!/(^|\.)id$|Id$/.test(v[1].trim())) bad.push(`${f}: ${v[1]}`)
  }
}
check('links and navigation put only ids in paths', bad.length === 0, bad.slice(0, 3).join('; '))
const queryPii = src.filter(([, t]) => /[?&](name|email|dob|date_of_birth|phone|address|diagnos|condition|medication)=/i.test(t)).map(([f]) => f)
check('no query strings carry names, contact details or health data', queryPii.length === 0, queryPii.join(', '))

// ─── Server-side controls reachable with only the public key ─────────────────
section('Server (what the public anon key can and cannot do)')
const anon = createClient(url, anonKey, { auth: { persistSession: false } })
for (const t of ['patients', 'notes', 'care_info', 'profiles', 'audit_events', 'ai_drafts']) {
  const { data, error } = await anon.from(t).select('*').limit(1)
  check(`not signed in: no rows from ${t}`, (data ?? []).length === 0, error?.code ?? '0 rows')
}
const rec = await anon.rpc('get_patient_record', { p_patient_id: '5e000000-0000-4000-8000-0000000000a2' })
check('not signed in: patient record refused', !!rec.error || !!rec.data?.error, rec.error?.code ?? rec.data?.error)
const del = await anon.from('audit_events').delete().gt('id', 0)
check('not signed in: deleting audit entries is refused', !!del.error, del.error?.code)
const su = await anon.auth.signUp({ email: `probe-${Date.now()}@example.invalid`, password: 'Probe-password-123456' })
check('public sign-up is turned off (accounts are created by admins)', !!su.error && !su.data?.user, su.error?.code ?? su.error?.message)

// ─── Sessions ────────────────────────────────────────────────────────────────
section('Sessions (NFR-02)')
const auth = readFileSync('src/context/AuthContext.tsx', 'utf8')
check('staff sessions end after 30 minutes idle', /STAFF_IDLE_LIMIT_MS\s*=\s*30\s*\*\s*60\s*\*\s*1000/.test(auth))
console.log('INFO  Admin MFA is NOT implemented in this prototype (shown as such in Settings; see docs/SECURITY.md).')

console.log(`\n${failed === 0 ? 'All security checks passed.' : `${failed} security check(s) FAILED.`}`)
process.exit(failed === 0 ? 0 : 1)
