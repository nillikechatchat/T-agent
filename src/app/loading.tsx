import { PageSkeleton } from '@/components/page-skeleton'

// Next.js App Router 全局加载状态
// 在路由段加载时展示
export default function Loading() {
  return <PageSkeleton />
}
