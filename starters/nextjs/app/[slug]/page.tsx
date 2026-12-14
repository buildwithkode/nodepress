import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Sections } from '@/components/Sections';
import { HOME_SLUG, loadPage, pageSections, pageTitle } from '@/lib/pages';

type Props = { params: Promise<{ slug: string }> };

/**
 * Every page from NodePress at /<slug>: a new page, or a duplicated one, shows
 * here as soon as it's published — no code change. Fixed routes (/posts…) win.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadPage(slug);
  if (!page) return {};
  return { title: pageTitle(page), description: page.seo?.description || undefined };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  if (slug === HOME_SLUG) redirect('/');
  const page = await loadPage(slug);
  if (!page) notFound();
  return <Sections sections={pageSections(page)} />;
}
