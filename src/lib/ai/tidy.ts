import type { ProjectState, ReplyDraft } from '@/lib/contracts';

/**
 * A new value for something already confirmed ("make it 25,000") is not a doubt about wanting it. The engine
 * holds hedged replies itself, so a "tentative" label from the model would survive the client's later yes.
 */
function valueOnly(project: ProjectState, update: ReplyDraft['itemUpdates'][number]) {
  const item = project.items.find((i) => i.id === update.targetItemId);
  if (item?.commitment !== 'confirmed' || !update.title || update.title === item.title || update.commitment === 'excluded') return update;
  const value = { ...update };
  delete value.commitment;
  delete value.specStatus;
  return value;
}

/**
 * A confirmed pending change is applied by the engine through its decision. A separate update of the same
 * item would propose the change twice, so it is dropped even if the model sends it.
 */
export function tidyReply(project: ProjectState, draft: ReplyDraft): ReplyDraft {
  const accepted = new Set(
    draft.decisionResolutions.flatMap((resolution) => {
      const pending = project.decisions.find((d) => d.id === resolution.targetDecisionId)?.pendingChange;
      return pending?.status === 'pending' && resolution.selectedOptionId === pending.acceptOptionId ? [pending.targetItemId] : [];
    }),
  );
  return { ...draft, itemUpdates: draft.itemUpdates.filter((u) => !accepted.has(u.targetItemId)).map((u) => valueOnly(project, u)) };
}
