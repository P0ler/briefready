import { z } from 'zod';
import { AiChanges, AiProposal, Category, Impact } from '@/lib/schema';
import { AiError, type AiAdapter } from './adapter';
import { analysePrompt, changesPrompt, type Prompt } from './prompts';

export const DEFAULT_MODEL = 'openai/gpt-oss-120b';
export const TIMEOUT_MS = 25_000;
const URL = 'https://api.groq.com/openai/v1/chat/completions';

// Strict mode: every property is required and objects take no extras; "optional" means nullable.
const str = { type: 'string' };
const optionalStr = { type: ['string', 'null'] };
const object = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: object) => ({ type: 'array', items });
const choice = (values: readonly string[]) => ({ type: 'string', enum: values });

// JSON Schema mirrors of AiProposal and AiChanges. Zod still checks the answer.
const proposalSchema = object({
  isProjectRequest: { type: 'boolean' },
  points: list(object({ category: choice(Category.options), text: str, quote: optionalStr, decisionKey: optionalStr, answer: optionalStr })),
  extraDecisions: list(object({ key: str, question: str, options: list(str), impact: choice(Impact.options) })),
});

const changesSchema = object({
  changes: list(
    object({
      op: choice(['add', 'revise', 'remove']),
      itemId: optionalStr,
      category: { type: ['string', 'null'], enum: [...Category.options, null] },
      text: optionalStr,
      quote: str,
      decisionKey: optionalStr,
      answer: optionalStr,
    }),
  ),
});

const Reply = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })) });

async function call(key: string, model: string, prompt: Prompt, name: string, schema: object): Promise<string> {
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
  // A 400 is what Groq sends when the model's output did not fit the schema: worth one more try.
  if (response.status === 400) return '';
  if (!response.ok) throw new AiError(response.status === 429 ? 'rate-limited' : 'ai-failed');
  const body = Reply.safeParse(await response.json());
  return body.data?.choices[0]?.message.content ?? '';
}

/** One retry, only when the answer is not valid JSON or fails Zod. */
async function structured<T>(prompt: Prompt, name: string, schema: object, shape: z.ZodType<T>): Promise<T> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new AiError('no-key');
  const model = process.env.GROQ_MODEL?.trim() || DEFAULT_MODEL;

  for (let attempt = 0; attempt < 2; attempt++) {
    let text: string;
    try {
      text = await call(key, model, prompt, name, schema);
    } catch (error) {
      // Network and timeout errors can carry request details, so they are replaced.
      throw error instanceof AiError ? error : new AiError('ai-failed');
    }
    try {
      const parsed = shape.safeParse(JSON.parse(text));
      if (parsed.success) return parsed.data;
    } catch {
      // Not JSON: try again.
    }
  }
  throw new AiError('ai-failed');
}

export const groq: AiAdapter = {
  analyse: ({ text, type, checklist }) => structured(analysePrompt(text, type, checklist), 'proposal', proposalSchema, AiProposal),
  changes: ({ project, reply, checklist }) => structured(changesPrompt(project, reply, checklist), 'changes', changesSchema, AiChanges),
};
