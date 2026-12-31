import { describe, expect, it } from 'vitest';
import { parseProject } from '@/lib/storage';
import { acceptAll } from '@/lib/engine';
import { NOW, restaurant } from '../fixtures/restaurant';

const valid = acceptAll(restaurant(), NOW);
const raw = (over: object) => JSON.stringify({ ...valid, ...over });

describe('imported project files', () => {
  it('accepts a saved project unchanged', () => expect(parseProject(JSON.stringify(valid))).toEqual(valid));
  it.each([
    ['broken JSON', '{'],
    ['null', 'null'],
    ['wrong version', raw({ schemaVersion: 2 })],
    ['extra field', raw({ admin: true })],
    ['duplicate IDs', raw({ items: [valid.items[0], valid.items[0]] })],
    ['a dependency cycle', raw({ dependencies: [{ id: 'c', triggerDecisionId: 'd-cart', condition: { operator: 'equals', optionId: 'yes' }, effects: [{ targetType: 'decision', targetId: 'd-cart', action: 'deactivate' }] }] })],
  ])('rejects %s', (_name, text) => expect(parseProject(text)).toBeNull());

  it('quarantines a forged quote', () => {
    const items = valid.items.map((item, i) => (i === 0 ? { ...item, evidence: [{ ...item.evidence[0]!, quote: 'free support' }] } : item));
    expect(parseProject(raw({ items }))!.items[0]).toMatchObject({ commitment: 'tentative', reviewStatus: 'pending', evidence: [] });
  });
});
