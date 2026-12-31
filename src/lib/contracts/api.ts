import { z } from "zod";
import { ChangeProposalSchema } from "./changes";
import { ProjectStateSchema } from "./project";

export const ApiErrorCodeSchema = z.enum([
  "INVALID_INPUT",
  "INPUT_TOO_LONG",
  "NOT_PROJECT_REQUEST",
  "RATE_LIMITED",
  "PROVIDER_ERROR",
  "INVALID_AI_OUTPUT",
  "TIMEOUT",
  "INTERNAL_ERROR",
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string().min(1),
  retryable: z.boolean(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const ApiErrorResponseSchema = z.object({
  success: z.literal(false),
  error: ApiErrorSchema,
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export const AnalyseRequestSchema = z.object({
  text: z.string().min(1),
});
export type AnalyseRequest = z.infer<typeof AnalyseRequestSchema>;

export const AnalyseSuccessResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    project: ProjectStateSchema,
    warnings: z.array(z.string()),
  }),
});
export type AnalyseSuccessResponse = z.infer<
  typeof AnalyseSuccessResponseSchema
>;

export const AnalyseResponseSchema = z.discriminatedUnion("success", [
  AnalyseSuccessResponseSchema,
  ApiErrorResponseSchema,
]);
export type AnalyseResponse = z.infer<typeof AnalyseResponseSchema>;

export const ReplyRequestSchema = z.object({
  project: ProjectStateSchema,
  reply: z.string().min(1),
});
export type ReplyRequest = z.infer<typeof ReplyRequestSchema>;

export const ReplySuccessResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    proposal: ChangeProposalSchema,
    warnings: z.array(z.string()),
  }),
});
export type ReplySuccessResponse = z.infer<typeof ReplySuccessResponseSchema>;

export const ReplyResponseSchema = z.discriminatedUnion("success", [
  ReplySuccessResponseSchema,
  ApiErrorResponseSchema,
]);
export type ReplyResponse = z.infer<typeof ReplyResponseSchema>;
