import type { Metadata, Viewport } from 'next';
import { Shippori_Mincho, Zen_Kaku_Gothic_New } from 'next/font/google';
import './globals.css';

const body = Zen_Kaku_Gothic_New({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-body' });
const voice = Shippori_Mincho({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-voice' });

export const metadata: Metadata = {
  title: 'BriefReady: proof before promise',
  description: "Turn a vague client message into an editable brief, with the client's exact words as proof.",
};
export const viewport: Viewport = { themeColor: '#ffffff' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${voice.variable}`}>
      <body>{children}</body>
    </html>
  );
}
