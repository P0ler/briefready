import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Instrument_Sans, Newsreader } from 'next/font/google';
import './globals.css';

const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-display' });
const body = Instrument_Sans({ subsets: ['latin'], variable: '--font-body' });
const voice = Newsreader({ subsets: ['latin'], style: ['normal', 'italic'], variable: '--font-voice' });

export const metadata: Metadata = {
  title: 'BriefReady: proof before promise',
  description: "Turn a vague client message into an editable brief, with the client's exact words as proof.",
};
export const viewport: Viewport = { themeColor: '#1b2a9b' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${voice.variable}`}>
      <body>{children}</body>
    </html>
  );
}
