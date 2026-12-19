'use client'

// 运行时管理面板：展示所有 CLI 运行时的安装状态、版本、测试调用
// 用于排查 "AtomCode 运行时调用失败" 等问题

import { useState, useEffect, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useCurrentUserRole } from '@/lib/use-current-user-role'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  Terminal,
  RefreshCw,
  Play,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Copy,
  Loader2,
  Clock,
  Tag,
  Activity,
} from 'lucide-react'

// 运行时信息（与后端 RuntimeInfo 对齐）
interface RuntimeInfo {
  id: string
  label: string
  description: string
  icon: string
  available: boolean
  version?: string
  installHint?: string
  docsUrl?: string
  cliCommand?: string
  cliArgs?: string[]
  capabilities: string[]
  lastCheckedAt?: number
  status?: 'stable' | 'development'
  help?: { command: string; args: string[]; description: string }
}

interface TestResult {
  ok: boolean
  content: string
  durationMs: number
  stderr?: string
}

// 图标映射（避免动态 import）
const ICON_MAP: Record<string, string> = {
  Cpu: '🖥️',
  Crown: '👑',
  Network: '🌐',
  Search: '🔍',
  Sparkles: '✨',
  Code2: '⌨️',
}

export function RuntimesSection() {
  const role = useCurrentUserRole()
  const isAdmin = role === 'admin'
  const [runtimes, setRuntimes] = useState<RuntimeInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({})

  const load = useCallback(async (force = false) => {
    if (force) setRefreshing(true)
    else setLoading(true)
    try {
      const data = await api<{ runtimes: RuntimeInfo[] }>(`/api/runtimes${force ? '?force=1' : ''}`)
      setRuntimes(data.runtimes)
    } catch (e) {
      toast.error('加载运行时列表失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleTest = async (rt: RuntimeInfo) => {
    setTestingId(rt.id)
    try {
      const result = await api<TestResult>('/api/runtimes', {
        method: 'POST',
        body: JSON.stringify({ type: rt.id }),
      })
      setTestResults((prev) => ({ ...prev, [rt.id]: result }))
      if (result.ok) {
        toast.success(`${rt.label} 测试成功`, {
          description: `耗时 ${result.durationMs}ms`,
        })
      } else {
        toast.error(`${rt.label} 测试失败`, {
          description: result.content.slice(0, 200),
        })
      }
    } catch (e) {
      toast.error(`${rt.label} 测试请求失败`, { description: (e as Error).message })
    } finally {
      setTestingId(null)
    }
  }

  const handleCopyInstall = async (rt: RuntimeInfo) => {
    if (!rt.installHint) return
    try {
      await navigator.clipboard.writeText(rt.installHint)
      toast.success(`已复制 ${rt.label} 安装命令`)
    } catch {
      toast.error('复制失败')
    }
  }

  const handleCopyTestCmd = async (rt: RuntimeInfo) => {
    if (!rt.help) return
    const cmd = `${rt.help.command} ${rt.help.args.join(' ')}`
    try {
      await navigator.clipboard.writeText(cmd)
      toast.success(`已复制 ${rt.label} 测试命令`)
    } catch {
      toast.error('复制失败')
    }
  }

  const availableCount = runtimes.filter((r) => r.available).length
  const cliRuntimes = runtimes.filter((r) => r.id !== 'built-in')

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-violet-500/15 text-violet-600 dark:text-violet-400">
                <Terminal className="h-3.5 w-3.5" />
              </div>
              运行时管理
              <Badge variant="outline" className="font-mono text-[10px]">
                {availableCount}/{runtimes.length} 可用
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              查看运行时（Hermes SDK 内置 / OpenClaw/Kimi/MiniMax/MiMo/AtomCode 开发中）的安装状态、版本，并测试调用
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => load(true)}
            disabled={refreshing}
            className="h-7 gap-1.5 text-xs"
          >
            {refreshing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            刷新
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        ) : (
          cliRuntimes.map((rt) => {
            const result = testResults[rt.id]
            const isTesting = testingId === rt.id
            return (
              <div
                key={rt.id}
                className={cn(
                  'rounded-lg border p-3 transition-colors',
                  rt.available
                    ? 'border-emerald-500/30 bg-emerald-500/[0.03] dark:bg-emerald-500/[0.05]'
                    : 'border-amber-500/30 bg-amber-500/[0.03] dark:bg-amber-500/[0.05]'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="text-lg leading-none mt-0.5">{ICON_MAP[rt.icon] || '⚙️'}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm">{rt.label}</span>
                        {/* 状态标签：稳定 / 开发中 */}
                        {rt.status === 'stable' ? (
                          <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 text-[10px] gap-1">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            稳定
                          </Badge>
                        ) : rt.status === 'development' ? (
                          <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 text-[10px] gap-1">
                            <Clock className="h-2.5 w-2.5" />
                            开发中
                          </Badge>
                        ) : null}
                        {/* Hermes SDK 内置标识；其他显示已安装/未安装 */}
                        {rt.id === 'hermes' ? (
                          <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 text-[10px] gap-1">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            SDK 内置
                          </Badge>
                        ) : rt.available ? (
                          <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 text-[10px] gap-1">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            已安装
                          </Badge>
                        ) : (
                          <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 text-[10px] gap-1">
                            <XCircle className="h-2.5 w-2.5" />
                            未安装
                          </Badge>
                        )}
                        {rt.version && (
                          <Badge variant="outline" className="font-mono text-[10px] gap-1">
                            <Tag className="h-2.5 w-2.5" />
                            {rt.version}
                          </Badge>
                        )}
                        {/* Hermes 不显示 CLI 命令（SDK 内置），其他保留 */}
                        {rt.id !== 'hermes' && rt.cliCommand && (
                          <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                            $ {rt.cliCommand}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">
                        {rt.description}
                      </p>

                      {/* 能力标签 */}
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {rt.capabilities.slice(0, 5).map((cap) => (
                          <span
                            key={cap}
                            className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono"
                          >
                            {cap}
                          </span>
                        ))}
                        {rt.capabilities.length > 5 && (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground cursor-help">
                                  +{rt.capabilities.length - 5}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>
                                <div className="flex flex-wrap gap-1 max-w-[200px]">
                                  {rt.capabilities.slice(5).map((c) => (
                                    <span key={c} className="text-[10px] font-mono">{c}</span>
                                  ))}
                                </div>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </div>

                      {/* 安装命令 / 文档链接 */}
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        {rt.installHint && (
                          <button
                            onClick={() => handleCopyInstall(rt)}
                            className="text-[10px] font-mono px-2 py-1 rounded bg-muted/60 hover:bg-muted text-muted-foreground transition-colors flex items-center gap-1 max-w-full"
                            title="点击复制安装命令"
                          >
                            <Copy className="h-2.5 w-2.5 flex-shrink-0" />
                            <span className="truncate max-w-[280px]">{rt.installHint}</span>
                          </button>
                        )}
                        {rt.docsUrl && (
                          <a
                            href={rt.docsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] text-violet-600 dark:text-violet-400 hover:underline flex items-center gap-0.5"
                          >
                            <ExternalLink className="h-2.5 w-2.5" />
                            文档
                          </a>
                        )}
                      </div>

                      {/* 测试结果 */}
                      {result && (
                        <div
                          className={cn(
                            'mt-2 rounded p-2 text-[10px] font-mono border',
                            result.ok
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                              : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                          )}
                        >
                          <div className="flex items-center gap-2 mb-1">
                            {result.ok ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <XCircle className="h-3 w-3" />
                            )}
                            <span>{result.ok ? '测试通过' : '测试失败'}</span>
                            <span className="flex items-center gap-1 text-muted-foreground">
                              <Clock className="h-2.5 w-2.5" />
                              {result.durationMs}ms
                            </span>
                          </div>
                          <pre className="whitespace-pre-wrap break-all max-h-32 overflow-y-auto leading-relaxed">
                            {result.content.slice(0, 800)}
                          </pre>
                          {result.stderr && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-muted-foreground">stderr</summary>
                              <pre className="whitespace-pre-wrap break-all max-h-24 overflow-y-auto mt-1 opacity-70">
                                {result.stderr.slice(0, 600)}
                              </pre>
                            </details>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5 flex-shrink-0">
                    {isAdmin && (
                      <Button
                        size="sm"
                        variant={rt.available ? 'default' : 'outline'}
                        onClick={() => handleTest(rt)}
                        disabled={!rt.available || isTesting}
                        className="h-7 gap-1.5 text-xs"
                      >
                        {isTesting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                        测试
                      </Button>
                    )}
                    {rt.help && (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleCopyTestCmd(rt)}
                              className="h-7 gap-1 text-xs"
                            >
                              <Activity className="h-3 w-3" />
                              命令
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="left" className="max-w-[320px]">
                            <div className="font-mono text-[10px]">
                              <div className="text-muted-foreground mb-1">{rt.help.description}</div>
                              <div className="break-all">
                                {rt.help.command} {rt.help.args.join(' ')}
                              </div>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}

        {/* 底部提示 */}
        <div className="text-[10px] text-muted-foreground bg-muted/40 rounded p-2 flex items-start gap-2">
          <Terminal className="h-3 w-3 mt-0.5 flex-shrink-0" />
          <div>
            <strong>排查思路：</strong>若某运行时调用失败，先在此页确认"已安装"状态；点击"测试"执行 ping 调用查看具体错误；
            参考<a href="https://atomcode.atomgit.com/docs/basic-usage.html" target="_blank" rel="noopener noreferrer" className="text-violet-600 dark:text-violet-400 hover:underline mx-1">AtomCode CLI 文档</a>
            确认参数格式（如 <code className="font-mono bg-muted px-1 rounded">--prompt-file PATH</code> 支持长文本，与 <code className="font-mono bg-muted px-1 rounded">-p</code> 互斥）。
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
