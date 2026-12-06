// Edge Function: every AI draft goes through here (owner's spec "7. AI Care Briefing").
// One function, one set of controls, two purposes:
//   POST { purpose: 'care_summary',  patient_id, stub_scenario? }            staff briefing
//   POST { purpose: 'family_update', link_id, based_on?, stub_scenario? }    family update
// Always with the caller's Supabase session.
//
// Secrets (set with `supabase secrets set`, never in the repo or the browser):
//   LLM_PROVIDER       "stub" (default) or "anthropic"
//   ANTHROPIC_API_KEY  only when LLM_PROVIDER=anthropic
//   LLM_MODEL          optional, defaults to claude-opus-5-5
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import type { DraftInput, DraftLlm, DraftSteps, RecordResult, StartResult } from '../_shared/ai_draft.ts'
import {
  runFamilyUpdate, stubLlm, STUB_SCENARIOS, buildUserPrompt, SYSTEM_PROMPT,
  type StubScenario, type UpdateInput,
} from '../_shared/family_update.ts'
import {
  runCareSummary, careStubLlm, CARE_STUB_SCENARIOS, CARE_SYSTEM_PROMPT, buildCarePrompt,
  type CareInput, type CareStubScenario,
} from '../_shared/care_summary.ts'
import { anthropicClient, draftStatements, DEFAULT_MODEL } from '../_shared/anthropic_llm.ts'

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Claude when configured; otherwise the deterministic stub (demo scenarios honoured only there). */
function chooseLlm<I extends DraftInput>(
  system: string, prompt: (input: I, feedback: string | null) => string, stub: () => DraftLlm<I>,
): { llm: DraftLlm<I>; provider: string } {
  const provider = Deno.env.get('LLM_PROVIDER') ?? 'stub'
  if (provider !== 'anthropic') return { llm: stub(), provider }
  const key = Deno.env.get('ANTHROPIC_API_KEY')
  const model = Deno.env.get('LLM_MODEL') ?? DEFAULT_MODEL
  if (!key) return { llm: { name: 'anthropic:missing-key', draft: () => Promise.reject(new Error('ANTHROPIC_API_KEY is not set')) }, provider }
  const client = anthropicClient(key)
  return { llm: { name: model, draft: (input, feedback, signal) => draftStatements(client, model, system, prompt(input, feedback), signal) }, provider }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405)

  const auth = req.headers.get('Authorization')
  if (!auth) return json({ error: 'NOT_AUTHENTICATED' }, 401)

  let body: { purpose?: string; patient_id?: string; link_id?: string; based_on?: string; stub_scenario?: string }
  try { body = await req.json() } catch { return json({ error: 'INVALID_BODY' }, 400) }

  const url = Deno.env.get('SUPABASE_URL')!
  // As the signed-in user: start_* checks who may ask; ai_draft_input reads under their RLS.
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  })
  // As the service role: only this function may store the input and record model output.
  const asService = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  function steps<I extends DraftInput>(recordFn: string, failFn: string): DraftSteps<I> {
    return {
      input: id => rpc(asUser, 'ai_draft_input', { p_draft_id: id }),
      setInput: (id, input) => rpc(asService, 'set_ai_draft_input', { p_draft_id: id, p_payload: input }),
      record: (id, statements, model, attempt) => rpc<RecordResult>(asService, recordFn, {
        p_draft_id: id, p_statements: statements, p_model_version: model, p_attempt: attempt }),
      fail: (id, reason) => rpc(asService, failFn, { p_draft_id: id, p_reason: reason }),
    }
  }

  if (body.purpose === 'care_summary') {
    if (!body.patient_id || !UUID.test(body.patient_id)) return json({ error: 'PATIENT_REQUIRED' }, 400)
    const s = (CARE_STUB_SCENARIOS as string[]).includes(body.stub_scenario ?? '') ? body.stub_scenario as CareStubScenario : 'normal'
    const { llm, provider } = chooseLlm<CareInput>(CARE_SYSTEM_PROMPT, buildCarePrompt, () => careStubLlm(s))
    const result = await runCareSummary(body.patient_id, {
      start: id => rpc<StartResult>(asUser, 'start_care_summary', { p_patient_id: id }),
      ...steps<CareInput>('record_care_summary_output', 'fail_care_summary'),
    }, llm, { timeoutMs: 30_000 })
    return json({ ...result, provider })
  }

  if (body.purpose === 'family_update') {
    if (!body.link_id || !UUID.test(body.link_id)) return json({ error: 'LINK_REQUIRED' }, 400)
    if (body.based_on && !UUID.test(body.based_on)) return json({ error: 'INVALID_BRIEFING' }, 400)
    const s = (STUB_SCENARIOS as string[]).includes(body.stub_scenario ?? '') ? body.stub_scenario as StubScenario : 'normal'
    const { llm, provider } = chooseLlm<UpdateInput>(SYSTEM_PROMPT, buildUserPrompt, () => stubLlm(s))
    const result = await runFamilyUpdate(body.link_id, {
      start: id => rpc<StartResult>(asUser, 'start_family_update', { p_link_id: id, p_based_on: body.based_on ?? null }),
      ...steps<UpdateInput>('record_family_update_output', 'fail_family_update'),
    }, llm, { timeoutMs: 30_000 })
    return json({ ...result, provider })
  }

  return json({ error: 'PURPOSE_REQUIRED' }, 400)
})
