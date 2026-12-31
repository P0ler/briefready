import { ReplyRequest, type Source } from '@/lib/contracts';
import { groq } from '@/lib/ai/groq';
import { buildProposal, validateProjectState } from '@/lib/engine';
import { aiFailure, fail, ok, rateLimit, readJson, textProblem } from './guards';

export async function handleReply(request: Request): Promise<Response> {
  const limited = rateLimit(request);
  if (limited) return limited;
  // A project holds earlier messages and history, so it needs more room than one paste.
  const read = await readJson(request, 600_000);
  if ('response' in read) return read.response;
  const body = ReplyRequest.safeParse(read.data);
  if (!body.success) return fail('INVALID_INPUT', 'The project or reply could not be read.');
  const problem = textProblem(body.data.reply, 'reply');
  if (problem) return problem;
  const checked = validateProjectState(body.data.project);
  if (!checked.ok) return fail('INVALID_INPUT', checked.error);
  // Send back changes against the state the browser holds.
  const project = body.data.project;

  try {
    const draft = await groq.reply({ project, reply: body.data.reply });
    const source: Source = { id: crypto.randomUUID(), kind: 'reply', text: body.data.reply, createdAt: new Date().toISOString() };
    return ok({ proposal: buildProposal(project, draft, source), warnings: [] });
  } catch (error) {
    return aiFailure(error);
  }
}
