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

    const performReload = () => {
      if (reloaded) return
      reloaded = true
      try {
        sessionStorage.setItem('__chunk_error_reload', Date.now().toString())
      } catch {}
      // 使用 cache-busting query 参数，避免浏览器/CDN 仍返回缓存的旧 HTML
      const url = new URL(window.location.href)
      url.searchParams.set('__r', Date.now().toString())
      window.location.replace(url.toString())
    }

    const handleError = (event: ErrorEvent) => {
      const message = event.message || (event.error as Error | undefined)?.message || ''
      if (isChunkError(message) && !reloaded) {
        console.warn('[ChunkErrorHandler] 检测到 chunk 加载失败，即将强制刷新', message)
        performReload()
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
        console.warn('[ChunkErrorHandler] 检测到动态导入失败，即将强制刷新', message)
        performReload()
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
