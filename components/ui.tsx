'use client';
import { useState } from 'react';
import { Check, CircleHelp, CircleDashed, Ban, Lightbulb, Copy } from 'lucide-react';
import type { Category } from '@/lib/schema';

export const CATEGORIES: { id: Category; label: string; hint: string; icon: typeof Check }[] = [
  { id: 'confirmed', label: 'Confirmed', hint: 'Said by the client, with proof', icon: Check },
  { id: 'unclear', label: 'Unclear', hint: 'Mentioned, but vague or unsure', icon: CircleHelp },
  { id: 'missing', label: 'Missing', hint: 'Not decided yet', icon: CircleDashed },
  { id: 'excluded', label: 'Excluded', hint: 'Ruled out or put off', icon: Ban },
  { id: 'suggested', label: 'Suggested', hint: 'Advice, not agreed', icon: Lightbulb },
];

export function Tag({ category }: { category: Category }) {
  const c = CATEGORIES.find((x) => x.id === category)!;
  return (
    <span className={`tag cat-${category}`}>
      <c.icon size={13} strokeWidth={2.6} aria-hidden /> {c.label}
    </span>
  );
}

export function CopyButton({ text, label, className = 'btn btn-line btn-small' }: { text: string; label: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setState('done');
        } catch {
          setState('failed');
        }
        setTimeout(() => setState('idle'), 1600);
      }}
    >
      {state === 'done' ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
      <span aria-live="polite">{state === 'done' ? 'Copied' : state === 'failed' ? 'Select and copy by hand' : label}</span>
    </button>
  );
}
