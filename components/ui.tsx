'use client';
import { useState } from 'react';
import type { Category } from '@/lib/schema';

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'unclear', label: 'Unclear' },
  { id: 'missing', label: 'Missing' },
  { id: 'excluded', label: 'Excluded' },
  { id: 'suggested', label: 'Suggested' },
];

export function Tag({ category }: { category: Category }) {
  return <span className={`tag cat-${category}`}>{CATEGORIES.find((c) => c.id === category)!.label}</span>;
}

export function CopyButton({ text, label, className = 'quiet' }: { text: string; label: string; className?: string }) {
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
      <span aria-live="polite">{state === 'done' ? 'Copied' : state === 'failed' ? 'Select and copy by hand' : label}</span>
    </button>
  );
}
