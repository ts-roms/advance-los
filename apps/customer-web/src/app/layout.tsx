import type { Metadata, Viewport } from 'next';
import './global.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: {
    default: 'Advance Lending',
    template: '%s · Advance Lending',
  },
  description: 'Apply for a personal, salary, housing, auto or motorcycle loan.',
  // The customer portal handles personal and financial data; there is no reason
  // for any of it to be indexed, and a stray indexed page is a disclosure risk.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Deliberately NOT `maximumScale: 1`. Blocking pinch-zoom is a common mobile
  // "polish" that makes a form unusable for anyone with low vision, and this is
  // a form people must be able to complete.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fbfbfc' },
    { media: '(prefers-color-scheme: dark)', color: '#1b1c1f' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-PH" suppressHydrationWarning>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        {/* Keyboard and screen-reader users land here first and can jump past
            the navigation. Visually hidden until focused. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground"
        >
          Skip to main content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
