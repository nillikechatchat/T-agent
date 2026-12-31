'use client'

import { useState, useRef, useCallback } from 'react'
import {
  Card, CardHeader, CardTitle, CardDescription, CardContent,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { toast } from 'sonner'
import {
  RefreshCw, Download, CheckCircle2, AlertCircle, GitCommit,
  ArrowUpCircle, Loader2,
} from 'lucide-react'
import { api, apiFetch } from '@/lib/api'

interface UpdateStatus {
  hasUpdate: boolean
  currentCommit: string
  remoteCommit: string
  currentVersion: string
  remoteVersion: string
  behindCount: number
  aheadCount: number
  recentCommits: Array<{ hash: string; message: string; date: string }>
  error?: string
}

interface UpdateProgress {
  step: 'start' | 'check' | 'pull' | 'install' | 'build' | 'migrate' | 'restart' | 'done' | 'error'
  message: string
  progress: number
  done: boolean
  error?: string
  success?: boolean
  newCommit?: string
  newVersion?: string
}

const STEP_LABELS: Record<string, string> = {
  start: '准备中',
  check: '检查工作区',
  pull: '拉取代码',
  install: '安装依赖',
  migrate: '数据库迁移',
  build: '构建项目',
  restart: '准备重启',
  done: '完成',
  error: '错误',
}

export function SystemUpdateSection() {
  const [checking, setChecking] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // 检查更新
  const handleCheck = useCallback(async () => {
    setChecking(true)
    try {
      const result = await api<UpdateStatus>('/api/system/update/check')
      setStatus(result)
      if (result.hasUpdate) {
        toast.success('发现新版本', {
          description: `远程 v${result.remoteVersion}（${result.remoteCommit}）领先 ${result.behindCount} 个提交`,
        })
      } else if (!result.error) {
        toast.info('已是最新版本', {
          description: `本地 ${result.currentCommit} 与远程一致`,
        })
      } else {
        toast.error('检查更新失败', { description: result.error })
      }
    } catch (e) {
      toast.error('检查更新失败', { description: (e as Error).message })
    } finally {
      setChecking(false)
    }
  }, [])

  // 执行更新（SSE 流式接收进度）
  const handleUpdate = useCallback(async () => {
    if (!status?.hasUpdate) {
      toast.info('当前已是最新版本，无需更新')
      return
    }
    if (!confirm(`确认更新到 v${status.remoteVersion}（${status.remoteCommit}）？\n\n更新期间服务可能短暂不可用，请勿关闭页面。`)) {
      return
    }

    setUpdating(true)
    setProgress({ step: 'start', message: '开始更新流程…', progress: 0, done: false })

    // 中断控制器（虽然 SSE 通常无法中断，保留供后续扩展）
    abortRef.current = new AbortController()

    try {
      const response = await apiFetch('/api/system/update/perform', {
        method: 'POST',
        signal: abortRef.current.signal,
        credentials: 'include',
      })

      if (!response.ok) {
        const err = await response.json().catch(() => ({ error: response.statusText }))
        throw new Error(err.error || `HTTP ${response.status}`)
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error('无法读取更新流')

      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        // 解析 SSE 数据行
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const p: UpdateProgress = JSON.parse(line.slice(6))
            setProgress(p)
            if (p.step === 'done' && p.success !== false) {
              toast.success('更新完成', {
                description: `新版本 ${p.newVersion}（${p.newCommit}）`,
              })
              // 更新本地状态
              setStatus(prev => prev ? {
                ...prev,
                hasUpdate: false,
                currentCommit: p.newCommit || prev.remoteCommit,
                currentVersion: p.newVersion || prev.remoteVersion,
                behindCount: 0,
              } : prev)
            } else if (p.step === 'error') {
              toast.error('更新失败', { description: p.error || p.message })
            }
          } catch {
            // 忽略解析错误
          }
        }
      }
    } catch (e) {
      const msg = (e as Error).name === 'AbortError' ? '更新已取消' : (e as Error).message
      setProgress({
        step: 'error',
        message: msg,
        progress: 0,
        done: true,
        error: msg,
      })
      toast.error('更新失败', { description: msg })
    } finally {
      setUpdating(false)
    }
  }, [status])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-indigo-600 text-white">
            <ArrowUpCircle className="h-3.5 w-3.5" />
          </div>
          在线更新
        </CardTitle>
        <CardDescription className="text-xs">
          从 Git 仓库同步最新代码并自动编译部署
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 当前版本 + 远程版本对比 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <div className="text-[10px] text-muted-foreground">当前版本</div>
            <div className="text-sm font-mono font-medium">
              v{status?.currentVersion || '—'}
            </div>
            <div className="text-[10px] text-muted-foreground font-mono mt-1">
              {status?.currentCommit || '—'}
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <div className="text-[10px] text-muted-foreground">远程版本</div>
            <div className="text-sm font-mono font-medium">
              v{status?.remoteVersion || '—'}
            </div>
            <div className="text-[10px] text-muted-foreground font-mono mt-1">
              {status?.remoteCommit || '—'}
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <div className="text-[10px] text-muted-foreground">状态</div>
            <div className="text-sm font-medium mt-0.5">
              {!status ? (
                <span className="text-muted-foreground">未检查</span>
              ) : status.error ? (
                <Badge variant="destructive" className="text-[10px]">检查失败</Badge>
              ) : status.hasUpdate ? (
                <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 text-[10px]">
                  可更新 · 落后 {status.behindCount} 个提交
                </Badge>
              ) : (
                <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 text-[10px]">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  已是最新
                </Badge>
              )}
            </div>
          </div>
        </div>

        {/* 最近提交列表（仅在检查后且有更新时展示） */}
        {status?.hasUpdate && status.recentCommits.length > 0 && (
          <div className="rounded-lg border border-border/60 bg-muted/20 p-3 max-h-48 overflow-y-auto">
            <div className="text-[10px] text-muted-foreground mb-2 font-medium">
              新增提交（最近 {status.recentCommits.length} 条）
            </div>
            <div className="space-y-1.5">
              {status.recentCommits.map((c) => (
                <div key={c.hash} className="flex items-start gap-2 text-xs">
                  <GitCommit className="h-3 w-3 mt-0.5 text-muted-foreground flex-shrink-0" />
                  <code className="text-[10px] text-muted-foreground font-mono flex-shrink-0">
                    {c.hash}
                  </code>
                  <span className="truncate" title={c.message}>{c.message}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 更新进度（更新中或更新完成后展示） */}
        {progress && (
          <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {progress.step === 'done' && progress.success !== false ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : progress.step === 'error' ? (
                  <AlertCircle className="h-4 w-4 text-red-500" />
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                )}
                <span className="text-xs font-medium">
                  {STEP_LABELS[progress.step] || progress.step}
                </span>
              </div>
              <span className="text-[10px] text-muted-foreground font-mono">
                {progress.progress}%
              </span>
            </div>
            <Progress value={progress.progress} className="h-1.5" />
            <p className="text-[11px] text-muted-foreground">{progress.message}</p>
            {progress.step === 'done' && (
              <div className="text-[11px] text-amber-600 dark:text-amber-400 flex items-start gap-1.5 mt-1">
                <AlertCircle className="h-3 w-3 mt-0.5 flex-shrink-0" />
                <span>更新已应用，请手动重启服务（或通过进程管理器自动重启）以加载新版本。</span>
              </div>
            )}
          </div>
        )}

        {/* 操作按钮 */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCheck}
            disabled={checking || updating}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${checking ? 'animate-spin' : ''}`} />
            {checking ? '检查中…' : '检查更新'}
          </Button>
          <Button
            size="sm"
            onClick={handleUpdate}
            disabled={!status?.hasUpdate || checking || updating}
            className="bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700"
          >
            {updating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                更新中…
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5 mr-1.5" />
                立即更新
              </>
            )}
          </Button>
        </div>

        {/* 错误提示 */}
        {status?.error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-600 dark:text-red-400">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
              <div>
                <div className="font-medium mb-1">检查失败</div>
                <div className="text-[11px] opacity-80">{status.error}</div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
