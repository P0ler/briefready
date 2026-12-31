import type { Metadata, Viewport } from 'next';
import { Archivo, Reddit_Sans, Spline_Sans_Mono } from 'next/font/google';
import '@/styles/globals.css';

const body = Reddit_Sans({ subsets: ['latin'], variable: '--font-body' });
const head = Archivo({ subsets: ['latin'], variable: '--font-head', axes: ['wdth'] });
const mono = Spline_Sans_Mono({ subsets: ['latin'], variable: '--font-num' });

export const metadata: Metadata = {
  title: 'BriefReady: what your client actually agreed to',
  description: "Turn a vague client message into an editable brief, with the client's exact words as proof.",
};
export const viewport: Viewport = { themeColor: '#f4f6f8' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${head.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
