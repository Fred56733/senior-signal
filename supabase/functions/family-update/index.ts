// Edge Function: draft an AI family update (item 7).
// POST { link_id, stub_scenario? } with the caller's Supabase session.
//
// Secrets (set with `supabase secrets set`, never in the repo or the browser):
//   LLM_PROVIDER       "stub" (default) or "anthropic"
//   ANTHROPIC_API_KEY  only when LLM_PROVIDER=anthropic
//   LLM_MODEL          optional, defaults to claude-opus-5-5
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  runFamilyUpdate, stubLlm, STUB_SCENARIOS,
  type Llm, type RecordResult, type StartResult, type StubScenario,
} from '../_shared/family_update.ts'
import { anthropicLlm } from '../_shared/anthropic_llm.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

async function rpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args)
  if (error) return { error: 'SERVER_ERROR' } as T
  return data as T
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405)

  const auth = req.headers.get('Authorization')
  if (!auth) return json({ error: 'NOT_AUTHENTICATED' }, 401)

  let body: { link_id?: string; stub_scenario?: string }
  try { body = await req.json() } catch { return json({ error: 'INVALID_BODY' }, 400) }
  if (!body.link_id) return json({ error: 'LINK_REQUIRED' }, 400)

  const url = Deno.env.get('SUPABASE_URL')!
  // As the signed-in user: start_family_update checks they are care staff for this resident.
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  })
  // As the service role: only this function may record model output.
  const asService = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const provider = Deno.env.get('LLM_PROVIDER') ?? 'stub'
  let llm: Llm
  if (provider === 'anthropic') {
    const key = Deno.env.get('ANTHROPIC_API_KEY')
    llm = key
      ? anthropicLlm(key, Deno.env.get('LLM_MODEL') ?? undefined)
      : { name: 'anthropic:missing-key', draft: () => Promise.reject(new Error('ANTHROPIC_API_KEY is not set')) }
  } else {
    // Demo scenarios are honoured only in stub mode.
    const s = (STUB_SCENARIOS as string[]).includes(body.stub_scenario ?? '') ? body.stub_scenario as StubScenario : 'normal'
    llm = stubLlm(s)
  }

  const result = await runFamilyUpdate(body.link_id, {
    start: id => rpc<StartResult>(asUser, 'start_family_update', { p_link_id: id }),
    record: (id, statements, model, attempt) => rpc<RecordResult>(asService, 'record_family_update_output', {
      p_draft_id: id, p_statements: statements, p_model_version: model, p_attempt: attempt }),
    fail: (id, reason) => rpc(asService, 'fail_family_update', { p_draft_id: id, p_reason: reason }),
  }, llm, { timeoutMs: 30_000 })

  return json({ ...result, provider })
})
