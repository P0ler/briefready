import { describe, expect, it } from 'vitest';
import { parseEmail, parseWhatsApp, senders, textFrom } from '@/features/workspace/messageFiles';

describe('WhatsApp export', () => {
  const chat = [
    '31/12/2026, 14:00 - Messages and calls are end-to-end encrypted.',
    '31/12/2026, 14:05 - Ravi: I need a website',
    'for my cafe',
    '31/12/2026, 14:06 - Me: Sure: what budget?',
    '[31/12/26, 2:07:11\u202fPM] Ravi: Budget is 20k',
    '31/12/2026, 14:08 - Ravi: <Media omitted>',
  ].join('\n');

  it('keeps who said what, across both formats and wrapped lines', () => {
    const messages = parseWhatsApp(chat);
    expect(senders(messages)).toEqual([{ name: 'Ravi', count: 2 }, { name: 'Me', count: 1 }]);
    expect(textFrom(messages, 'Ravi', 5000)).toEqual({ text: 'I need a website\nfor my cafe\nBudget is 20k', left: 0 });
  });
  it('does not cut a message at a line that starts with a date', () => {
    const messages = parseWhatsApp('31/12/2026, 14:05 - Riya: Schedule\n12/01/2027 10:00 launch event\nBudget is 20k');
    expect(textFrom(messages, 'Riya', 5000).text).toBe('Schedule\n12/01/2027 10:00 launch event\nBudget is 20k');
  });
  it('keeps the newest messages when they do not all fit', () => {
    expect(textFrom(parseWhatsApp(chat), 'Ravi', 20)).toEqual({ text: 'Budget is 20k', left: 1 });
  });
  it('finds no chat in ordinary text', () => {
    expect(parseWhatsApp('Hi, I need a website. Budget: 20k')).toEqual([]);
  });
});

describe('saved email', () => {
  it('reads the plain part, decodes it and drops the quoted thread', () => {
    const eml = [
      'From: client@example.com', 'Content-Type: multipart/alternative; boundary="b1"', '',
      '--b1', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '',
      'I need a logo =E2=80=93 maybe blue.', '', 'On Tue, you wrote:', '> Hello',
      '--b1', 'Content-Type: text/html', '', '<p>ignored</p>', '--b1--',
    ].join('\r\n');
    expect(parseEmail(eml)).toBe('I need a logo – maybe blue.');
  });
});
