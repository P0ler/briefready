import { z } from 'zod';
import { AiChanges, AiProposal, Category, Impact } from '@/lib/schema';
import { AiError, type AiAdapter } from './adapter';
import { analysePrompt, changesPrompt, type Prompt } from './prompts';

export const DEFAULT_MODEL = 'gemini-3.8-flash';
export const TIMEOUT_MS = 25_000;
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const str = { type: 'string' };
const optionalStr = { type: ['string', 'null'] };
const object = (properties: Record<string, object>, required: string[]) => ({ type: 'object', properties, required });
const list = (items: object, maxItems: number) => ({ type: 'array', items, maxItems });

// JSON Schema mirrors of AiProposal and AiChanges. Zod still checks the answer.
const proposalSchema = object(
  {
    isProjectRequest: { type: 'boolean' },
    points: list(object({ category: { type: 'string', enum: Category.options }, text: str, quote: optionalStr, decisionKey: optionalStr }, ['category', 'text']), 60),
    extraDecisions: list(object({ key: str, question: str, options: list(str, 5), impact: { type: 'string', enum: Impact.options } }, ['key', 'question', 'options', 'impact']), 8),
  },
  ['isProjectRequest', 'points', 'extraDecisions'],
);

const changesSchema = object(
  {
    changes: list(
      object(
        {
          op: { type: 'string', enum: ['add', 'revise', 'remove'] },
          itemId: optionalStr,
          category: { type: ['string', 'null'], enum: [...Category.options, null] },
          text: optionalStr,
          quote: str,
          decisionKey: optionalStr,
          answer: optionalStr,
        },
        ['op', 'quote'],
      ),
      30,
    ),
  },
  ['changes'],
);

const Reply = z.object({
  candidates: z
    .array(z.object({ content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })) }).optional() }))
    .optional(),
});

async function call(key: string, model: string, prompt: Prompt, schema: object): Promise<string> {
  const response = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: schema,
        // thinkingLevel is rejected by models older than Gemini 3.
        ...(model.startsWith('gemini-3') ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
      },
    }),
  });
  if (!response.ok) throw new AiError(response.status === 429 ? 'rate-limited' : 'ai-failed');
  const body = Reply.safeParse(await response.json());
  const parts = body.data?.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((part) => !part.thought).map((part) => part.text ?? '').join('');
}

/** One retry, only when the answer is not valid JSON or fails Zod. */
async function structured<T>(prompt: Prompt, schema: object, shape: z.ZodType<T>): Promise<T> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new AiError('no-key');
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;

  for (let attempt = 0; attempt < 2; attempt++) {
    let text: string;
    try {
      text = await call(key, model, prompt, schema);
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

export const gemini: AiAdapter = {
  analyse: ({ text, type, checklist }) => structured(analysePrompt(text, type, checklist), proposalSchema, AiProposal),
  changes: ({ project, reply, checklist }) => structured(changesPrompt(project, reply, checklist), changesSchema, AiChanges),
};
