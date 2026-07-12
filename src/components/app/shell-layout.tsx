'use client'

import dynamic from 'next/dynamic'
import { Sidebar } from '@/components/app/sidebar'
import { Header } from '@/components/app/header'
import { Footer } from '@/components/app/footer'
import { CommandPalette } from '@/components/app/command-palette'
import { ErrorBoundary } from '@/components/error-boundary'

const AgentDetailPanel = dynamic(
  () => import('@/components/app/agent-detail-panel').then((m) => ({ default: m.AgentDetailPanel })),
  { ssr: false }
)

export function ShellLayout({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <div className="flex h-screen overflow-hidden bg-background">
        <CommandPalette />
        <Sidebar />
        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          <Header />
          <main className="flex-1 overflow-y-auto scrollbar-thin">
            {children}
          </main>
          <Footer />
        </div>
        <AgentDetailPanel />
      </div>
    </ErrorBoundary>
  )
}
