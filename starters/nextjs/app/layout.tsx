import type { Metadata } from 'next';
import Link from 'next/link';
import { draftMode } from 'next/headers';
import { DraftBanner } from '@/components/DraftBanner';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Blog', template: '%s · Blog' },
  description: 'A blog powered by KodeCMS',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const draft = await draftMode();
  return (
    <html lang="en">
      <body>
        {draft.isEnabled && <DraftBanner />}
        <header className="site-header">
          <Link href="/">Blog</Link>
          <nav>
            <Link href="/posts">Posts</Link>
          </nav>
        </header>
        <main>{children}</main>
        <footer className="site-footer">Powered by KodeCMS</footer>
      </body>
    </html>
  );
}
