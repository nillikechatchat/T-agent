'use client'

import { useEffect } from 'react'

// ====================================================
// Chunk 加载失败兜底：新版本部署后旧客户端可能请求已删除的 chunk，
// 监听到这类错误后自动刷新一次，让用户加载最新构建。
// ====================================================

const CHUNK_ERROR_PATTERNS = [
  'Failed to load chunk',
  'Loading chunk',
  'Loading CSS chunk',
  'Failed to fetch dynamically imported module',
]

function isChunkError(message: string): boolean {
  return CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern))
}

export function ChunkErrorHandler() {
  useEffect(() => {
    let reloaded = false

    const handleError = (event: ErrorEvent) => {
      const message = event.message || (event.error as Error | undefined)?.message || ''
      if (isChunkError(message) && !reloaded) {
        reloaded = true
        console.warn('[ChunkErrorHandler] 检测到 chunk 加载失败，即将刷新页面', message)
        // 给其它上报/降级逻辑留出时间
        setTimeout(() => {
          window.location.reload()
        }, 500)
      }
    }

    const handleRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason
      const message = typeof reason === 'string'
        ? reason
        : reason instanceof Error
          ? reason.message
          : String(reason)
      if (isChunkError(message) && !reloaded) {
        reloaded = true
        console.warn('[ChunkErrorHandler] 检测到动态导入失败，即将刷新页面', message)
        setTimeout(() => {
          window.location.reload()
        }, 500)
      }
    }

    window.addEventListener('error', handleError)
    window.addEventListener('unhandledrejection', handleRejection)
    return () => {
      window.removeEventListener('error', handleError)
      window.removeEventListener('unhandledrejection', handleRejection)
    }
  }, [])

  return null
}
