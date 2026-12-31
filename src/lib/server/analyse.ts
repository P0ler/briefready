import { groq } from '@/lib/ai/groq';
import { AnalyseRequestSchema, AnalyseSuccessResponseSchema, type Source } from '@/lib/contracts';
import { createProjectState } from '@/lib/engine';
import { aiFailure, badOutput, fail, rateLimit, readJson, textProblem } from './guards';

export async function handleAnalyse(request: Request): Promise<Response> {
  const limited = rateLimit(request);
  if (limited) return limited;
  const read = await readJson(request, 40_000);
  if ('response' in read) return read.response;
  const body = AnalyseRequestSchema.safeParse(read.data);
  if (!body.success) return fail('INVALID_INPUT', "Send the client's message as text.");
  const { text } = body.data;
  const problem = textProblem(text, 'message');
  if (problem) return problem;

  try {
    const draft = await groq.analyse({ text });
    if (!draft.items.length && !draft.decisions.length) return fail('NOT_PROJECT_REQUEST', "We couldn't find a project request in this.");
    const now = new Date().toISOString();
    const source: Source = { id: crypto.randomUUID(), kind: 'initial', text, createdAt: now };
    const result = createProjectState({ projectId: crypto.randomUUID(), source, draft, now });
    if (!result.ok) return badOutput();
    return Response.json(AnalyseSuccessResponseSchema.parse({ success: true, data: { project: result.value, warnings: result.warnings } }));
  } catch (error) {
    return aiFailure(error);
  }
}
