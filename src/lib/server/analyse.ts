import { AnalyseRequest, type ExtractionDraft, type Source } from '@/lib/contracts';
import { groq } from '@/lib/ai/groq';
import { createProjectState } from '@/lib/engine';
import { getChecklist } from '@/lib/engine/checklists';
import { aiFailure, fail, ok, rateLimit, readJson, textProblem } from './guards';

const plain = (key: string) => key.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The model sometimes asks a checklist question again under its own spelling of the key. */
function withoutRepeats(draft: ExtractionDraft): ExtractionDraft {
  const known = new Set(getChecklist(draft.projectType).decisions.map((d) => plain(d.key)));
  return { ...draft, questions: draft.questions.filter((q) => !known.has(plain(q.key))) };
}

export async function handleAnalyse(request: Request): Promise<Response> {
  const limited = rateLimit(request);
  if (limited) return limited;
  const read = await readJson(request, 40_000);
  if ('response' in read) return read.response;
  const body = AnalyseRequest.safeParse(read.data);
  if (!body.success) return fail('INVALID_INPUT', "Send the client's message as text.");
  const problem = textProblem(body.data.text, 'message');
  if (problem) return problem;

  try {
    const draft = withoutRepeats(await groq.analyse({ text: body.data.text }));
    if (!draft.isProjectRequest) return fail('NOT_PROJECT_REQUEST', "We couldn't find a project request in this.");
    const now = new Date().toISOString();
    const source: Source = { id: crypto.randomUUID(), kind: 'initial', text: body.data.text, createdAt: now };
    return ok({ project: createProjectState({ projectId: crypto.randomUUID(), source, draft, now }), warnings: [] });
  } catch (error) {
    return aiFailure(error);
  }
}
