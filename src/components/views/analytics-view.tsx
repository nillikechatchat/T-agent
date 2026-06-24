'use client'

// 数据中心视图：合并用量分析与最新动态，通过子标签切换
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { FeedView } from './feed-view'
import { UsageView } from './usage-view'
import { BarChart3 } from 'lucide-react'

export function AnalyticsView() {
  return (
    <div className="space-y-6">
      {/* 标题区 */}
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-teal-600 text-white shadow-sm">
            <BarChart3 className="h-4 w-4" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">数据中心</h2>
        </div>
        <p className="text-sm text-muted-foreground">用量分析与资讯动态</p>
      </div>

      {/* 子标签切换：用量分析 / 最新动态 */}
      <Tabs defaultValue="usage">
        <TabsList>
          <TabsTrigger value="usage">用量分析</TabsTrigger>
          <TabsTrigger value="feed">最新动态</TabsTrigger>
        </TabsList>
        <TabsContent value="usage">
          <UsageView />
        </TabsContent>
        <TabsContent value="feed">
          <FeedView />
        </TabsContent>
      </Tabs>
    </div>
  )
}
