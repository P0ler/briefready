import type { Metadata, Viewport } from 'next';
import { Caveat, Instrument_Sans } from 'next/font/google';
import '@/styles/globals.css';

const lp = Instrument_Sans({ subsets: ['latin'], variable: '--font-lp' });
const hand = Caveat({ subsets: ['latin'], variable: '--font-hand' });

export const metadata: Metadata = {
  title: 'BriefReady: what your client actually agreed to',
  description: "Turn a vague client message into an editable brief, with the client's exact words as proof.",
};
export const viewport: Viewport = { themeColor: '#f4f6f8' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${lp.variable} ${hand.variable}`}>
      <body>{children}</body>
    </html>
  );
}
