import { z } from 'zod';
import { Impact } from './project';

export const ProjectArtifacts = z.strictObject({
  brief: z.string(),
  checklist: z.array(z.strictObject({ itemId: z.string(), text: z.string() })),
  questions: z.array(z.strictObject({ decisionId: z.string(), text: z.string(), impact: Impact })),
  exclusions: z.array(z.strictObject({ itemId: z.string(), text: z.string() })),
});

export type ProjectArtifacts = z.infer<typeof ProjectArtifacts>;
