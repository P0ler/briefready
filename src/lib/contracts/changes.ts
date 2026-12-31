import { z } from 'zod';
import { Decision, Dependency, Item, Recommendation, ReviewFlag, Source } from './project';

const id = z.string().min(1).max(200);

/** Every permitted state change. No arbitrary patches. */
export const StateChange = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add-item'), item: Item }),
  /** The old item is kept as superseded, with its evidence. */
  z.strictObject({ op: z.literal('replace-item'), targetId: id, before: Item, after: Item }),
  z.strictObject({ op: z.literal('update-item'), targetId: id, before: Item, after: Item }),
  z.strictObject({ op: z.literal('update-decision'), targetId: id, before: Decision, after: Decision }),
  z.strictObject({ op: z.literal('update-recommendation'), targetId: id, before: Recommendation, after: Recommendation }),
]);

export const Revision = z.strictObject({
  id,
  sourceId: id.nullable(),
  createdAt: z.iso.datetime(),
  summary: z.string().max(500),
  changes: z.array(StateChange).max(100),
});

export const ProjectState = z.strictObject({
  schemaVersion: z.literal(1),
  id,
  title: z.string().min(1).max(500),
  version: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  sources: z.array(Source).min(1).max(50),
  items: z.array(Item).max(300),
  decisions: z.array(Decision).max(100),
  dependencies: z.array(Dependency).max(100),
  recommendations: z.array(Recommendation).max(50),
  revisions: z.array(Revision).max(500),
  reviewFlags: z.array(ReviewFlag).max(300),
});

export const ChangeProposal = z.strictObject({
  id,
  projectId: id,
  baseVersion: z.number().int().nonnegative(),
  source: Source,
  changes: z.array(StateChange).max(100),
  reviewFlags: z.array(ReviewFlag).max(100),
});

export type StateChange = z.infer<typeof StateChange>;
export type Revision = z.infer<typeof Revision>;
export type ProjectState = z.infer<typeof ProjectState>;
export type ChangeProposal = z.infer<typeof ChangeProposal>;
