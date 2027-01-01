import { describe, expect, it } from 'vitest';
import { detectContextualSignals } from '@/lib/engine/shared';

describe('curly apostrophes', () => {
  it('flags the same words whether typed with a straight or curly apostrophe', () => {
    for (const text of ["We don't need payments.", 'We don’t need payments.', 'We haven’t decided on a blog.']) {
      expect(detectContextualSignals(text).length, text).toBeGreaterThan(0);
    }
  });
});
