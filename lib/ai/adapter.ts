import type { AiChanges, AiProposal, ApiError, Checklist, Project, ProjectType } from '@/lib/schema';

/** The only thing the server needs from a model. Output is Zod-checked, quotes are not yet verified. */
export interface AiAdapter {
  analyse(input: { text: string; type: ProjectType; checklist: Checklist }): Promise<AiProposal>;
  changes(input: { project: Project; reply: string; checklist: Checklist }): Promise<AiChanges>;
}

export type AiErrorCode = Extract<ApiError['error']['code'], 'no-key' | 'ai-failed' | 'rate-limited'>;

/** Carries a code only. Provider messages and bodies are never attached. */
export class AiError extends Error {
  constructor(readonly code: AiErrorCode) {
    super(code);
    this.name = 'AiError';
  }
}
