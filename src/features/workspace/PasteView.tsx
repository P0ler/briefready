'use client';
import { useState } from 'react';
import { MAX_INPUT } from '@/lib/limits';
import { ImportMessage } from './ImportMessage';

type Props = { busy: boolean; onAnalyse: (text: string) => void; onCancel: () => void; onExample: () => void };

export function PasteView({ busy, onAnalyse, onCancel, onExample }: Props) {
  const [text, setText] = useState('');
  return (
    <main className="enter mx-auto max-w-[56rem] space-y-6 px-6 py-6">
      <div>
        <h1 className="text-[28px] leading-[34px]">Paste the client’s message</h1>
        <p className="soft">Email, chat or enquiry. Every claim without a matching quote is set aside.</p>
      </div>
      <form className="panel space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); onAnalyse(text); }}>
        <ImportMessage disabled={busy} onText={setText} />
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="msg" className="display text-base">Client message</label>
          <span className="num soft">{text.length} / {MAX_INPUT}</span>
        </div>
        <textarea id="msg" rows={10} value={text} maxLength={MAX_INPUT} readOnly={busy} onChange={(e) => setText(e.target.value)} placeholder="Paste the client’s email, DM or project enquiry here…" className="field w-full resize-y p-4 text-base" />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
          <p className="soft max-w-md text-[13px]">Your text is sent to Groq, an external AI provider, to be analysed. Remove names and private details first.</p>
          <span className="flex gap-2">
            <button type="button" className="btn btn-line" onClick={onExample} disabled={busy}>Load sample</button>
            {busy && <button type="button" className="btn btn-line" onClick={onCancel}>Cancel</button>}
            <button className="btn btn-ink px-6" disabled={busy}>{busy ? 'Checking quotes…' : 'Extract and check quotes'}</button>
          </span>
        </div>
      </form>
    </main>
  );
}
