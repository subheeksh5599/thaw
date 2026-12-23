import type { Metadata, Viewport } from 'next';
import { Figtree, Titan_One } from 'next/font/google';
import { SITE_URL } from '@/lib/deployment.ts';
import './globals.css';

const display = Titan_One({ subsets: ['latin'], weight: '400', variable: '--font-display' });
const body = Figtree({ subsets: ['latin'], variable: '--font-body' });

const title = 'THAW: mine the glacier with Lofi the Yeti';
const description = 'A live mining game on Sui. Every ice block is its own object, and on-chain randomness decides what the last hit wins.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title,
  description,
  openGraph: { title, description, type: 'website' },
  twitter: { card: 'summary_large_image', title, description },
};
export const viewport: Viewport = { themeColor: '#bfe6fa' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
