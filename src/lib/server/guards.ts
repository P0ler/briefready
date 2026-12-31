import { AiError } from '@/lib/ai/adapter';
import type { ApiErrorCode, ApiErrorResponse } from '@/lib/contracts';
import { MAX_INPUT } from '@/lib/limits';

const STATUS: Record<ApiErrorCode, number> = {
  INVALID_INPUT: 400,
  INPUT_TOO_LONG: 413,
  NOT_PROJECT_REQUEST: 422,
  RATE_LIMITED: 429,
  PROVIDER_ERROR: 502,
  INVALID_AI_OUTPUT: 502,
  TIMEOUT: 504,
  INTERNAL_ERROR: 500,
};

export function fail(code: ApiErrorCode, message: string, retryable = false, headers?: HeadersInit): Response {
  const body: ApiErrorResponse = { success: false, error: { code, message, retryable } };
  return Response.json(body, { status: STATUS[code], headers });
}

/** For AI answers that parsed but that the engine could not use. */
export const badOutput = () => aiFailure(new AiError('bad-output'));

const WINDOW_MS = 60_000;
const LIMIT = 10;
// In memory, so each server instance counts on its own. The API key quota is the real ceiling.
const hits = new Map<string, number[]>();

export const resetRateLimit = () => hits.clear();

export function rateLimit(request: Request): Response | null {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= LIMIT) return fail('RATE_LIMITED', 'Too many requests. Wait a minute and try again.', true, { 'Retry-After': '60' });
  if (hits.size >= 5000 && !hits.has(ip)) hits.delete(hits.keys().next().value as string);
  hits.set(ip, [...recent, now]);
  return null;
}

/** Reads JSON while counting bytes, so a large body is dropped before it is held in memory. */
export async function readJson(request: Request, maxBytes: number): Promise<{ data: unknown } | { response: Response }> {
  const tooLarge = () => ({ response: fail('INPUT_TOO_LONG', 'This is too large to send.') });
  const unreadable = () => ({ response: fail('INVALID_INPUT', 'The request could not be read.') });
  if (Number(request.headers.get('content-length')) > maxBytes) return tooLarge();
  // A browser can't send this type to another site without asking first, so other sites can't spend the AI quota.
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return unreadable();
  if (!request.body) return unreadable();
  try {
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > maxBytes) return tooLarge();
      text += decoder.decode(chunk, { stream: true });
    }
    return { data: JSON.parse(text + decoder.decode()) };
  } catch {
    return unreadable();
  }
}

export function textProblem(text: string, what: string): Response | null {
  if (!text.trim()) return fail('INVALID_INPUT', `Paste the client's ${what} first.`);
  if (text.length > MAX_INPUT) return fail('INPUT_TOO_LONG', `The limit is ${MAX_INPUT} characters. Yours has ${text.length}.`);
  return null;
}

/** Turns any failure into a safe answer. Nothing is logged: errors may hold client text. */
export function aiFailure(error: unknown): Response {
  if (!(error instanceof AiError)) return fail('INTERNAL_ERROR', 'Something went wrong on the server. Try again.', true);
  if (error.code === 'no-key') return fail('PROVIDER_ERROR', 'The AI is not set up on this server.');
  if (error.code === 'too-large') return fail('INPUT_TOO_LONG', 'This is too large for the AI to read in one go.');
  if (error.code === 'rate-limited') return fail('RATE_LIMITED', 'The AI is busy. Wait a minute and try again.', true, { 'Retry-After': '60' });
  if (error.code === 'timeout') return fail('TIMEOUT', 'The AI took too long. Try again.', true);
  if (error.code === 'bad-output') return fail('INVALID_AI_OUTPUT', "The AI's answer could not be used. Try again.", true);
  return fail('PROVIDER_ERROR', "The AI didn't answer. Try again.", true);
}
