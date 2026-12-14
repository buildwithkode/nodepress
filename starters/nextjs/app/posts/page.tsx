import type { Metadata } from 'next';
import { PostList } from '@/components/PostList';

export const metadata: Metadata = { title: 'Posts' };

export default async function PostsPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const { cursor } = await searchParams;
  return <PostList cursor={cursor} base="/posts" />;
}
