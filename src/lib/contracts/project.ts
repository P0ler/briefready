import { z } from 'zod';

export const MAX_INPUT = 5000;

const id = z.string().min(1).max(200);
const short = z.string().min(1).max(500);
const long = z.string().max(MAX_INPUT);
const when = z.iso.datetime();

export const ProjectType = z.enum(['website', 'design', 'video']);
export const Impact = z.enum(['quote-blocking', 'effort-shaping', 'detail']);

export const Source = z.strictObject({
  id,
  kind: z.enum(['initial', 'reply']),
  text: long.refine((s) => s.trim().length > 0, 'Source text cannot be blank'),
  createdAt: when,
});

/** Zero-based UTF-16 offsets with an exclusive end, matching String.slice. */
export const Evidence = z
  .strictObject({ sourceId: id, quote: long.min(1), start: z.number().int().nonnegative(), end: z.number().int().nonnegative() })
  .refine((e) => e.end > e.start, 'Evidence end must follow start');

export const Item = z.strictObject({
  id,
  title: short,
  description: long,
  provenance: z.enum(['client-quoted', 'builder-edited']),
  commitment: z.enum(['confirmed', 'tentative', 'excluded']),
  specStatus: z.enum(['actionable', 'under-specified']),
  lifecycle: z.enum(['active', 'inactive', 'superseded']),
  reviewStatus: z.enum(['pending', 'reviewed']),
  evidence: z.array(Evidence).max(20),
  linkedDecisionIds: z.array(id).max(20),
});

export const Decision = z.strictObject({
  id,
  title: short,
  question: short,
  linkedItemIds: z.array(id).max(50),
  evidence: z.array(Evidence).max(20),
  origin: z.enum(['ambiguity', 'missing', 'tension']),
  impact: Impact,
  status: z.enum(['open', 'resolved', 'deactivated']),
  options: z.array(z.strictObject({ id, label: short })).max(10),
  answer: z.strictObject({ optionId: id.nullable(), text: short, evidence: z.array(Evidence).max(20) }).nullable(),
});

export const Dependency = z.strictObject({
  id,
  triggerDecisionId: id,
  condition: z.strictObject({ operator: z.enum(['equals', 'not-equals']), optionId: id }),
  effects: z
    .array(z.strictObject({ targetType: z.enum(['item', 'decision']), targetId: id, action: z.enum(['activate', 'deactivate', 'reopen']) }))
    .min(1)
    .max(20),
});

export const Recommendation = z.strictObject({
  id,
  title: short,
  description: long,
  category: z.enum(['best-practice', 'compliance-reminder']),
  status: z.enum(['pending', 'accepted', 'dismissed']),
});

export const ReviewFlag = z.strictObject({ id, itemId: id.nullable(), reason: short, status: z.enum(['open', 'resolved']) });

export type ProjectType = z.infer<typeof ProjectType>;
export type Impact = z.infer<typeof Impact>;
export type Source = z.infer<typeof Source>;
export type Evidence = z.infer<typeof Evidence>;
export type Item = z.infer<typeof Item>;
export type Decision = z.infer<typeof Decision>;
export type Dependency = z.infer<typeof Dependency>;
export type Recommendation = z.infer<typeof Recommendation>;
export type ReviewFlag = z.infer<typeof ReviewFlag>;
