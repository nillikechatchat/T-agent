'use client'

import { Sidebar } from '@/components/app/sidebar'
import { Header } from '@/components/app/header'
import { Footer } from '@/components/app/footer'
import { useAppStore } from '@/lib/store'
import { DashboardView } from '@/components/views/dashboard-view'
import { AgentsView } from '@/components/views/agents-view'
import { ChatView } from '@/components/views/chat-view'
import { TasksView } from '@/components/views/tasks-view'
import { SettingsView } from '@/components/views/settings-view'
import { TemplatesView } from '@/components/views/templates-view'
import { WorkflowsView } from '@/components/views/workflows-view'
import { CompareView } from '@/components/views/compare-view'
import { MemoryView } from '@/components/views/memory-view'
import { FeedView } from '@/components/views/feed-view'
import { UsageView } from '@/components/views/usage-view'
import { AgentPlatformView } from '@/components/views/agent-platform-view'
import { AgentDetailPanel } from '@/components/app/agent-detail-panel'
import { CommandPalette } from '@/components/app/command-palette'
import { ErrorBoundary, ViewErrorBoundary } from '@/components/error-boundary'
import { cn } from '@/lib/utils'

export default function Home() {
  const { view } = useAppStore()

  // Chat view manages its own full-height layout without the standard padding wrapper
  const isFullHeightView = view === 'chat' || view === 'workflows'

  return (
    <ErrorBoundary>
      <div className="flex h-screen overflow-hidden bg-background">
        <CommandPalette />
        <Sidebar />
        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          <Header />
          <main className="flex-1 overflow-y-auto scrollbar-thin">
            {isFullHeightView ? (
              <div key={view} className="h-full view-fade-in">
                <ViewErrorBoundary name={view}>
                  {view === 'chat' && <ChatView />}
                  {view === 'workflows' && <WorkflowsView />}
                </ViewErrorBoundary>
              </div>
            ) : (
              <div key={view} className={cn('mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 view-fade-in')}>
                <ViewErrorBoundary name={view}>
                  {view === 'dashboard' && <DashboardView />}
                  {view === 'agents' && <AgentsView />}
                  {view === 'tasks' && <TasksView />}
                  {view === 'templates' && <TemplatesView />}
                  {view === 'compare' && <CompareView />}
                  {view === 'memory' && <MemoryView />}
                  {view === 'feed' && <FeedView />}
                  {view === 'usage' && <UsageView />}
                  {view === 'platform' && <AgentPlatformView />}
                  {view === 'settings' && <SettingsView />}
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
