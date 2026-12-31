import { groq } from '@/lib/ai/groq';
import { tidyReply } from '@/lib/ai/tidy';
import { ReplyRequestSchema, ReplySuccessResponseSchema, type Source } from '@/lib/contracts';
import { buildProposalFromReply, validateProjectState } from '@/lib/engine';
import { aiFailure, badOutput, fail, rateLimit, readJson, textProblem } from './guards';

export async function handleReply(request: Request): Promise<Response> {
  const limited = rateLimit(request);
  if (limited) return limited;
  // A project holds earlier messages and history, so it needs more room than one paste.
  const read = await readJson(request, 600_000);
  if ('response' in read) return read.response;
  const body = ReplyRequestSchema.safeParse(read.data);
  if (!body.success) return fail('INVALID_INPUT', 'The project or reply could not be read.');
  // Propose changes against the state the browser holds.
  const { project, reply } = body.data;
  const problem = textProblem(reply, 'reply');
  if (problem) return problem;

  try {
    if (!validateProjectState(project).ok) return fail('INVALID_INPUT', 'This project has broken data, so the reply was not read.');
    const replyDraft = tidyReply(project, await groq.reply({ project, reply }));
    const source: Source = { id: crypto.randomUUID(), kind: 'reply', text: reply, createdAt: new Date().toISOString() };
    const result = buildProposalFromReply({ project, source, replyDraft, proposalId: crypto.randomUUID() });
    if (!result.ok) return badOutput();
    return Response.json(ReplySuccessResponseSchema.parse({ success: true, data: { proposal: result.value, warnings: result.warnings } }));
  } catch (error) {
    return aiFailure(error);
  }
}
