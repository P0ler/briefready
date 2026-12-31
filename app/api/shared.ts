import { AiError } from '@/lib/ai/adapter';
import { MAX_INPUT, type ApiError } from '@/lib/schema';

type Code = ApiError['error']['code'];

export function fail(code: Code, message: string, status: number, headers?: HeadersInit): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status, headers });
}

const WINDOW_MS = 60_000;
const LIMIT = 10;
const MAX_TRACKED = 5_000;
// In memory, so each server instance counts on its own. The API key quota is the real ceiling.
const hits = new Map<string, number[]>();

export function resetRateLimit(): void {
  hits.clear();
}

export function rateLimit(request: Request): Response | null {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= LIMIT) {
    return fail('rate-limited', 'Too many requests. Wait a minute and try again.', 429, { 'Retry-After': '60' });
  }
  if (hits.size >= MAX_TRACKED && !hits.has(ip)) hits.delete(hits.keys().next().value as string);
  hits.set(ip, [...recent, now]);
  return null;
}

/** Reads JSON while counting bytes, so a large body is dropped before it is held in memory. */
export async function readJson(request: Request, maxBytes: number): Promise<{ data: unknown } | { response: Response }> {
  const tooLarge = () => ({ response: fail('bad-input', 'This is too large to send.', 413) });
  const unreadable = () => ({ response: fail('bad-input', 'The request could not be read.', 400) });
  if (Number(request.headers.get('content-length')) > maxBytes) return tooLarge();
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

/** Returns a message when the pasted text cannot be analysed. */
export function textProblem(text: string, what: string): string | null {
  if (!text.trim()) return `Paste the client's ${what} first.`;
  if (text.length > MAX_INPUT) return `The limit is ${MAX_INPUT} characters. Yours has ${text.length}.`;
  return null;
}

/** Turns any failure into a safe answer. Nothing is logged: errors may hold client text. */
export function aiFailure(error: unknown): Response {
  const code = error instanceof AiError ? error.code : 'ai-failed';
  if (code === 'no-key') return fail(code, 'The AI is not set up on this server.', 503);
  if (code === 'rate-limited') return fail(code, 'The AI is busy. Wait a minute and try again.', 429, { 'Retry-After': '60' });
  return fail(code, "The AI didn't answer. Try again.", 502);
}
