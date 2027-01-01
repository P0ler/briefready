import { describe, expect, it } from 'vitest';
import { looksLikeEmail, parseEmail, parseWhatsApp, senders, textFrom } from '@/features/workspace/messageFiles';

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
  const mail = (type: string, ...body: string[]) => ['From: c@x.com', `Content-Type: ${type}`, ...body].join('\n');
  it('drops an Outlook thread, so your own words are not read as the client’s', () => {
    expect(parseEmail(mail('text/plain', '', 'Yes go ahead.', '', '________________________________', 'From: me@y.com', 'Sent: Monday', '', 'I will add a blog.'))).toBe('Yes go ahead.');
    expect(parseEmail(mail('text/plain', '', 'Yes.', 'From: me@y.com', 'Sent: Monday', 'I will add a blog.'))).toBe('Yes.');
  });
  it('cleans an HTML message and its quoted history', () => {
    const html = '<head><title>x</title></head><div>Yes, it&#39;s fine</div><ul><li>one</li><li>two</li></ul><div class="gmail_quote"><blockquote>Old: add payments</blockquote></div>';
    expect(parseEmail(mail('text/html', '', html))).toBe("Yes, it's fine\none\ntwo");
  });
  it('reads each part in its own character set, from the bytes of the file', () => {
    const qp = mail('text/plain; charset=windows-1252', 'Content-Transfer-Encoding: quoted-printable', '', 'Budget is =A3500');
    expect(parseEmail(qp)).toBe('Budget is £500');
    const eightBit = mail('text/plain; charset=windows-1252', '', 'Budget is \u00a3500');
    expect(parseEmail(Uint8Array.from(eightBit, (ch) => ch.charCodeAt(0)))).toBe('Budget is £500');
    expect(parseEmail(new TextEncoder().encode(mail('text/plain; charset=utf-8', '', 'Budget is ₹500')))).toBe('Budget is ₹500');
  });
  it('keeps a forwarded message instead of treating it as an old thread', () => {
    const head = ['From: Client <a@y.com>', 'Date: Mon', 'Subject: Site', 'To: <me@y.com>', '', 'I need a website.'];
    expect(parseEmail(mail('text/plain', '', '---------- Forwarded message ---------', ...head))).toBe('I need a website.');
    expect(parseEmail(mail('text/plain', '', 'FYI', 'Begin forwarded message:', '', ...head.map((l) => '> ' + l)))).toBe('FYI\n\nI need a website.');
    expect(parseEmail(mail('text/plain', '', '________________________________', 'From: a@y.com', 'Sent: Monday', 'Subject: Site', '', 'I need a website.'))).toBe('I need a website.');
  });
  it('keeps an answer written under the quote', () => {
    expect(parseEmail(mail('text/plain', '', 'On Tue, you wrote:', '> How many pages?', 'Five pages.'))).toBe('Five pages.');
  });
  it('does not mistake a note that starts with "To:" for an email', () => {
    expect(looksLikeEmail('To: build\nwebsite for bakery\n\nBudget 10k')).toBe(false);
    expect(looksLikeEmail('From: a@x.com\nSubject: Logo\n\nHi')).toBe(true);
  });
});
