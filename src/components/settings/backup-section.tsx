'use client'

import { useState, useCallback, useEffect } from 'react'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'
import { Database, Download, Trash2, RotateCcw, Loader2, AlertTriangle } from 'lucide-react'
import { api } from '@/lib/api'

interface BackupInfo {
  name: string
  size: number
  createdAt: string
  manifest: {
    createdAt: string
    platformVersion: string
    fileCount: number
    totalBytes: number
    directories: string[]
    skipped?: string[]
  } | null
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function BackupSection() {
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [busyName, setBusyName] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await api<{ backups: BackupInfo[] }>('/api/system/backups')
      setBackups(data.backups || [])
    } catch (e) {
      toast.error('加载备份列表失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // 初始加载：在异步回调中更新 state，避免在 effect 体内同步 setState
    let cancelled = false
    api<{ backups: BackupInfo[] }>('/api/system/backups')
      .then((data) => { if (!cancelled) setBackups(data.backups || []) })
      .catch((e: Error) => { if (!cancelled) toast.error('加载备份列表失败', { description: e.message }) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const handleCreate = async () => {
    setCreating(true)
    try {
      const data = await api<{ backup: { name: string; size: number } }>('/api/system/backups', {
        method: 'POST',
      })
      toast.success('备份已创建', { description: `${data.backup.name}（${formatBytes(data.backup.size)}）` })
      await load()
    } catch (e) {
      toast.error('创建备份失败', { description: (e as Error).message })
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (name: string) => {
    if (!confirm(`确认删除备份 ${name}？此操作不可撤销。`)) return
    setBusyName(name)
    try {
      await api(`/api/system/backups/${name}`, { method: 'DELETE' })
      toast.success('备份已删除')
      await load()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    } finally {
      setBusyName(null)
    }
  }

  const handleRestore = async (name: string) => {
    if (!confirm(
      `确认从 ${name} 恢复？\n\n` +
      '当前数据库、工作空间与上传文件会被备份内容覆盖。\n' +
      '系统会先自动生成一份当前状态的快照用于回退。\n' +
      '恢复后需要重启服务。'
    )) return

    setBusyName(name)
    try {
      const data = await api<{ safetyBackup: string; message: string }>(
        `/api/system/backups/${name}/restore`,
        { method: 'POST', body: JSON.stringify({ confirm: true }) }
      )
      toast.success('恢复完成', { description: data.message })
      await load()
    } catch (e) {
      toast.error('恢复失败', { description: (e as Error).message })
    } finally {
      setBusyName(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Database className="h-5 w-5" /> 数据备份与恢复
        </CardTitle>
        <CardDescription>
          备份数据库、智能体工作空间与上传文件。备份文件保存在服务器的 data/backups/ 目录，仅管理员可操作。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <Button onClick={handleCreate} disabled={creating}>
            {creating ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Database className="h-4 w-4 mr-1" />}
            立即备份
          </Button>
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            <RotateCcw className="h-4 w-4 mr-1" /> 刷新
          </Button>
        </div>

        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : backups.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">还没有任何备份</p>
        ) : (
          <div className="space-y-2">
            {backups.map((backup) => (
              <div
                key={backup.name}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/60 p-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{backup.name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{new Date(backup.createdAt).toLocaleString('zh-CN')}</span>
                    <span>·</span>
                    <span>{formatBytes(backup.size)}</span>
                    {backup.manifest && (
                      <>
                        <span>·</span>
                        <span>{backup.manifest.fileCount} 个文件</span>
                        <Badge variant="secondary" className="text-[10px]">
                          {backup.manifest.platformVersion}
                        </Badge>
                      </>
                    )}
                    {backup.manifest?.skipped && backup.manifest.skipped.length > 0 && (
                      <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="h-3 w-3" />
                        {backup.manifest.skipped.length} 个超长路径文件未包含
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="sm" asChild>
                    <a href={`/api/system/backups/${backup.name}`} download>
                      <Download className="h-4 w-4" />
                    </a>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleRestore(backup.name)}
                    disabled={busyName === backup.name}
                    title="从此备份恢复"
                  >
                    {busyName === backup.name
                      ? <Loader2 className="h-4 w-4 animate-spin" />
                      : <RotateCcw className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleDelete(backup.name)}
                    disabled={busyName === backup.name}
                    title="删除备份"
                    className="text-rose-600 hover:text-rose-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
