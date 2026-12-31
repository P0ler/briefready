import { z } from 'zod';
import { gemini } from '@/lib/ai/gemini';
import { getChecklist } from '@/lib/checklists';
import { buildProject } from '@/lib/engine/state';
import { ProjectType, type Source } from '@/lib/schema';
import { aiFailure, fail, rateLimit, readJson, textProblem } from '../shared';

export const maxDuration = 60;

const MAX_BODY = 40_000;
const Body = z.object({ text: z.string(), type: ProjectType });

export async function POST(request: Request): Promise<Response> {
  const limited = rateLimit(request);
  if (limited) return limited;
  const read = await readJson(request, MAX_BODY);
  if ('response' in read) return read.response;
  const body = Body.safeParse(read.data);
  if (!body.success) return fail('bad-input', 'Send the message and a project type.', 400);
  const { text, type } = body.data;
  const problem = textProblem(text, 'message');
  if (problem) return fail('bad-input', problem, 400);

  try {
    const checklist = getChecklist(type);
    const proposal = await gemini.analyse({ text, type, checklist });
    if (!proposal.isProjectRequest) return fail('not-a-project', "We couldn't find a project request in this.", 422);
    const source: Source = { id: crypto.randomUUID(), kind: 'request', text, addedAt: new Date().toISOString() };
    return Response.json({ project: buildProject({ type, source, proposal, checklist }) });
  } catch (error) {
    return aiFailure(error);
  }
}
