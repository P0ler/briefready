import type { Checklist } from './types';

export const video: Checklist = {
  type: 'video',
  decisions: [
    { key: 'video_type', label: 'Type of video', question: 'What kind of video do you need?', options: ['Reel or Short', 'Advert', 'YouTube video', 'Event video'], impact: 'quote-blocking', active: true },
    { key: 'length', label: 'Final length', question: 'How long should the final video be?', options: ['Under 30 seconds', '30 to 60 seconds', '1 to 3 minutes', 'Over 3 minutes'], impact: 'quote-blocking', active: true },
    { key: 'footage', label: 'Footage', question: 'Where will the video clips come from?', options: ['I will send them', 'You need to film', 'Animation only'], impact: 'quote-blocking', active: true },
    { key: 'shoot_location', label: 'Filming place', question: 'Where should we film?', options: ['My place', 'A studio', 'Outdoors'], impact: 'effort-shaping', active: false },
    { key: 'shape', label: 'Video shape', question: 'What shape should the video be?', options: ['Tall (9:16)', 'Wide (16:9)', 'Square'], impact: 'effort-shaping', active: true },
    { key: 'captions', label: 'Captions', question: 'Do you want captions on screen?', options: ['Yes', 'No'], impact: 'effort-shaping', active: true },
    { key: 'voiceover', label: 'Voice-over', question: 'Do you want a voice-over?', options: ['Yes', 'No'], impact: 'effort-shaping', active: true },
    { key: 'voice_language', label: 'Voice-over language', question: 'Which language should the voice-over use?', options: ['English', 'Hindi', 'Another language'], impact: 'detail', active: false },
    { key: 'music', label: 'Music', question: 'Who chooses the music?', options: ['I will', 'You will', 'No music'], impact: 'detail', active: true },
    { key: 'revisions', label: 'Rounds of changes', question: 'How many rounds of changes do you need?', options: ['1', '2', '3'], impact: 'effort-shaping', active: true },
    { key: 'deadline', label: 'Deadline', question: 'When do you need it?', options: ['Within 3 days', 'Within 1 week', 'Within 1 month', 'No fixed date'], impact: 'quote-blocking', active: true },
    { key: 'budget', label: 'Budget', question: 'Do you have a budget in mind?', options: ['Yes, a fixed amount', 'I need a price first', 'Not decided'], impact: 'effort-shaping', active: true },
  ],
  rules: [
    { when: { key: 'footage', answer: 'You need to film' }, on: ['shoot_location'] },
    { when: { key: 'footage', answer: 'I will send them' }, off: ['shoot_location'] },
    { when: { key: 'footage', answer: 'Animation only' }, off: ['shoot_location'] },
    { when: { key: 'voiceover', answer: 'Yes' }, on: ['voice_language'] },
    { when: { key: 'voiceover', answer: 'No' }, off: ['voice_language'] },
  ],
};
