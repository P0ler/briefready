import { z } from 'zod';
import { gemini } from '@/lib/ai/gemini';
import { getChecklist } from '@/lib/checklists';
import { checkChanges } from '@/lib/engine/diff';
import { Project, type Source } from '@/lib/schema';
import { aiFailure, fail, rateLimit, readJson, textProblem } from '../shared';

export const maxDuration = 60;

// A project holds earlier messages and history, so it needs more room than a single paste.
const MAX_BODY = 500_000;
const MAX_ITEMS = 200;
const Body = z.object({ project: Project, reply: z.string() });

export async function POST(request: Request): Promise<Response> {
  const limited = rateLimit(request);
  if (limited) return limited;
  const read = await readJson(request, MAX_BODY);
  if ('response' in read) return read.response;
  const body = Body.safeParse(read.data);
  if (!body.success) return fail('bad-input', 'The project or reply could not be read.', 400);
  const { project, reply } = body.data;
  const problem = textProblem(reply, 'reply');
  if (problem) return fail('bad-input', problem, 400);
  if (project.items.length > MAX_ITEMS) return fail('bad-input', 'This project has too many points.', 400);

  try {
    const proposed = await gemini.changes({ project, reply, checklist: getChecklist(project.type) });
    const source: Source = { id: crypto.randomUUID(), kind: 'reply', text: reply, addedAt: new Date().toISOString() };
    return Response.json({ reply: source, changes: checkChanges(project, source, proposed) });
  } catch (error) {
    return aiFailure(error);
  }
}
