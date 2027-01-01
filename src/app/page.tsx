'use client'

import dynamic from 'next/dynamic'
import type { ComponentType } from 'react'
import { Sidebar } from '@/components/app/sidebar'
import { Header } from '@/components/app/header'
import { Footer } from '@/components/app/footer'
import { useAppStore } from '@/lib/store'
import { CommandPalette } from '@/components/app/command-palette'
import { ErrorBoundary, ViewErrorBoundary } from '@/components/error-boundary'
import { cn } from '@/lib/utils'

const AgentDetailPanel = dynamic(
  () => import('@/components/app/agent-detail-panel').then((m) => ({ default: m.AgentDetailPanel })),
  { ssr: false }
)

const OnboardingWizard = dynamic(
  () => import('@/components/app/onboarding-wizard').then((m) => ({ default: m.OnboardingWizard })),
  { ssr: false }
)

const QuotaUpgradeDialog = dynamic(
  () => import('@/components/app/quota-upgrade-dialog').then((m) => ({ default: m.QuotaUpgradeDialog })),
  { ssr: false }
)

const MobileNav = dynamic(
  () => import('@/components/app/mobile-nav').then((m) => ({ default: m.MobileNav })),
  { ssr: false }
)

const KeyboardShortcutsHelp = dynamic(
  () => import('@/components/app/keyboard-shortcuts-help').then((m) => ({ default: m.KeyboardShortcutsHelp })),
  { ssr: false }
)

// ====================================================
// 视图懒加载（编程之禅·简洁 / 系统之美·模块化）
// ----------------------------------------------------
// 首屏只加载当前视图的代码 chunk，切换视图时按需加载，
// 避免一次性打包 13 个视图导致首屏 bundle 臃肿。
// ssr:false 因为都是 'use client' 组件，无需 SSR。
// loading 期间显示统一的加载骨架。
// ====================================================
const viewLoading = () => (
  <div className="flex items-center justify-center py-12">
    <div className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
  </div>
)

const CHUNK_ERROR_PATTERNS = [
  'Failed to load chunk',
  'Loading chunk',
  'Loading CSS chunk',
  'Failed to fetch dynamically imported module',
]

function isChunkError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern))
}

async function loadWithRetry<T>(loader: () => Promise<T>): Promise<T> {
  const maxAttempts = 3
  let lastError: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await loader()
    } catch (e) {
      lastError = e
      if (!isChunkError(e) || attempt === maxAttempts) break
      await new Promise((resolve) => setTimeout(resolve, 300 * attempt))
    }
  }
  throw lastError
}

const dyn = (
  // 模块可能导出非组件成员（类型/常量），用 unknown 索引签名兼容所有模块
  loader: () => Promise<{ [key: string]: unknown }>,
  name: string
) =>
  dynamic(() => loadWithRetry(loader).then((m) => ({ default: m[name] as ComponentType })), {
    ssr: false,
    loading: viewLoading,
  })

const DashboardView = dyn(() => import('@/components/views/dashboard-view'), 'DashboardView')
const AgentsView = dyn(() => import('@/components/views/agents-view'), 'AgentsView')
const ChatView = dyn(() => import('@/components/views/chat-view'), 'ChatView')
const TasksView = dyn(() => import('@/components/views/tasks-view'), 'TasksView')
const PersonalView = dyn(() => import('@/components/views/personal-view'), 'PersonalView')
const SettingsView = dyn(() => import('@/components/views/settings-view'), 'SettingsView')
const SkillsView = dyn(() => import('@/components/views/skills-view'), 'SkillsView')
const AnalyticsView = dyn(() => import('@/components/views/analytics-view'), 'AnalyticsView')
const WorkflowsView = dyn(() => import('@/components/views/workflows-view'), 'WorkflowsView')
const KnowledgeView = dyn(() => import('@/components/views/knowledge-view'), 'KnowledgeView')
const WorkspaceView = dyn(() => import('@/components/views/workspace-view'), 'WorkspaceView')
const MemoryView = dyn(() => import('@/components/views/memory-view'), 'MemoryView')
const FeedView = dyn(() => import('@/components/views/feed-view'), 'FeedView')
const UsersView = dyn(() => import('@/components/views/users-view'), 'UsersView')
const BillingView = dyn(() => import('@/components/views/billing-view'), 'BillingView')
const PlansView = dyn(() => import('@/components/views/plans-view'), 'PlansView')

export default function Home() {
  const { view } = useAppStore()

  // Chat view manages its own full-height layout without the standard padding wrapper
  const isFullHeightView = view === 'chat' || view === 'workflows'

  // 注意：去除 key={view}（编程之禅·简洁）。
  // 原本 key={view} 会强制整个子树 remount，但条件渲染 {view === 'x' && <XView />}
  // 本身已保证切换时旧组件卸载、新组件挂载，key 是多余的，徒增 remount 开销。
  return (
    <ErrorBoundary>
      <div className="flex h-screen overflow-hidden bg-background">
        <OnboardingWizard />
        <QuotaUpgradeDialog />
        <CommandPalette />
        <KeyboardShortcutsHelp />
        <MobileNav />
        <Sidebar />
        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          <Header />
          <main className="flex-1 overflow-y-auto scrollbar-thin pb-14 md:pb-0">
            {isFullHeightView ? (
              <div className="h-full view-fade-in">
                <ViewErrorBoundary name={view}>
                  {view === 'chat' && <ChatView />}
                  {view === 'workflows' && <WorkflowsView />}
                </ViewErrorBoundary>
              </div>
            ) : (
              <div className={cn('mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 view-fade-in')}>
                <ViewErrorBoundary name={view}>
                {view === 'dashboard' && <DashboardView />}
                {view === 'agents' && <AgentsView />}
                {view === 'tasks' && <TasksView />}
                {view === 'personal' && <PersonalView />}
                {view === 'skills' && <SkillsView />}
                {view === 'knowledge' && <KnowledgeView />}
                {view === 'workspace' && <WorkspaceView />}
                {view === 'memory' && <MemoryView />}
                {view === 'analytics' && <AnalyticsView />}
                {view === 'feed' && <FeedView />}
                {view === 'settings' && <SettingsView />}
                {view === 'users' && <UsersView />}
                {view === 'billing' && <BillingView />}
                {view === 'plans' && <PlansView />}
              </ViewErrorBoundary>
              </div>
            )}
          </main>
          <Footer />
        </div>
        <AgentDetailPanel />
      </div>
    </ErrorBoundary>
  )
}
