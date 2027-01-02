'use client'

import React from 'react'
import { AlertTriangle, RefreshCw, Home } from 'lucide-react'
import { describeClientError } from '@/lib/client-error-display'

// ====================================================
// React Error Boundary
// 捕获子组件树中的 JavaScript 错误，展示降级 UI
// 防止单个组件崩溃导致整个应用白屏
// ====================================================

interface ErrorBoundaryProps {
  children: React.ReactNode
  fallback?: React.ReactNode
  // 错误回调（可用于上报到监控系统）
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // 控制台日志（生产环境可替换为 Sentry/自定义上报）
    console.error('[ErrorBoundary] 捕获到错误:', error, errorInfo)
    this.props.onError?.(error, errorInfo)
  }

  handleReload = () => {
    window.location.reload()
  }

  handleGoHome = () => {
    window.location.href = '/'
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      const view = describeClientError(this.state.error)

      return (
        <div className="flex min-h-[400px] items-center justify-center p-6">
          <div className="w-full max-w-md rounded-lg border border-destructive/20 bg-destructive/5 p-6 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
              <AlertTriangle className="h-6 w-6 text-destructive" />
            </div>
            <h2 className="mb-2 text-lg font-semibold">{view.title}</h2>
            <p className="mb-1 text-sm text-muted-foreground">
              {view.message}
            </p>
            {view.digest && (
              <p className="mb-2 text-xs text-muted-foreground">
                错误标识：{view.digest}
              </p>
            )}
            {view.details && (
              <details className="mb-4 mt-3 text-left">
                <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                  查看错误详情
                </summary>
                <pre className="mt-2 max-h-40 overflow-auto rounded bg-muted p-2 text-xs text-muted-foreground">
                  {view.details}
                </pre>
              </details>
            )}
            <div className="flex justify-center gap-2">
              <button
                onClick={this.handleReload}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                刷新页面
              </button>
              <button
                onClick={this.handleGoHome}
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

    return this.props.children
  }
}

// 视图级 Error Boundary（带视图名称，便于定位）
export function ViewErrorBoundary({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <ErrorBoundary
      onError={(error) => {
        console.error(`[ViewErrorBoundary:${name}]`, error.message)
      }}
    >
      {children}
    </ErrorBoundary>
  )
}
