import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { dropNulls, strictSchema } from '@/lib/ai/groq';
import { ExtractionDraftSchema, ReplyDraftSchema } from '@/lib/contracts';

const all = (node: unknown): Record<string, unknown>[] =>
  node && typeof node === 'object' ? [...(Array.isArray(node) ? [] : [node as Record<string, unknown>]), ...Object.values(node).flatMap(all)] : [];

describe('strict JSON schema', () => {
  it.each([['extraction', ExtractionDraftSchema], ['reply', ReplyDraftSchema]])('%s uses only what Groq accepts', (_name, shape) => {
    const schema = strictSchema(z.toJSONSchema(shape as z.ZodType));
    expect(JSON.stringify(schema)).not.toMatch(/"(oneOf|const|minLength|minItems|\$schema)":/);
    for (const node of all(schema).filter((n) => n.type === 'object')) {
      expect(node.additionalProperties).toBe(false);
      expect(node.required).toEqual(Object.keys(node.properties as object));
    }
  });
  it('sends the dependency effect union as one object', () => {
    const effect = all(strictSchema(z.toJSONSchema(ExtractionDraftSchema))).find((n) => n.targetType);
    expect(effect).toEqual({
      targetType: { type: 'string', enum: ['item', 'decision'] },
      targetTempId: { type: 'string' },
      action: { type: 'string', enum: ['activate', 'deactivate', 'reopen'] },
    });
  });
  it('drops nulls for optional fields but keeps real ones', () => {
    const resolution = { targetDecisionId: 'd', selectedOptionId: null, customAnswerText: 'x', evidenceQuotes: ['x'] };
    const update = { targetItemId: 'i', title: null, description: null, commitment: 'excluded', specStatus: null, supersede: null, evidenceQuotes: ['x'] };
    const raw = { summary: 's', newItems: [], itemUpdates: [update], decisionResolutions: [resolution], newDecisions: [], newRecommendations: [] };
    const parsed = ReplyDraftSchema.parse(dropNulls(z.toJSONSchema(ReplyDraftSchema), raw));
    expect(parsed.itemUpdates[0]).toEqual({ targetItemId: 'i', commitment: 'excluded', evidenceQuotes: ['x'] });
    expect(parsed.decisionResolutions[0]).toEqual(resolution);
  });
});
