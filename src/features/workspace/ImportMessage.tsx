'use client';
import { useState } from 'react';
import { MAX_INPUT } from '@/lib/limits';
import { looksLikeEmail, parseEmail, parseWhatsApp, senders, textFrom, type ChatMessage } from './messageFiles';

const MAX_FILE = 2_000_000;

/** Fills the message box from a file. The user still reads it before anything is sent. */
export function ImportMessage({ disabled, onText }: { disabled: boolean; onText: (text: string) => void }) {
  const [chat, setChat] = useState<ChatMessage[] | null>(null);
  const [note, setNote] = useState('');

  async function read(file: File) {
    setChat(null);
    if (file.size > MAX_FILE) return setNote('That file is over 2 MB. Export the chat without media.');
    const raw = await file.text().catch(() => '');
    const email = file.name.toLowerCase().endsWith('.eml') || looksLikeEmail(raw);
    const messages = email ? [] : parseWhatsApp(raw);
    if (messages.length) {
      setChat(messages);
      return setNote('Who is your client? Only their messages are used.');
    }
    // email is read from the bytes, since each part may use its own character set
    const text = (email ? parseEmail(new Uint8Array(await file.arrayBuffer())) : raw).trim();
    if (!text) return setNote('No message text was found in that file.');
    onText(text.slice(0, MAX_INPUT));
    setNote(text.length > MAX_INPUT ? 'Added the first part. Check it before you continue.' : 'Added. Check it before you continue.');
  }

  function pick(name: string) {
    const { text, left } = textFrom(chat!, name, MAX_INPUT);
    onText(text);
    setChat(null);
    setNote(left ? `Added their latest messages; ${left} older ones did not fit.` : 'Added. Check it before you continue.');
  }

  return (
    <div className="recess space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px]"><span className="font-semibold">Bring it from WhatsApp or email.</span> <span className="soft">Use an exported chat (.txt) or a saved email (.eml).</span></p>
        <label className="file-picker btn btn-line btn-small">
          Choose file
          <input type="file" accept=".txt,.eml,text/plain,message/rfc822" disabled={disabled} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
        </label>
      </div>
      {note && <p role="status" className="soft text-[13px]">{note}</p>}
      {chat && (
        <div className="flex flex-wrap gap-2">
          {senders(chat).slice(0, 8).map((s) => <button key={s.name} type="button" className="btn btn-line btn-small" onClick={() => pick(s.name)}>{s.name} ({s.count})</button>)}
        </div>
      )}
    </div>
  );
}
