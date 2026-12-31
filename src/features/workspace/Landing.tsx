'use client';
import { useState } from 'react';
import './home/base.css';
import { exampleState } from './example';
import { Features } from './home/Features';
import { Hero } from './home/Hero';
import { Outro } from './home/Outro';
import { Pinned } from './home/Pinned';

export function Landing({ onPaste, onExample }: { onPaste: () => void; onExample: () => void }) {
  // a made-up message, checked by the same engine as a real one
  const [demo] = useState(exampleState);
  const props = { demo, onPaste, onExample };
  return (
    <main className="lp">
      <Hero {...props} />
      <Pinned {...props} />
      <Features {...props} />
      <Outro {...props} />
    </main>
  );
}
