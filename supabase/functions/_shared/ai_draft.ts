// One pipeline for every AI draft (owner's spec "7. AI Care Briefing", 2026-12-06):
// the staff briefing (care_summary) and the family update (family_update).
// Plain TypeScript with no runtime dependencies, so the Edge Function (Deno) and
// the Node test suite run exactly the same code.
//
// The pipeline decides nothing itself. The database decides who may ask (start),
// reads the input under the caller's own RLS (input), checks and stores the input
// (setInput, service role), runs the source check and content screen (record,
// service role), and turns failures into "write it by hand" (fail, service role).

export interface InputRecord { id: string; type: string; date: string; [key: string]: unknown }
export interface Statement { text: string; source_ids: string[] }
export interface DraftInput { records: InputRecord[] }

export interface DraftLlm<I extends DraftInput> {
  /** Model identifier written to the draft (model_version). */
  name: string
  draft(input: I, feedback: string | null, signal: AbortSignal): Promise<{ statements: Statement[]; model: string }>
}

type Err = { error: string; problems?: unknown[] }
export type StartResult = { draft_id: string; prompt_version?: string } | Err
export type RecordResult =
  | { result: 'pending_review' | 'needs_manual' | 'regenerate'; problems?: unknown[]; checks?: unknown }
  | Err

export interface DraftSteps<I extends DraftInput> {
  /** As the caller: the last 7 days of records the caller may see (SECURITY INVOKER). */
  input(draftId: string): Promise<I | Err>
  /** As the service role: check every record id, then store the exact input. */
  setInput(draftId: string, input: I): Promise<{ result: string } | Err>
  record(draftId: string, statements: Statement[], modelVersion: string, attempt: number): Promise<RecordResult>
  fail(draftId: string, reason: string): Promise<unknown>
}

/**
 * The one way drafts state check-ins: days out of the 7-day window, never out of
 * the number of records, and "so far" while today's check-in is not in. The same
 * wording as the Check-Ins tab ("5 of 7") and the family tile ("5/7").
 */
export function checkInDaysSentence(name: string, checkIns: InputRecord[], today: string): string {
  const done = (c: InputRecord) => c.status === 'completed' || c.status === 'needs_help'
  const days = new Set(checkIns.filter(done).map(c => c.date)).size
  const soFar = checkIns.some(c => c.date === today && done(c)) ? '' : ' so far'
  return `${name} checked in on ${days} of the last 7 days${soFar}.`
}

export const CHECK_IN_COUNT_RULE = `If you mention check-ins, count days out of the 7 days in the period, never out of the number of records.
If there is no completed check-in on the last day of the period (today), add "so far".
For example: "Helen checked in on 5 of the last 7 days so far."`

export interface RunResult { draft_id?: string; status: string; error?: string; detail?: string; attempts?: number }

export function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ctl.abort(); reject(new Error(`LLM timed out after ${ms / 1000} s`)) }, ms)
  })
  return Promise.race([run(ctl.signal), timeout]).finally(() => clearTimeout(timer))
}

const isErr = (x: unknown): x is Err => typeof x === 'object' && x !== null && 'error' in x

export async function runDraft<I extends DraftInput>(
  start: () => Promise<StartResult>,
  steps: DraftSteps<I>,
  llm: DraftLlm<I>,
  opts: { timeoutMs?: number; emptyReason: string },
): Promise<RunResult> {
  const timeoutMs = opts.timeoutMs ?? 30_000
  const started = await start()
  if (isErr(started)) return { status: 'refused', error: started.error }
  const draftId = started.draft_id

  // Read as the caller, then check and store as the service role. If either
  // step fails, nothing reaches the model and a human writes it.
  const input = await steps.input(draftId)
  if (isErr(input)) {
    await steps.fail(draftId, 'Could not read the records')
    return { draft_id: draftId, status: 'needs_manual', detail: input.error, attempts: 0 }
  }
  const stored = await steps.setInput(draftId, input)
  if (isErr(stored)) {
    await steps.fail(draftId, 'The records failed the server check')
    return { draft_id: draftId, status: 'needs_manual', detail: stored.error, attempts: 0 }
  }
  if (input.records.length === 0) {
    await steps.fail(draftId, opts.emptyReason)
    return { draft_id: draftId, status: 'needs_manual', attempts: 0 }
  }

  let feedback: string | null = null
  for (let attempt = 1; attempt <= 2; attempt++) {
    let out: { statements: Statement[]; model: string }
    try {
      out = await withTimeout(timeoutMs, signal => llm.draft(input, feedback, signal))
    } catch (e) {
      // LLM down, refused, malformed, or slower than the limit: a human writes it.
      await steps.fail(draftId, `AI unavailable: ${e instanceof Error ? e.message : String(e)}`)
      return { draft_id: draftId, status: 'needs_manual', attempts: attempt }
    }
    const r = await steps.record(draftId, out.statements, out.model, attempt)
    if (isErr(r)) return { draft_id: draftId, status: 'error', error: r.error, attempts: attempt }
    if (r.result !== 'regenerate') return { draft_id: draftId, status: r.result, attempts: attempt }
    feedback = JSON.stringify(r.problems ?? [])
  }
  // record() turns a second failure into needs_manual; this is unreachable.
  return { draft_id: draftId, status: 'needs_manual', attempts: 2 }
}
