// Claude adapter for the AI drafts (item 13): the family update and the staff briefing.
// Used only when the Edge Function secret LLM_PROVIDER is "anthropic" and
// ANTHROPIC_API_KEY is set as a Supabase secret. The key never reaches the
// browser or the repository.
import Anthropic from 'npm:@anthropic-ai/sdk'
import { buildUserPrompt, STATEMENTS_SCHEMA, SYSTEM_PROMPT, type Llm } from './family_update.ts'
import type { Statement } from './ai_draft.ts'

export const DEFAULT_MODEL = 'claude-opus-5-5'

/** One structured-output call that returns [{ text, source_ids }] statements. */
export async function draftStatements(
  client: Anthropic, model: string, system: string, userPrompt: string, signal: AbortSignal,
): Promise<{ statements: Statement[]; model: string }> {
  const response = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    // If the model declines, the API retries on a fallback model in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: STATEMENTS_SCHEMA },
    },
    system,
    messages: [{ role: 'user', content: userPrompt }],
  } as Anthropic.Beta.MessageCreateParamsNonStreaming, { signal })

  if (response.stop_reason === 'refusal') throw new Error('model declined to draft')
  if (response.stop_reason === 'max_tokens') throw new Error('model output was cut off')
  const text = response.content.find(b => b.type === 'text')
  if (!text || text.type !== 'text') throw new Error('model returned no text')
  const parsed = JSON.parse(text.text) as { statements?: Statement[] }
  if (!Array.isArray(parsed.statements)) throw new Error('model returned an unexpected shape')
  return { statements: parsed.statements, model: response.model }
}

/** The pipeline enforces the 30 s limit; no SDK retries inside that window. */
export function anthropicClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, maxRetries: 0, timeout: 30_000 })
}

export function anthropicLlm(apiKey: string, model = DEFAULT_MODEL): Llm {
  const client = anthropicClient(apiKey)
  return {
    name: model,
    draft: (input, feedback, signal) =>
      draftStatements(client, model, SYSTEM_PROMPT, buildUserPrompt(input, feedback), signal),
  }
}
