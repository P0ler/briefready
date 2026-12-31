import type { Metadata, Viewport } from 'next';
import { Archivo, Caveat, Instrument_Sans, Reddit_Sans, Spline_Sans_Mono } from 'next/font/google';
import '@/styles/globals.css';
import '@/features/workspace/briefready.css';

// The tool uses the first three; the landing page has its own two.
const body = Reddit_Sans({ subsets: ['latin'], variable: '--font-body' });
const head = Archivo({ subsets: ['latin'], variable: '--font-head', axes: ['wdth'] });
const mono = Spline_Sans_Mono({ subsets: ['latin'], variable: '--font-num' });
const lp = Instrument_Sans({ subsets: ['latin'], variable: '--font-lp' });
const hand = Caveat({ subsets: ['latin'], variable: '--font-hand' });

export const metadata: Metadata = {
  title: 'BriefReady: what your client actually agreed to',
  description: "Turn a vague client message into an editable brief, with the client's exact words as proof.",
};
export const viewport: Viewport = { themeColor: '#faf9fe' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${head.variable} ${mono.variable} ${lp.variable} ${hand.variable}`}>
      <body>{children}</body>
    </html>
  );
}
