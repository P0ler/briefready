import type { AiProposal, Checklist, Project, Source } from '../lib/schema';
import { buildProject } from '../lib/engine/state';

export const checklist: Checklist = {
  type: 'website',
  decisions: [
    { key: 'pages', label: 'Pages', question: 'Which pages?', options: [], impact: 'effort', active: true },
    { key: 'ordering', label: 'Ordering method', question: 'How do people order?', options: ['WhatsApp', 'Cart'], impact: 'blocker', active: true },
    { key: 'cart', label: 'Cart', question: 'Cart details?', options: [], impact: 'effort', active: true },
    { key: 'number', label: 'Business number', question: 'Which number?', options: [], impact: 'detail', active: false },
    { key: 'budget', label: 'Budget', question: 'What budget?', options: [], impact: 'blocker', active: true },
  ],
  rules: [
    { when: { key: 'ordering', answer: 'WhatsApp' }, off: ['cart'], on: ['number'], reopen: ['budget'] },
  ],
};

export const source = (text: string, id = 's1', kind: Source['kind'] = 'request'): Source => ({
  id,
  kind,
  text,
  addedAt: '2026-12-31T00:00:00Z',
});

export function build(
  text: string,
  points: AiProposal['points'],
  extraDecisions: AiProposal['extraDecisions'] = [],
): Project {
  return buildProject({
    type: 'website',
    source: source(text),
    proposal: { isProjectRequest: true, points, extraDecisions },
    checklist,
  });
}

export function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
