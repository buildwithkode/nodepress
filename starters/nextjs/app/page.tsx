import type { Metadata } from 'next';
import { Sections } from '@/components/Sections';
import { PostList } from '@/components/PostList';
import { HOME_SLUG, loadPage, pageSections } from '@/lib/pages';

export async function generateMetadata(): Promise<Metadata> {
  const home = await loadPage(HOME_SLUG);
  return home?.seo?.description ? { description: home.seo.description } : {};
}

/** The `home` page from NodePress when there is one; otherwise the latest posts. */
export default async function HomePage() {
  const home = await loadPage(HOME_SLUG);
  if (home) return <Sections sections={pageSections(home)} />;
  return <PostList base="/posts" />;
}
