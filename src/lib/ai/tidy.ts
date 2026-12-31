import type { ProjectState, ReplyDraft } from '@/lib/contracts';

type Update = ReplyDraft['itemUpdates'][number];

const MONTHS = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g;
const numbers = (text: string) => (text.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]/g, '')).join(' ');
/** The wording with its amounts and dates taken out. */
const wording = (text: string) => text.toLowerCase().replace(/\d[\d,.]*(?:st|nd|rd|th)?/g, '#').replace(MONTHS, '#').replace(/\s+/g, ' ').trim();

/**
 * "Budget is INR 20,000" to "Budget is INR 25,000" changes a value, not whether it is wanted. The engine holds
 * hedged replies itself, so a "tentative" label from the model would outlive the client's later yes.
 * Any change of wording may be a real change of intent, and is left as the model gave it.
 */
function valueOnly(project: ProjectState, update: Update): Update {
  const item = project.items.find((i) => i.id === update.targetItemId);
  if (item?.commitment !== 'confirmed' || !update.title || update.commitment !== 'tentative') return update;
  if (numbers(item.title) === numbers(update.title) || wording(item.title) !== wording(update.title)) return update;
  const value = { ...update };
  delete value.commitment;
  delete value.specStatus;
  return value;
}

/**
 * Sorts out an item update that arrives together with a "yes" to a pending change on the same item.
 * - `preferred` leaves out updates that only repeat that change, so it is not proposed twice.
 * - `fallback` keeps them, for when the engine does not accept the confirmation.
 * - An update that asks for something else means the "yes" was not clean: the update stays and the question stays open.
 */
export function tidyReply(project: ProjectState, draft: ReplyDraft) {
  const itemUpdates = draft.itemUpdates.map((u) => valueOnly(project, u));
  const repeats = new Set<Update>();
  const targets: string[] = [];
  const decisionResolutions = draft.decisionResolutions.filter((resolution) => {
    const pending = project.decisions.find((d) => d.id === resolution.targetDecisionId)?.pendingChange;
    if (pending?.status !== 'pending' || resolution.selectedOptionId !== pending.acceptOptionId) return true;
    const mine = itemUpdates.filter((u) => u.targetItemId === pending.targetItemId);
    const { operation } = pending;
    const same = (u: Update) => {
      if (operation.kind === 'supersede') return u.supersede === true;
      if (u.supersede || (u.commitment && u.commitment !== 'confirmed' && u.commitment !== operation.next.commitment)) return false;
      const next = operation.next.title;
      if (!u.title || !next) return !u.title;
      return numbers(next) ? numbers(u.title) === numbers(next) : u.title.trim().toLowerCase() === next.trim().toLowerCase();
    };
    if (!mine.every(same)) return false;
    mine.forEach((u) => repeats.add(u));
    targets.push(pending.targetItemId);
    return true;
  });
  const fallback: ReplyDraft = { ...draft, itemUpdates, decisionResolutions };
  return { preferred: { ...fallback, itemUpdates: itemUpdates.filter((u) => !repeats.has(u)) }, fallback, targets };
}
