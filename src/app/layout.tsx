import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'InvoiceGuard — AI Invoice Verification System',
  description:
    'Municipal accounts payable invoice extraction, deterministic financial validation, duplicate detection, and human verification.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="bg-background text-on-background font-body antialiased">
        {children}
      </body>
    </html>
  );
}
