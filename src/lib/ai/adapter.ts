import type { ExtractionDraft, ProjectState, ReplyDraft } from '@/lib/contracts';

/** The only thing the server needs from a model. Output is Zod-checked; quotes are not yet verified. */
export interface AiAdapter {
  analyse(input: { text: string }): Promise<ExtractionDraft>;
  reply(input: { project: ProjectState; reply: string }): Promise<ReplyDraft>;
}

export type AiErrorCode = 'no-key' | 'too-large' | 'rate-limited' | 'timeout' | 'bad-output' | 'failed';

/** Carries a code only. Provider messages and bodies are never attached. */
export class AiError extends Error {
  constructor(readonly code: AiErrorCode) {
    super(code);
    this.name = 'AiError';
  }
}
