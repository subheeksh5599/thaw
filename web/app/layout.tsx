import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'THAW · a live glacier on Sui',
  description: 'Every ice block is its own Sui object. Humans and AI agents mine it at the same time. What is inside is decided by on-chain randomness the moment it breaks.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
