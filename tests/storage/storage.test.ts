import { describe, expect, it } from 'vitest';
import { parseProject } from '@/lib/storage';
import { RESTAURANT_PROJECT_STATE } from '../fixtures';
import { sample } from '../fixtures/builders';

const valid = sample();
const raw = (over: object) => JSON.stringify({ ...valid, ...over });
const loop = { id: 'c', triggerDecisionId: 'website.cart', condition: { operator: 'equals', optionId: 'yes' }, effects: [{ targetType: 'decision', targetId: 'website.cart', action: 'deactivate' }] };

describe('imported project files', () => {
  it.each([valid, RESTAURANT_PROJECT_STATE])('accepts a saved project unchanged', (p) => expect(parseProject(JSON.stringify(p))).toEqual(p));
  it.each([
    ['broken JSON', '{'],
    ['null', 'null'],
    ['wrong version', raw({ schemaVersion: 2 })],
    ['duplicate IDs', raw({ items: [valid.items[0], valid.items[0]] })],
    ['a dependency cycle', raw({ dependencies: [loop] })],
  ])('rejects %s', (_name, text) => expect(parseProject(text)).toBeNull());
  it('quarantines a forged quote', () => {
    const items = valid.items.map((item, i) => (i === 0 ? { ...item, evidence: [{ ...item.evidence[0]!, quote: 'free support' }] } : item));
    expect(parseProject(raw({ items }))!.items[0]).toMatchObject({ commitment: 'tentative', reviewStatus: 'pending', evidence: [] });
  });
});
