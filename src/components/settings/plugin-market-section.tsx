'use client'

// 插件市场区块：展示官方插件，支持安装/卸载
// 调用 GET /api/plugins 列表，POST /api/plugins 安装/卸载

import { useState, useEffect, useCallback } from 'react'
import {
  Card, CardHeader, CardTitle, CardDescription, CardContent,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  Plug, Loader2, Download, Trash2, RefreshCw, Star, ShieldCheck,
} from 'lucide-react'

// 与 src/lib/plugin-market.ts 中的 PluginMeta 对齐（仅取需要的字段）
type PluginType = 'skill' | 'mcp' | 'tool' | 'template' | 'workflow'

interface PluginMeta {
  id: string
  name: string
  displayName: string
  description: string
  type: PluginType
  version: string
  author: string
  tags: string[]
  official: boolean
  installCount: number
  rating: number
  status: 'available' | 'installed' | 'disabled'
}

const TYPE_LABEL: Record<PluginType, string> = {
  skill: '技能',
  mcp: 'MCP',
  tool: '工具',
  template: '模板',
  workflow: '工作流',
}

const TYPE_COLOR: Record<PluginType, string> = {
  skill: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  mcp: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
  tool: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  template: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
  workflow: 'bg-pink-500/15 text-pink-600 dark:text-pink-400',
}

export function PluginMarketSection() {
  const [plugins, setPlugins] = useState<PluginMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [actionId, setActionId] = useState<string | null>(null)
  // 本地维护已安装状态，避免每次操作后重新拉取
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set())

  const loadPlugins = useCallback(async (silent = false) => {
    if (silent) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }
    try {
      const data = await api<{ plugins: PluginMeta[] }>('/api/plugins')
      setPlugins(data.plugins)
      // status === 'installed' 视为已安装
      setInstalledIds(new Set(data.plugins.filter(p => p.status === 'installed').map(p => p.id)))
    } catch (e) {
      toast.error('加载插件列表失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadPlugins()
  }, [loadPlugins])

  const handleAction = useCallback(async (plugin: PluginMeta, action: 'install' | 'uninstall') => {
    setActionId(plugin.id)
    try {
      const data = await api<{ success: boolean; result: { success: boolean; message: string } }>(
        '/api/plugins',
        {
          method: 'POST',
          body: JSON.stringify({ action, pluginId: plugin.id }),
        }
      )
      // 以 result.success 为准（installPlugin/uninstallPlugin 内部返回）
      const ok = data.result?.success ?? data.success
      const msg = data.result?.message || (ok ? '操作成功' : '操作失败')
      if (ok) {
        setInstalledIds(prev => {
          const next = new Set(prev)
          if (action === 'install') next.add(plugin.id)
          else next.delete(plugin.id)
          return next
        })
        toast.success(msg)
      } else {
        toast.error(msg)
      }
    } catch (e) {
      toast.error(action === 'install' ? '安装失败' : '卸载失败', {
        description: (e as Error).message,
      })
    } finally {
      setActionId(null)
    }
  }, [])

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
              <Plug className="h-3.5 w-3.5" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold">插件市场</CardTitle>
              <CardDescription className="text-xs">
                一键安装官方技能 / MCP / 模板 / 工作流
              </CardDescription>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => loadPlugins(true)}
            disabled={refreshing || loading}
          >
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1', refreshing && 'animate-spin')} />
            刷新
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1, 2, 3].map(i => (
              <Skeleton key={i} className="h-32 rounded-lg" />
            ))}
          </div>
        ) : plugins.length === 0 ? (
          <div className="text-center py-8 text-xs text-muted-foreground">
            暂无可用插件
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {plugins.map(plugin => {
              const installed = installedIds.has(plugin.id)
              const busy = actionId === plugin.id
              return (
                <div
                  key={plugin.id}
                  className="group relative flex flex-col gap-2 rounded-lg border border-border/60 bg-card/60 p-3 transition-colors hover:border-border"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-medium truncate">
                          {plugin.displayName}
                        </span>
                        {plugin.official && (
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <Badge
                          variant="secondary"
                          className={`h-4 px-1.5 text-[10px] font-medium ${TYPE_COLOR[plugin.type]}`}
                        >
                          {TYPE_LABEL[plugin.type]}
                        </Badge>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          v{plugin.version}
                        </span>
                        <span className="flex items-center gap-0.5 text-[10px] text-amber-500">
                          <Star className="h-3 w-3 fill-current" />
                          {plugin.rating.toFixed(1)}
                        </span>
                      </div>
                    </div>
                    {installed && (
                      <Badge variant="outline" className="h-5 shrink-0 text-[10px] text-emerald-600 border-emerald-500/40">
                        已安装
                      </Badge>
                    )}
                  </div>

                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {plugin.description}
                  </p>

                  {plugin.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {plugin.tags.slice(0, 3).map(tag => (
                        <span
                          key={tag}
                          className="text-[10px] text-muted-foreground/80 px-1.5 py-0.5 rounded bg-muted/60"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-auto pt-1 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-muted-foreground">
                      {plugin.installCount > 0 ? `${plugin.installCount} 次安装` : '全新'}
                    </span>
                    {installed ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs"
                        disabled={busy}
                        onClick={() => handleAction(plugin, 'uninstall')}
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5 mr-1" />
                        )}
                        卸载
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={busy}
                        onClick={() => handleAction(plugin, 'install')}
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5 mr-1" />
                        )}
                        安装
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
