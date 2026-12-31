import { z } from 'zod';

export const MAX_INPUT = 5000;

export const Category = z.enum(['confirmed', 'unclear', 'missing', 'excluded', 'suggested']);
export const ProjectType = z.enum(['website', 'design', 'video']);
export const Impact = z.enum(['blocker', 'effort', 'detail']);

export const Source = z.object({ id: z.string(), kind: z.enum(['request', 'reply']), text: z.string().max(MAX_INPUT), addedAt: z.string() });
export const Evidence = z.object({ sourceId: z.string(), quote: z.string(), start: z.number().int(), end: z.number().int() });

export const Item = z.object({
  id: z.string(),
  category: Category,
  text: z.string(),
  decisionKey: z.string().optional(),
  evidence: z.array(Evidence),
  origin: z.enum(['ai', 'freelancer', 'checklist']),
  editedByUser: z.boolean(),
  needsReview: z.boolean(),
  /** Category the AI proposed, kept when rules downgrade an item so accepting can restore it. */
  proposed: Category.optional(),
  flags: z.array(z.string()),
});

export const Question = z.object({
  id: z.string(),
  decisionKey: z.string(),
  text: z.string(),
  options: z.array(z.string()),
  impact: Impact,
  status: z.enum(['open', 'answered', 'off']),
  answer: z.string().optional(),
  /** true when the AI found this decision itself, so its impact is only a suggestion */
  aiFound: z.boolean(),
});

export const Change = z.object({
  id: z.string(),
  op: z.enum(['add', 'revise', 'remove']),
  itemId: z.string().optional(),
  before: Item.optional(),
  after: Item.optional(),
  evidence: Evidence,
  approvedAt: z.string(),
});

export const Project = z.object({
  version: z.literal(1),
  type: ProjectType,
  sources: z.array(Source),
  items: z.array(Item),
  questions: z.array(Question),
  history: z.array(Change),
});

/** What the model returns for a first analysis. */
export const AiProposal = z.object({
  isProjectRequest: z.boolean(),
  points: z.array(z.object({
    category: Category,
    text: z.string(),
    quote: z.string().nullish(),
    decisionKey: z.string().nullish(),
  })).max(60),
  extraDecisions: z.array(z.object({
    key: z.string(),
    question: z.string(),
    options: z.array(z.string()).max(5),
    impact: Impact,
  })).max(8),
});

/** What the model returns for a client reply. */
export const AiChanges = z.object({
  changes: z.array(z.object({
    op: z.enum(['add', 'revise', 'remove']),
    itemId: z.string().nullish(),
    category: Category.nullish(),
    text: z.string().nullish(),
    quote: z.string(),
    decisionKey: z.string().nullish(),
    /** The listed option the reply chooses for that decision, so question rules can run. */
    answer: z.string().nullish(),
  })).max(30),
});

/** A change whose quote was found in the reply, waiting for the freelancer's approval. */
export const ProposedChange = z.object({
  id: z.string(),
  op: z.enum(['add', 'revise', 'remove']),
  itemId: z.string().optional(),
  before: Item.optional(),
  after: Item,
  evidence: Evidence,
  answer: z.string().optional(),
});

export type Category = z.infer<typeof Category>;
export type ProjectType = z.infer<typeof ProjectType>;
export type Impact = z.infer<typeof Impact>;
export type Source = z.infer<typeof Source>;
export type Evidence = z.infer<typeof Evidence>;
export type Item = z.infer<typeof Item>;
export type Question = z.infer<typeof Question>;
export type Change = z.infer<typeof Change>;
export type Project = z.infer<typeof Project>;
export type AiProposal = z.infer<typeof AiProposal>;
export type AiChanges = z.infer<typeof AiChanges>;
export type ProposedChange = z.infer<typeof ProposedChange>;

export type Decision = { key: string; label: string; question: string; options: string[]; impact: Impact; active: boolean };
export type Rule = { when: { key: string; answer: string }; off?: string[]; on?: string[]; reopen?: string[] };
export type Checklist = { type: ProjectType; decisions: Decision[]; rules: Rule[] };

export type ApiError = { error: { code: 'bad-input' | 'no-key' | 'ai-failed' | 'rate-limited' | 'not-a-project'; message: string } };
