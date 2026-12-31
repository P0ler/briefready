import { z } from 'zod';
import { ExtractionDraft, ReplyDraft } from '@/lib/contracts';
import { AiError, type AiAdapter, type AiErrorCode } from './adapter';
import { analysePrompt, replyPrompt, type Prompt } from './prompts';

export const DEFAULT_MODEL = 'openai/gpt-oss-120b';
export const TIMEOUT_MS = 25_000;
const URL = 'https://api.groq.com/openai/v1/chat/completions';

/** Strict mode wants every property required and nothing extra; the Zod contracts already say that. */
function jsonSchema(shape: z.ZodType) {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (!node || typeof node !== 'object') return node;
    // Length limits are checked by Zod after the reply; the provider only needs the shape.
    return Object.fromEntries(Object.entries(node).filter(([k]) => !['$schema', 'maxLength', 'maxItems'].includes(k)).map(([k, v]) => [k, strip(v)]));
  };
  return strip(z.toJSONSchema(shape));
}

const Completion = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })) });

async function call(key: string, model: string, prompt: Prompt, name: string, schema: unknown): Promise<string> {
  const response = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
      ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
    }),
  });
  // A 400 is what Groq sends when the output did not fit the schema: worth one more try.
  if (response.status === 400) return '';
  if (!response.ok) {
    // 401 and 403 mean the key is wrong; 413 means the prompt is over the model's token limit.
    const codes: Record<number, AiErrorCode> = { 401: 'no-key', 403: 'no-key', 413: 'too-large', 429: 'rate-limited' };
    throw new AiError(codes[response.status] ?? 'failed');
  }
  return Completion.safeParse(await response.json()).data?.choices[0]?.message.content ?? '';
}

/** One retry, only when the answer is not valid JSON or fails Zod. */
async function structured<T>(prompt: Prompt, name: string, shape: z.ZodType<T>): Promise<T> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new AiError('no-key');
  const model = process.env.GROQ_MODEL?.trim() || DEFAULT_MODEL;

  for (let attempt = 0; attempt < 2; attempt++) {
    let text: string;
    try {
      text = await call(key, model, prompt, name, jsonSchema(shape));
    } catch (error) {
      // Network errors can carry request details, so they are replaced.
      if (error instanceof AiError) throw error;
      throw new AiError(error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'failed');
    }
    try {
      const parsed = shape.safeParse(JSON.parse(text));
      if (parsed.success) return parsed.data;
    } catch {
      // Not JSON: try again.
    }
  }
  throw new AiError('bad-output');
}

export const groq: AiAdapter = {
  analyse: ({ text }) => structured(analysePrompt(text), 'extraction', ExtractionDraft),
  reply: ({ project, reply }) => structured(replyPrompt(project, reply), 'reply_changes', ReplyDraft),
};
