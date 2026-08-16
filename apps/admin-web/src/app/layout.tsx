import type { Metadata, Viewport } from 'next';
import './global.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: {
    default: 'Advance LOS — Administration',
    template: '%s · Advance LOS',
  },
  description: 'Configure products, policies, approval authority and users.',
  // Internal tooling: never indexed, never previewed by a link unfurler.
  robots: { index: false, follow: false, nocache: true },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-PH" suppressHydrationWarning>
      <body className="min-h-dvh bg-background text-foreground antialiased">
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
