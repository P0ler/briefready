import type { Checklist } from '@/lib/schema';

export const design: Checklist = {
  type: 'design',
  decisions: [
    { key: 'deliverable', label: 'What to design', question: 'What do you need designed?', options: ['Logo', 'Social media posts', 'Poster or flyer', 'Packaging'], impact: 'blocker', active: true },
    { key: 'usage', label: 'Where it is used', question: 'Where will you use it?', options: ['Online only', 'Print only', 'Both'], impact: 'blocker', active: true },
    { key: 'print_size', label: 'Print size', question: 'What print size do you need?', options: ['A5', 'A4', 'A3', 'Another size'], impact: 'detail', active: false },
    { key: 'concepts', label: 'First ideas', question: 'How many first ideas do you want to see?', options: ['1', '2', '3'], impact: 'effort', active: true },
    { key: 'revisions', label: 'Rounds of changes', question: 'How many rounds of changes do you need?', options: ['1', '2', '3'], impact: 'effort', active: true },
    { key: 'files', label: 'Final files', question: 'Which files do you need at the end?', options: ['PNG or JPG', 'Print PDF', 'Editable source files'], impact: 'effort', active: true },
    { key: 'branding', label: 'Brand colours and fonts', question: 'Do you have brand colours or fonts?', options: ['Yes', 'Only a logo', 'No'], impact: 'effort', active: true },
    { key: 'copy', label: 'Text to include', question: 'Is the text for the design ready?', options: ['Yes', 'I will send it later', 'You write it'], impact: 'effort', active: true },
    { key: 'references', label: 'Examples you like', question: 'Do you have examples of a style you like?', options: ['Yes', 'No'], impact: 'detail', active: true },
    { key: 'deadline', label: 'Deadline', question: 'When do you need it?', options: ['Within 3 days', 'Within 1 week', 'Within 1 month', 'No fixed date'], impact: 'blocker', active: true },
    { key: 'budget', label: 'Budget', question: 'Do you have a budget in mind?', options: ['Yes, a fixed amount', 'I need a price first', 'Not decided'], impact: 'effort', active: true },
  ],
  rules: [
    { when: { key: 'usage', answer: 'Online only' }, off: ['print_size'] },
    { when: { key: 'usage', answer: 'Print only' }, on: ['print_size'] },
    { when: { key: 'usage', answer: 'Both' }, on: ['print_size'] },
  ],
};
