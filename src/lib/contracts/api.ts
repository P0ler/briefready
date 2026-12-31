import { z } from 'zod';
import { ChangeProposal, ProjectState } from './changes';

export const AnalyseRequest = z.strictObject({ text: z.string() });
export const ReplyRequest = z.strictObject({ project: ProjectState, reply: z.string() });

export const AnalyseResponse = z.strictObject({
  success: z.literal(true),
  data: z.strictObject({ project: ProjectState, warnings: z.array(z.string()) }),
});
export const ReplyResponse = z.strictObject({
  success: z.literal(true),
  data: z.strictObject({ proposal: ChangeProposal, warnings: z.array(z.string()) }),
});

export const ErrorCode = z.enum([
  'INVALID_INPUT',
  'INPUT_TOO_LONG',
  'NOT_PROJECT_REQUEST',
  'RATE_LIMITED',
  'PROVIDER_ERROR',
  'INVALID_AI_OUTPUT',
  'TIMEOUT',
  'INTERNAL_ERROR',
]);
export const ApiError = z.strictObject({
  success: z.literal(false),
  error: z.strictObject({ code: ErrorCode, message: z.string(), retryable: z.boolean() }),
});

export type ErrorCode = z.infer<typeof ErrorCode>;
export type ApiError = z.infer<typeof ApiError>;
export type AnalyseResponse = z.infer<typeof AnalyseResponse>;
export type ReplyResponse = z.infer<typeof ReplyResponse>;
