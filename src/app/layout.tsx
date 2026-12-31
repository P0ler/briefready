import type { Metadata, Viewport } from 'next';
import { Archivo, Reddit_Sans, Spline_Sans_Mono } from 'next/font/google';
import '@/styles/globals.css';
import '@/features/workspace/briefready.css';

const body = Reddit_Sans({ subsets: ['latin'], variable: '--font-body' });
const head = Archivo({ subsets: ['latin'], variable: '--font-head', axes: ['wdth'] });
const mono = Spline_Sans_Mono({ subsets: ['latin'], variable: '--font-num' });

export const metadata: Metadata = {
  title: 'BriefReady — Clarity Before Creation',
  description:
    'Transform informal client requests into reliable, evidence-backed project briefs. Build what was asked, not what was assumed.',
};

export const viewport: Viewport = { themeColor: '#faf9fe' };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${body.variable} ${head.variable} ${mono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
