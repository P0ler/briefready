/** Reads an exported WhatsApp chat or a saved email. Runs in the browser; nothing is uploaded. */

export type ChatMessage = { sender: string; text: string };

// "31/12/2026, 14:05 - Name: hi" (Android) and "[31/12/26, 2:05:11 PM] Name: hi" (iPhone)
// The brackets or the dash are required, so a date typed inside a message is not read as a new one.
const STAMP = String.raw`\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[ap]\.?\s?m\.?)?`;
const LINE = new RegExp(String.raw`^\u200e?(?:\[${STAMP}\]|${STAMP}\s*[-–]\s)\s*(.*)$`, 'i');
const SKIPPED = /^\u200e?(?:<media omitted>|(?:image|video|audio|sticker|gif|document) omitted|this message was deleted|you deleted this message)\.?$/i;

export function parseWhatsApp(raw: string): ChatMessage[] {
  const messages: ChatMessage[] = [];
  let open = false;
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const stamped = LINE.exec(line);
    if (stamped) {
      const said = /^([^:]{1,60}):\s?(.*)$/.exec(stamped[1]!);
      // A stamped line with no name is a system notice.
      open = !!said && !SKIPPED.test(said[2]!);
      if (open) messages.push({ sender: said![1]!.trim(), text: said![2]! });
    } else if (open && line.trim()) {
      messages.at(-1)!.text += `\n${line}`;
    }
  }
  return messages;
}

export function senders(messages: ChatMessage[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const m of messages) counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

/** One person's messages, newest kept when they do not all fit. */
export function textFrom(messages: ChatMessage[], sender: string, max: number): { text: string; left: number } {
  const mine = messages.filter((m) => m.sender === sender).map((m) => m.text.trim()).filter(Boolean);
  const kept: string[] = [];
  let size = 0;
  for (let i = mine.length - 1; i >= 0; i--) {
    size += mine[i]!.length + (kept.length ? 1 : 0);
    if (size > max) break;
    kept.unshift(mine[i]!);
  }
  if (!kept.length && mine.length) return { text: mine.at(-1)!.slice(-max), left: mine.length - 1 };
  return { text: kept.join('\n'), left: mine.length - kept.length };
}

function split(part: string): { headers: Map<string, string>; body: string } {
  const at = part.indexOf('\n\n');
  const headers = new Map<string, string>();
  for (const line of part.slice(0, at < 0 ? part.length : at).replace(/\n[ \t]+/g, ' ').split('\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return { headers, body: at < 0 ? '' : part.slice(at + 2) };
}

function decode(body: string, encoding: string): string {
  const utf8 = (bytes: number[]) => new TextDecoder().decode(new Uint8Array(bytes));
  if (encoding === 'base64') {
    try {
      return utf8([...atob(body.replace(/\s/g, ''))].map((c) => c.charCodeAt(0)));
    } catch {
      return '';
    }
  }
  if (encoding === 'quoted-printable') {
    return body.replace(/=\n/g, '').replace(/(?:=[0-9a-f]{2})+/gi, (run) => utf8(run.slice(1).split('=').map((h) => parseInt(h, 16))));
  }
  return body;
}

/** The plain text of one MIME part, looking inside multipart containers. */
function plainText(part: string, depth = 0): string {
  const { headers, body } = split(part);
  const type = headers.get('content-type') ?? 'text/plain';
  const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (boundary && depth < 4) {
    const parts = body.split(`--${boundary}`).slice(1).filter((p) => !p.startsWith('--')).map((p) => p.replace(/^\n/, ''));
    const plain = parts.find((p) => /text\/plain|multipart\//i.test(split(p).headers.get('content-type') ?? 'text/plain'));
    return plain ? plainText(plain, depth + 1) : parts[0] ? plainText(parts[0], depth + 1) : '';
  }
  const text = decode(body, (headers.get('content-transfer-encoding') ?? '').toLowerCase());
  return /text\/html/i.test(type) ? text.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<(?:br|\/p|\/div)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&') : text;
}

export const looksLikeEmail = (raw: string) => /^(?:from|to|subject|date|received|delivered-to|return-path|mime-version|message-id):/i.test(raw);

/** The new part of a saved .eml, without the earlier messages quoted under it. */
export function parseEmail(raw: string): string {
  const text = plainText(raw.replace(/\r\n?/g, '\n'));
  const lines: string[] = [];
  for (const line of text.split('\n')) {
    if (/^(?:on .+wrote:|-{2,}\s*original message\s*-{2,})$/i.test(line.trim())) break;
    if (!line.startsWith('>')) lines.push(line);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
