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

/** `bytes` holds one byte per character. */
function toText(bytes: string, charset: string): string {
  const data = Uint8Array.from(bytes, (c) => c.charCodeAt(0));
  try {
    return new TextDecoder(charset).decode(data);
  } catch {
    return new TextDecoder().decode(data);
  }
}

/** `binary` means the body still holds the file's raw bytes. Otherwise it is already readable text. */
function decode(body: string, encoding: string, charset: string, binary: boolean): string {
  if (encoding === 'base64') {
    try {
      return toText(atob(body.replace(/\s/g, '')), charset);
    } catch {
      return '';
    }
  }
  if (encoding === 'quoted-printable') {
    const joined = body.replace(/=\n/g, '');
    const hex = (run: string) => run.slice(1).split('=').map((h) => String.fromCharCode(parseInt(h, 16))).join('');
    return binary ? toText(joined.replace(/(?:=[0-9a-f]{2})+/gi, hex), charset) : joined.replace(/(?:=[0-9a-f]{2})+/gi, (run) => toText(hex(run), charset));
  }
  return binary ? toText(body, charset) : body;
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', pound: '£', euro: '€' };

/** The readable words of an HTML body, without the earlier messages quoted inside it. */
function fromHtml(html: string): string {
  return html
    // Gmail and Outlook put the older thread after these markers, to the end of the message
    .replace(/<[^>]+(?:class="[^"]*gmail_quote|id="(?:divRplyFwdMsg|appendonsend))[\s\S]*$/i, '')
    .replace(/<(style|script|head|blockquote)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
      if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? all;
      const code = name[1]!.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });
}

/** The plain text of one MIME part, looking inside multipart containers. */
function plainText(part: string, binary: boolean, depth = 0): string {
  const { headers, body } = split(part);
  const type = headers.get('content-type') ?? 'text/plain';
  const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (boundary && depth < 4) {
    const parts = body.split(`--${boundary}`).slice(1).filter((p) => !p.startsWith('--')).map((p) => p.replace(/^\n/, ''));
    const plain = parts.find((p) => /text\/plain|multipart\//i.test(split(p).headers.get('content-type') ?? 'text/plain'));
    const chosen = plain ?? parts[0];
    return chosen ? plainText(chosen, binary, depth + 1) : '';
  }
  const charset = /charset="?([^";]+)"?/i.exec(type)?.[1] ?? 'utf-8';
  const text = decode(body, (headers.get('content-transfer-encoding') ?? '').toLowerCase(), charset, binary);
  return /text\/html/i.test(type) ? fromHtml(text) : text;
}

/** A header block: more than one header, and at least one that only mail has. A note starting "To:" is not mail. */
export function looksLikeEmail(raw: string): boolean {
  const head = raw.replace(/\r\n?/g, '\n').split('\n\n')[0]!;
  const names = [...head.matchAll(/^([a-z][a-z0-9-]*):/gim)].map((m) => m[1]!.toLowerCase());
  return /^[a-z][a-z0-9-]*:/i.test(head) && names.length > 1 && names.some((n) => ['from', 'received', 'delivered-to', 'return-path', 'mime-version', 'message-id'].includes(n));
}

/** The new part of a saved .eml, without the earlier messages quoted under it. Pass the file's bytes when you have them. */
export function parseEmail(raw: string | Uint8Array): string {
  const binary = typeof raw !== 'string';
  const source = typeof raw === 'string' ? raw : Array.from(raw, (b) => String.fromCharCode(b)).join('');
  return newestMessage(plainText(source.replace(/\r\n?/g, '\n'), binary).split('\n'));
}

const FORWARD = /^(?:-{2,}\s*forwarded message\s*-{2,}|begin forwarded message:)$/i;
const HEADER = /^(?:from|sent|date|to|cc|subject|reply-to):(?:\s|$)/i;

/** Drops the older thread. A forwarded message is kept, without its header block. */
function newestMessage(all: string[]): string {
  const lines: string[] = [];
  const written = () => lines.some((l) => l.trim());
  for (let i = 0; i < all.length; i++) {
    const line = all[i]!;
    const t = line.trim();
    const forward = FORWARD.test(t);
    const marker = /^(?:-{2,}\s*original message\s*-{2,}|_{10,})$/i.test(t);
    const headers = /^from:\s/i.test(t) && all.slice(i + 1, i + 4).some((next) => /^(?:sent|date):\s/i.test(next.trim()));
    // nothing written above it, so what follows is the message itself (Outlook forward)
    if (forward || ((marker || headers) && !written())) {
      let j = headers ? i : i + 1;
      // Apple Mail quotes the forwarded message with ">"
      const rest = all.slice(j).map((l) => (forward ? l.replace(/^(?:>\s?)+/, '') : l));
      j = 0;
      while (j < rest.length && (!rest[j]!.trim() || HEADER.test(rest[j]!.trim()))) j++;
      return [lines.join('\n').trim(), newestMessage(rest.slice(j))].filter(Boolean).join('\n\n');
    }
    if (marker || headers) break;
    // "On … wrote:" ends the message, unless the answer is written under the quote
    if (/^on .+wrote:$/i.test(t)) {
      if (written()) break;
      continue;
    }
    if (!line.startsWith('>')) lines.push(line);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
