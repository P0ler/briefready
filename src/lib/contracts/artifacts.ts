import { z } from "zod";
import { DecisionImpactSchema } from "./project";

export const ChecklistArtifactItemSchema = z.object({
  itemId: z.string().min(1),
  text: z.string().min(1),
});
export type ChecklistArtifactItem = z.infer<typeof ChecklistArtifactItemSchema>;

export const QuestionArtifactItemSchema = z.object({
  decisionId: z.string().min(1),
  text: z.string().min(1),
  impact: DecisionImpactSchema,
});
export type QuestionArtifactItem = z.infer<typeof QuestionArtifactItemSchema>;

export const ExclusionArtifactItemSchema = z.object({
  itemId: z.string().min(1),
  text: z.string().min(1),
});
export type ExclusionArtifactItem = z.infer<typeof ExclusionArtifactItemSchema>;

/**
 * Compiled client-facing and builder-facing outputs derived from one
 * authoritative ProjectState.
 */
export const ProjectArtifactsSchema = z.object({
  brief: z.string(),
  checklist: z.array(ChecklistArtifactItemSchema),
  questions: z.array(QuestionArtifactItemSchema),
  exclusions: z.array(ExclusionArtifactItemSchema),
});
export type ProjectArtifacts = z.infer<typeof ProjectArtifactsSchema>;
