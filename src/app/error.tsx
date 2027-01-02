'use client'

import { AlertTriangle, RefreshCw, Home } from 'lucide-react'
import { describeClientError } from '@/lib/client-error-display'

// Next.js App Router 全局错误边界
// 捕获根布局之外的渲染错误
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const view = describeClientError(error, { digest: error.digest })

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-lg border border-destructive/20 bg-destructive/5 p-6 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="h-6 w-6 text-destructive" />
        </div>
        <h2 className="mb-2 text-lg font-semibold">{view.title}</h2>
        <p className="mb-4 text-sm text-muted-foreground">{view.message}</p>
        {view.digest && (
          <p className="mb-4 text-xs text-muted-foreground">
            错误标识：{view.digest}
          </p>
        )}
        <div className="flex justify-center gap-2">
          <button
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </button>
          <button
            onClick={() => window.location.href = '/'}
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            <Home className="h-3.5 w-3.5" />
            返回首页
          </button>
        </div>
      </div>
    </div>
  )
}
