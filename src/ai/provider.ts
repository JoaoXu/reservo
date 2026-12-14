// The one place that talks to the model. Everything else in src/ai works
// against this small interface, so tests (and local development without a
// key) run on a fake provider and never make a network call.
//
// The real provider is the official `openai` package: Responses API,
// Structured Outputs (a strict JSON Schema), store: false, a timeout and an
// output cap. The key comes from config (server only).
import { config } from '../config.ts';

export type AiErrorCode = 'disabled' | 'refused' | 'truncated' | 'invalid' | 'timeout' | 'rate_limited' | 'unavailable' | 'cancelled';
export class AiError extends Error {
  readonly code: AiErrorCode;
  constructor(code: AiErrorCode, message: string = code) { super(message); this.code = code; }
}

export interface AiRequest {
  model: string;
  /** Our rules. Never contains anything the owner typed. */
  instructions: string;
  /** The business's data and the owner's words, marked as data. */
  input: string;
  schema: { name: string; schema: Record<string, unknown> };
  maxOutputTokens: number;
  timeoutMs: number;
  signal?: AbortSignal;
}
export interface AiResponse {
  json: unknown; inputTokens: number; outputTokens: number;
  /** False when the answer did not report its usage: the call is then counted at its bound. */
  usageKnown?: boolean;
}
export interface AiProvider { name: string; respond(req: AiRequest): Promise<AiResponse> }

let override: AiProvider | null = null;
/** Tests install a fake here; null puts the real one back. */
export function setAiProvider(p: AiProvider | null): void { override = p; }

/** Whether AI can be used right now: switched on, and with a provider to call. */
export function aiAvailable(): boolean {
  return config.ai.enabled && (override !== null || config.ai.apiKey !== '');
}

export function aiProvider(): AiProvider {
  if (!config.ai.enabled) throw new AiError('disabled');
  if (override) return override;
  if (!config.ai.apiKey) throw new AiError('disabled', 'no API key');
  return openAi();
}

let real: AiProvider | null = null;
function openAi(): AiProvider {
  real ??= {
    name: 'openai',
    async respond(req) {
      // Loaded on first use: the app starts, and every test runs, without touching the package.
      const { default: OpenAI, APIConnectionTimeoutError, APIUserAbortError, RateLimitError, APIError } = await import('openai');
      const client = new OpenAI({ apiKey: config.ai.apiKey, ...(config.ai.baseUrl ? { baseURL: config.ai.baseUrl } : {}), maxRetries: 0, timeout: req.timeoutMs });
      try {
        const r = await client.responses.create({
          model: req.model,
          instructions: req.instructions,
          input: req.input,
          store: false,
          max_output_tokens: req.maxOutputTokens,
          text: { format: { type: 'json_schema', name: req.schema.name, strict: true, schema: req.schema.schema } },
        }, { signal: req.signal });
        const usage = { inputTokens: r.usage?.input_tokens ?? 0, outputTokens: r.usage?.output_tokens ?? 0, usageKnown: !!r.usage };
        if (r.status === 'incomplete') throw new AiError('truncated', r.incomplete_details?.reason ?? 'incomplete');
        const refused = r.output.some((o) => o.type === 'message' && o.content.some((c) => c.type === 'refusal'));
        if (refused) throw new AiError('refused');
        let json: unknown;
        try { json = JSON.parse(r.output_text); } catch { throw new AiError('invalid', 'not JSON'); }
        return { json, ...usage };
      } catch (err) {
        if (err instanceof AiError) throw err;
        if (err instanceof APIUserAbortError) throw new AiError('cancelled');
        if (err instanceof APIConnectionTimeoutError) throw new AiError('timeout');
        if (err instanceof RateLimitError) throw new AiError('rate_limited');
        // Status only: the provider's message can echo parts of the request.
        if (err instanceof APIError) throw new AiError('unavailable', `HTTP ${err.status ?? '?'}`);
        throw new AiError('unavailable', 'network');
      }
    },
  };
  return real;
}

/** US dollars per million tokens (input, output), for the cost estimate and the daily budget. */
const PRICES: Record<string, [number, number]> = { 'gpt-6.3-astra': [8, 40], 'gpt-6.2-sol': [2, 10], 'gpt-6.1-terra': [1, 5] };
export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const [i, o] = PRICES[model] ?? PRICES['gpt-6.3-astra'];
  return (inputTokens * i + outputTokens * o) / 1_000_000;
}
