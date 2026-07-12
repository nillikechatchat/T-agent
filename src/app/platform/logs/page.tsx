'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollText, Clock, AlertCircle, Info, AlertTriangle, Bug, RefreshCw } from 'lucide-react'

interface LogEntry {
  id: string
  timestamp: string
  level: 'info' | 'warn' | 'error' | 'debug'
  source: string
  message: string
}

const LEVEL_CONFIG = {
  info: { label: 'INFO', className: 'bg-blue-500/10 text-blue-500 border-blue-500/20' },
  warn: { label: 'WARN', className: 'bg-amber-500/10 text-amber-500 border-amber-500/20' },
  error: { label: 'ERROR', className: 'bg-rose-500/10 text-rose-500 border-rose-500/20' },
  debug: { label: 'DEBUG', className: 'bg-muted text-muted-foreground border-border' },
}

const LEVEL_ICON = {
  info: Info,
  warn: AlertTriangle,
  error: AlertCircle,
  debug: Bug,
}

const MOCK_LOGS: LogEntry[] = [
  { id: 'log-1', timestamp: '2026-07-12 12:30:00', level: 'info', source: 'hermes', message: 'Agent "research-assistant" started chat session #124' },
  { id: 'log-2', timestamp: '2026-07-12 12:28:45', level: 'warn', source: 'llm', message: 'Rate limit approaching: 18/20 requests this minute' },
  { id: 'log-3', timestamp: '2026-07-12 12:27:30', level: 'info', source: 'workspace', message: 'File "analysis_report.md" saved to agent workspace' },
  { id: 'log-4', timestamp: '2026-07-12 12:25:00', level: 'error', source: 'mcp', message: 'Tool "web_search" execution timeout after 30s' },
  { id: 'log-5', timestamp: '2026-07-12 12:20:00', level: 'info', source: 'hermes', message: 'Agent "coder-agent" completed task #456' },
  { id: 'log-6', timestamp: '2026-07-12 12:15:30', level: 'debug', source: 'pi-agent', message: 'Personality optimization: fitness score 72 -> 85' },
  { id: 'log-7', timestamp: '2026-07-12 12:10:00', level: 'info', source: 'knowledge', message: 'KB "company-docs" indexed 15 new documents' },
  { id: 'log-8', timestamp: '2026-07-12 12:05:00', level: 'warn', source: 'database', message: 'Connection pool usage above 80% threshold' },
]

export default function PlatformLogsPage() {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<string>('all')

  const fetchLogs = async () => {
    setLoading(true)
    try {
      const data = await api<LogEntry[]>('/api/notifications?type=system')
      if (data && data.length > 0) {
        setLogs(data)
      } else {
        setLogs(MOCK_LOGS)
      }
    } catch {
      setLogs(MOCK_LOGS)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchLogs() }, [])

  const filtered = filter === 'all' ? logs : logs.filter((l) => l.level === filter)

  if (loading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ScrollText className="h-5 w-5" /> 系统日志
            </CardTitle>
            <CardDescription>查看平台运行日志和事件记录</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1" onClick={fetchLogs}>
              <RefreshCw className="h-3.5 w-3.5" /> 刷新
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex gap-1.5 mb-3">
            {[
              { key: 'all', label: '全部' },
              { key: 'info', label: 'INFO' },
              { key: 'warn', label: 'WARN' },
              { key: 'error', label: 'ERROR' },
              { key: 'debug', label: 'DEBUG' },
            ].map(({ key, label }) => (
              <Button
                key={key}
                variant={filter === key ? 'default' : 'outline'}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>
          <ScrollArea className="h-[500px]">
            <div className="space-y-2">
              {filtered.length === 0 ? (
                <p className="text-sm text-muted-foreground py-8 text-center">没有匹配的日志记录</p>
              ) : (
                filtered.map((log) => {
                  const config = LEVEL_CONFIG[log.level]
                  const Icon = LEVEL_ICON[log.level]
                  return (
                    <div
                      key={log.id}
                      className={cn('flex items-start gap-3 rounded-lg border p-3', config.className)}
                    >
                      <Icon className="h-4 w-4 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className={cn('h-4 text-[10px] px-1.5', config.className)}>
                            {config.label}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground font-mono">{log.source}</span>
                          <span className="text-[10px] text-muted-foreground ml-auto flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {log.timestamp}
                          </span>
                        </div>
                        <p className="text-xs mt-1">{log.message}</p>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </ScrollArea>
        </CardContent>
      </Card>
    </div>
  )
}
