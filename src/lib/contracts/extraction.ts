import { z } from 'zod';
import { Impact, ProjectType } from './project';

// Untrusted model output. It carries no IDs, offsets, timestamps or approval status.
const commitment = z.enum(['confirmed', 'tentative', 'excluded']);
const text = z.string().max(2000);

export const ExtractionDraft = z.strictObject({
  isProjectRequest: z.boolean(),
  projectType: ProjectType,
  requirements: z
    .array(z.strictObject({
      title: text,
      description: text,
      commitment,
      quote: text.nullable(),
      decisionKey: text.nullable(),
      optionLabel: text.nullable(),
    }))
    .max(60),
  questions: z
    .array(z.strictObject({
      key: text,
      title: text,
      question: text,
      options: z.array(text).max(5),
      impact: Impact,
      origin: z.enum(['ambiguity', 'missing', 'tension']),
      quote: text.nullable(),
    }))
    .max(8),
  recommendations: z
    .array(z.strictObject({ title: text, description: text, category: z.enum(['best-practice', 'compliance-reminder']) }))
    .max(8),
});

export const ReplyDraft = z.strictObject({
  changes: z
    .array(z.strictObject({
      op: z.enum(['add', 'revise', 'withdraw']),
      itemId: text.nullable(),
      decisionId: text.nullable(),
      title: text,
      description: text,
      commitment,
      quote: text,
      optionLabel: text.nullable(),
    }))
    .max(30),
});

export type ExtractionDraft = z.infer<typeof ExtractionDraft>;
export type ReplyDraft = z.infer<typeof ReplyDraft>;
