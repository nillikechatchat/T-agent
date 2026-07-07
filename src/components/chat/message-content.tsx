'use client'

// 消息内容渲染：支持 Markdown 排版 + a2ui 富 UI 卡片 + think 思考折叠 + 信息图渲染

import { useMemo, useState, useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { PrismLight as SyntaxHighlighter } from 'react-syntax-highlighter'
import oneDark from 'react-syntax-highlighter/dist/cjs/styles/prism/one-dark'
import tsx from 'react-syntax-highlighter/dist/cjs/languages/prism/tsx'
import typescript from 'react-syntax-highlighter/dist/cjs/languages/prism/typescript'
import javascript from 'react-syntax-highlighter/dist/cjs/languages/prism/javascript'
import python from 'react-syntax-highlighter/dist/cjs/languages/prism/python'
import bash from 'react-syntax-highlighter/dist/cjs/languages/prism/bash'
import json from 'react-syntax-highlighter/dist/cjs/languages/prism/json'
import yaml from 'react-syntax-highlighter/dist/cjs/languages/prism/yaml'
import sql from 'react-syntax-highlighter/dist/cjs/languages/prism/sql'
import go from 'react-syntax-highlighter/dist/cjs/languages/prism/go'
import rust from 'react-syntax-highlighter/dist/cjs/languages/prism/rust'
import java from 'react-syntax-highlighter/dist/cjs/languages/prism/java'
import cpp from 'react-syntax-highlighter/dist/cjs/languages/prism/cpp'
import css from 'react-syntax-highlighter/dist/cjs/languages/prism/css'
import html from 'react-syntax-highlighter/dist/cjs/languages/prism/markup'

SyntaxHighlighter.registerLanguage('tsx', tsx)
SyntaxHighlighter.registerLanguage('typescript', typescript)
SyntaxHighlighter.registerLanguage('javascript', javascript)
SyntaxHighlighter.registerLanguage('python', python)
SyntaxHighlighter.registerLanguage('bash', bash)
SyntaxHighlighter.registerLanguage('json', json)
SyntaxHighlighter.registerLanguage('yaml', yaml)
SyntaxHighlighter.registerLanguage('sql', sql)
SyntaxHighlighter.registerLanguage('go', go)
SyntaxHighlighter.registerLanguage('rust', rust)
SyntaxHighlighter.registerLanguage('java', java)
SyntaxHighlighter.registerLanguage('cpp', cpp)
SyntaxHighlighter.registerLanguage('css', css)
SyntaxHighlighter.registerLanguage('html', html)
SyntaxHighlighter.registerLanguage('jsx', javascript)
SyntaxHighlighter.registerLanguage('ts', typescript)
SyntaxHighlighter.registerLanguage('js', javascript)
SyntaxHighlighter.registerLanguage('py', python)
SyntaxHighlighter.registerLanguage('sh', bash)
SyntaxHighlighter.registerLanguage('yml', yaml)
SyntaxHighlighter.registerLanguage('shell', bash)
import { cn } from '@/lib/utils'
import {
  Bot,
  CheckCircle2,
  AlertTriangle,
  Info,
  ListTodo,
  TrendingUp,
  Calendar,
  ChevronDown,
  ChevronRight,
  Brain,
  Loader2,
  Wrench,
  Check,
  X,
} from 'lucide-react'

// a2ui 卡片类型
interface A2UICard {
  type: 'info' | 'success' | 'warning' | 'error' | 'task' | 'stat' | 'timeline' | 'agent'
  title?: string
  content?: string
  items?: string[]
  stats?: Array<{ label: string; value: string; trend?: 'up' | 'down' }>
  agents?: Array<{ name: string; role: string; status?: string }>
  steps?: Array<{ label: string; time?: string; done?: boolean }>
}

const CARD_STYLES = {
  info: { icon: Info, color: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500/10', border: 'border-cyan-500/30' },
  success: { icon: CheckCircle2, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30' },
  warning: { icon: AlertTriangle, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/30' },
  error: { icon: AlertTriangle, color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500/30' },
  task: { icon: ListTodo, color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10', border: 'border-violet-500/30' },
  stat: { icon: TrendingUp, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30' },
  timeline: { icon: Calendar, color: 'text-teal-600 dark:text-teal-400', bg: 'bg-teal-500/10', border: 'border-teal-500/30' },
  agent: { icon: Bot, color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500/30' },
} as const

function A2UICardView({ card }: { card: A2UICard }) {
  const style = CARD_STYLES[card.type] || CARD_STYLES.info
  const Icon = style.icon

  return (
    <div className={cn('my-2 rounded-lg border p-3 stagger-in', style.border, style.bg)}>
      {card.title && (
        <div className="flex items-center gap-1.5 mb-1.5">
          <Icon className={cn('h-3.5 w-3.5', style.color)} />
          <span className="text-xs font-semibold">{card.title}</span>
        </div>
      )}
      {card.content && (
        <p className="text-[11px] text-muted-foreground mb-1.5">{card.content}</p>
      )}
      {card.items && card.items.length > 0 && (
        <ul className="space-y-0.5">
          {card.items.map((item, i) => (
            <li key={i} className="flex items-start gap-1.5 text-[11px]">
              <span className={cn('mt-0.5 shrink-0', style.color)}>•</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
      {card.stats && card.stats.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
          {card.stats.map((s, i) => (
            <div key={i} className="rounded-md border border-border bg-background/50 p-2 text-center">
              <div className={cn('text-sm font-bold tabular-nums', style.color)}>{s.value}</div>
              <div className="text-[9px] text-muted-foreground">{s.label}</div>
              {s.trend && (
                <span className={cn('text-[9px]', s.trend === 'up' ? 'text-emerald-500' : 'text-rose-500')}>
                  {s.trend === 'up' ? '↑' : '↓'}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {card.agents && card.agents.length > 0 && (
        <div className="space-y-1 mt-1.5">
          {card.agents.map((a, i) => (
            <div key={i} className="flex items-center gap-2 rounded-md border border-border bg-background/50 px-2 py-1">
              <div className={cn('flex h-5 w-5 items-center justify-center rounded', style.bg)}>
                <Bot className={cn('h-3 w-3', style.color)} />
              </div>
              <span className="text-[11px] font-medium">{a.name}</span>
              <span className="text-[10px] text-muted-foreground">· {a.role}</span>
              {a.status && (
                <span className={cn('ml-auto text-[9px] px-1.5 rounded-full', a.status === '完成' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400')}>
                  {a.status}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {card.steps && card.steps.length > 0 && (
        <div className="space-y-1 mt-1.5">
          {card.steps.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className={cn(
                'flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold',
                s.done ? 'bg-emerald-500 text-white' : 'bg-muted text-muted-foreground'
              )}>
                {s.done ? '✓' : i + 1}
              </span>
              <span className={cn('text-[11px]', s.done && 'line-through text-muted-foreground')}>{s.label}</span>
              {s.time && <span className="text-[9px] text-muted-foreground ml-auto">{s.time}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// 解析 a2ui 代码块
function parseA2UI(jsonStr: string): A2UICard | null {
  try {
    const parsed = JSON.parse(jsonStr)
    if (parsed && typeof parsed === 'object' && parsed.type) {
      return parsed as A2UICard
    }
  } catch {}
  return null
}

// ====================================================
// 工具调用折叠组件
// ====================================================
interface ToolCallItem {
  tool: string
  args: Record<string, unknown>
  result?: unknown
  callId?: string
}

// 判断工具调用结果是否为失败
function isFailedResult(result: unknown): boolean {
  if (result == null) return false
  if (typeof result === 'string') {
    return /error|failed|exception/i.test(result)
  }
  if (typeof result === 'object') {
    const r = result as Record<string, unknown>
    return r.error !== undefined || r.status === 'error' || r.ok === false
  }
  return false
}

// 工具调用状态类型
type ToolStatus = { type: 'pending' | 'success' | 'failed'; icon: 'spinner' | 'success' | 'failed' }

// 获取单个工具调用的状态
function getToolStatus(toolCall: ToolCallItem): ToolStatus {
  if (toolCall.result === undefined) {
    return { type: 'pending', icon: 'spinner' }
  }
  if (isFailedResult(toolCall.result)) {
    return { type: 'failed', icon: 'failed' }
  }
  return { type: 'success', icon: 'success' }
}

// 获取参数摘要（优先取主要参数的值，截断显示）
function getArgsSummary(args: Record<string, unknown>): string {
  const mainKeys = ['query', 'code', 'command', 'path', 'url', 'file', 'name', 'input', 'content']
  for (const key of mainKeys) {
    if (key in args && typeof args[key] === 'string') {
      const val = args[key] as string
      return val.length > 40 ? val.slice(0, 40) + '…' : val
    }
  }
  // 其次取第一个字符串参数
  for (const [, val] of Object.entries(args)) {
    if (typeof val === 'string') {
      return val.length > 40 ? val.slice(0, 40) + '…' : val
    }
  }
  // 否则显示参数键列表
  const keys = Object.keys(args)
  return keys.length > 0 ? `{${keys.join(', ')}}` : ''
}

// 单个工具调用行（可展开查看完整参数与结果）
function ToolCallRow({ toolCall }: { toolCall: ToolCallItem }) {
  const [expanded, setExpanded] = useState(false)
  const status = getToolStatus(toolCall)
  const summary = getArgsSummary(toolCall.args)

  return (
    <div className="rounded border border-border/40 bg-background/30">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-left hover:bg-muted/40 transition-colors"
      >
        {status.icon === 'spinner' ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-500" />
        ) : status.icon === 'success' ? (
          <Check className="h-3 w-3 shrink-0 text-emerald-500" />
        ) : (
          <X className="h-3 w-3 shrink-0 text-rose-500" />
        )}
        <span className="text-[11px] font-mono font-semibold text-foreground/90 shrink-0">
          {toolCall.tool}
        </span>
        {summary && (
          <span className="text-[10px] text-muted-foreground truncate flex-1 min-w-0 font-mono">
            {summary}
          </span>
        )}
        <ChevronRight className={cn(
          'h-3 w-3 text-muted-foreground transition-transform shrink-0',
          expanded && 'rotate-90'
        )} />
      </button>
      {/* 折叠/展开高度过渡 */}
      <div className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out',
        expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      )}>
        <div className="overflow-hidden">
          <div className="px-2 py-1 space-y-1 border-t border-border/40">
            {Object.keys(toolCall.args).length > 0 && (
              <div className="text-[10px] font-mono">
                <div className="text-muted-foreground">参数</div>
                <pre className="mt-0.5 whitespace-pre-wrap break-all text-foreground/70">
                  {JSON.stringify(toolCall.args, null, 2)}
                </pre>
              </div>
            )}
            {toolCall.result !== undefined && (
              <div className="text-[10px] font-mono">
                <div className="text-muted-foreground">结果</div>
                <pre className={cn(
                  'mt-0.5 whitespace-pre-wrap break-all',
                  status.type === 'failed'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                )}>
                  {typeof toolCall.result === 'string'
                    ? toolCall.result
                    : JSON.stringify(toolCall.result, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// 工具调用折叠块（内联时间轴模式，对标 Trae / DeepSeek）
function ToolCallBlock({ toolCalls }: { toolCalls: ToolCallItem[] }) {
  const [collapsed, setCollapsed] = useState(true)

  if (!toolCalls || toolCalls.length === 0) return null

  // 统计工具调用状态
  const total = toolCalls.length
  const completed = toolCalls.filter(tc => tc.result !== undefined).length
  const failed = toolCalls.filter(tc => isFailedResult(tc.result)).length
  const pending = total - completed

  // 标题行总体状态文案与颜色
  const summaryText = pending > 0
    ? `${completed}/${total} 进行中`
    : failed > 0
      ? `${completed - failed}/${total} 完成`
      : `${total} 完成`

  const summaryColor = pending > 0
    ? 'text-amber-600 dark:text-amber-400'
    : failed > 0
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-emerald-600 dark:text-emerald-400'

  return (
    <div className="mb-2 rounded-lg border border-amber-500/20 bg-amber-500/5 overflow-hidden">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left hover:bg-amber-500/10 transition-colors"
      >
        <Wrench className="h-3 w-3 text-amber-500 shrink-0" />
        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
          工具调用（{total}）
        </span>
        <span className={cn('text-[10px] ml-1', summaryColor)}>
          {summaryText}
        </span>
        <ChevronDown className={cn(
          'h-3 w-3 text-muted-foreground transition-transform ml-auto',
          collapsed && '-rotate-90'
        )} />
      </button>
      {/* 折叠/展开高度过渡 */}
      <div className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out',
        collapsed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'
      )}>
        <div className="overflow-hidden">
          <div className="px-2.5 pb-2 pt-0.5 space-y-1">
            {toolCalls.map((tc, i) => (
              <ToolCallRow key={i} toolCall={tc} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 思考过程折叠组件
// ====================================================
function ThinkingBlock({ thinking, isStreaming }: { thinking: string; isStreaming?: boolean }) {
  const [collapsed, setCollapsed] = useState(false)
  const [wasStreaming, setWasStreaming] = useState(isStreaming)
  const startTimeRef = useRef<number | null>(null)
  const [duration, setDuration] = useState<number | null>(null)

  // 记录思考开始时间（thinking 首次有内容时）
  useEffect(() => {
    if (thinking && startTimeRef.current === null) {
      startTimeRef.current = Date.now()
    }
  }, [thinking])

  // 流式输出完成后自动折叠并计算思考用时
  useEffect(() => {
    if (wasStreaming && !isStreaming) {
      setCollapsed(true)
      if (startTimeRef.current !== null) {
        setDuration(Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000)))
      }
    }
    setWasStreaming(isStreaming)
  }, [isStreaming, wasStreaming])

  if (!thinking || thinking.trim() === '') return null

  // 标题文案：流式中显示"思考中…"，结束后显示"已深度思考 · Xs"
  const titleText = isStreaming
    ? '思考中…'
    : duration !== null
      ? `已深度思考 · ${duration}s`
      : '已深度思考'

  return (
    <div className="mb-2 rounded-lg border border-violet-500/20 bg-violet-500/5 overflow-hidden">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left hover:bg-violet-500/10 transition-colors"
      >
        {isStreaming ? (
          <Loader2 className="h-3 w-3 text-violet-500 animate-spin shrink-0" />
        ) : (
          <Brain className="h-3 w-3 text-violet-500 shrink-0" />
        )}
        <span className="text-[11px] font-medium text-violet-600 dark:text-violet-400">
          {titleText}
        </span>
        <ChevronDown className={cn(
          'h-3 w-3 text-muted-foreground transition-transform ml-auto',
          collapsed && '-rotate-90'
        )} />
      </button>
      {/* 折叠/展开高度过渡 */}
      <div className={cn(
        'grid transition-[grid-template-rows] duration-200 ease-out',
        collapsed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'
      )}>
        <div className="overflow-hidden">
          <div className="px-2.5 pb-2 pt-0.5">
            <div className="text-[11px] text-muted-foreground/70 italic leading-relaxed whitespace-pre-wrap font-mono">
              {thinking}
              {/* 流式输出时的打字光标 */}
              {isStreaming && <span className="typing-cursor" />}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 信息图渲染组件（Mermaid 风格的简易图表）
// ====================================================
function ChartRenderer({ code, language }: { code: string; language: string }) {
  // 解析简易图表语法：```chart\n{ type: "bar", ... }\n```
  try {
    const data = JSON.parse(code)
    if (data.type === 'bar' && Array.isArray(data.data)) {
      const maxVal = Math.max(...data.data.map((d: { value: number }) => d.value), 1)
      return (
        <div className="my-2 rounded-lg border border-border bg-background/50 p-3">
          {data.title && <div className="text-xs font-semibold mb-2">{data.title}</div>}
          <div className="space-y-1.5">
            {data.data.map((d: { label: string; value: number }, i: number) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-[10px] text-muted-foreground w-20 shrink-0 truncate">{d.label}</span>
                <div className="flex-1 h-4 bg-muted/50 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all"
                    style={{ width: `${(d.value / maxVal) * 100}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono tabular-nums w-10 text-right">{d.value}</span>
              </div>
            ))}
          </div>
        </div>
      )
    }
    if (data.type === 'pie' && Array.isArray(data.data)) {
      const total = data.data.reduce((s: number, d: { value: number }) => s + d.value, 0) || 1
      const colors = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899']
      let acc = 0
      return (
        <div className="my-2 rounded-lg border border-border bg-background/50 p-3">
          {data.title && <div className="text-xs font-semibold mb-2">{data.title}</div>}
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 36 36" className="w-20 h-20 shrink-0">
              {data.data.map((d: { label: string; value: number }, i: number) => {
                const pct = d.value / total
                const dashArray = `${pct * 100} ${100 - pct * 100}`
                const dashOffset = -acc * 100
                acc += pct
                return (
                  <circle
                    key={i}
                    cx="18" cy="18" r="15.915"
                    fill="none"
                    stroke={colors[i % colors.length]}
                    strokeWidth="3"
                    strokeDasharray={dashArray}
                    strokeDashoffset={dashOffset}
                    transform="rotate(-90 18 18)"
                  />
                )
              })}
            </svg>
            <div className="space-y-1">
              {data.data.map((d: { label: string; value: number }, i: number) => (
                <div key={i} className="flex items-center gap-1.5 text-[10px]">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colors[i % colors.length] }} />
                  <span className="text-muted-foreground">{d.label}</span>
                  <span className="font-mono">{d.value} ({Math.round(d.value / total * 100)}%)</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )
    }
    if (data.type === 'line' && Array.isArray(data.data)) {
      const maxVal = Math.max(...data.data.map((d: { value: number }) => d.value), 1)
      const points = data.data.map((d: { value: number }, i: number) =>
        `${(i / (data.data.length - 1)) * 100},${100 - (d.value / maxVal) * 90}`
      ).join(' ')
      return (
        <div className="my-2 rounded-lg border border-border bg-background/50 p-3">
          {data.title && <div className="text-xs font-semibold mb-2">{data.title}</div>}
          <svg viewBox="0 0 100 100" className="w-full h-24" preserveAspectRatio="none">
            <polyline
              points={points}
              fill="none"
              stroke="#10b981"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div className="flex justify-between mt-1">
            {data.data.map((d: { label: string }, i: number) => (
              <span key={i} className="text-[9px] text-muted-foreground">{d.label}</span>
            ))}
          </div>
        </div>
      )
    }
  } catch {}
  // 解析失败，回退为代码块
  return (
    <SyntaxHighlighter
      style={oneDark as Record<string, React.CSSProperties>}
      language={language}
      PreTag="div"
      customStyle={{ margin: '8px 0', borderRadius: '8px', fontSize: '11px', maxWidth: '100%', overflow: 'auto' }}
    >
      {code}
    </SyntaxHighlighter>
  )
}

// ====================================================
// 主组件
// ----------------------------------------------------
// 性能优化（编程之禅·简洁 / 系统之美·单一职责）：
//   流式期间（isStreaming && content 非空）走"纯文本快速通道"，
//   只做 whitespace-pre-wrap 文本追加，跳过 a2ui 正则解析 +
//   ReactMarkdown + SyntaxHighlighter 的重算。
//   流式结束后（isStreaming 变 false）一次性渲染完整 Markdown。
//   一条 2000 token 的回复，原本要跑 2000 次全量 Markdown 解析，
//   现在只跑 1 次。
// ====================================================

// 启发式判断：content 是否包含 Markdown 结构标记。
// 流式中只要没出现结构标记，就走纯文本快速通道；
// 一旦出现（代码块/列表/标题/表格等），切到完整渲染保留格式。
function hasMarkdownStructure(text: string): boolean {
  // 代码块开头 / 有序列表 / 无序列表 / 标题 / 表格 / 引用 / 水平线
  return /(^|\n)(```|>\s|\s*[-*+]\s|\s*\d+\.\s|#{1,6}\s|\|)|```$/.test(text)
}

export function MessageContent({
  content,
  thinking,
  isStreaming,
  toolCalls,
  truncated,
}: {
  content: string
  thinking?: string
  isStreaming?: boolean
  toolCalls?: Array<{ tool: string; args: Record<string, unknown>; result?: unknown }>
  truncated?: boolean
}) {
  // 流式快速通道：流式中且 content 尚未出现 Markdown 结构标记时，
  // 跳过 segments useMemo 与 ReactMarkdown 重算，直接渲染纯文本。
  const useFastPath = !!(isStreaming && content && !hasMarkdownStructure(content))

  // 预处理：提取 a2ui 代码块，分割为 Markdown 段落和 a2ui 卡片
  // 快速通道下 content 不变也不走这段，useMemo 自动跳过重算
  const segments = useMemo(() => {
    const parts: Array<{ type: 'markdown' | 'a2ui'; content: string; card?: A2UICard }> = []
    const regex = /```a2ui\n([\s\S]*?)```/g
    let lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = regex.exec(content)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ type: 'markdown', content: content.slice(lastIndex, match.index) })
      }
      const card = parseA2UI(match[1])
      if (card) {
        parts.push({ type: 'a2ui', content: match[1], card })
      } else {
        parts.push({ type: 'markdown', content: '```json\n' + match[1] + '\n```' })
      }
      lastIndex = regex.lastIndex
    }
    if (lastIndex < content.length) {
      parts.push({ type: 'markdown', content: content.slice(lastIndex) })
    }
    return parts.length > 0 ? parts : [{ type: 'markdown' as const, content }]
  }, [content])

  return (
    <div className="space-y-0">
      {/* 思考过程折叠块 */}
      <ThinkingBlock thinking={thinking || ''} isStreaming={isStreaming} />

      {/* 工具调用折叠块 */}
      <ToolCallBlock toolCalls={toolCalls || []} />

      {/* 内容渲染：流式快速通道 vs 完整 Markdown */}
      {useFastPath ? (
        <div className="whitespace-pre-wrap break-words leading-relaxed">{content}</div>
      ) : (
        segments.map((seg, i) => {
          if (seg.type === 'a2ui' && seg.card) {
            return <A2UICardView key={i} card={seg.card} />
          }
          return (
            <ReactMarkdown
              key={i}
              remarkPlugins={[remarkGfm]}
              components={{
                code({ className, children, ...props }) {
                  const match = /language-(\w+)/.exec(className || '')
                  const isInline = !match && !String(children).includes('\n')
                  if (isInline) {
                    return (
                      <code className="rounded bg-muted px-1 py-0.5 text-[11px] font-mono" {...props}>
                        {children}
                      </code>
                    )
                  }
                  const lang = match?.[1] || 'text'
                  const codeStr = String(children).replace(/\n$/, '')

                  // 信息图渲染：chart 语言
                  if (lang === 'chart') {
                    return <ChartRenderer code={codeStr} language={lang} />
                  }

                  return (
                    <SyntaxHighlighter
                      style={oneDark as Record<string, React.CSSProperties>}
                      language={lang}
                      PreTag="div"
                      customStyle={{
                        margin: '8px 0',
                        borderRadius: '8px',
                        fontSize: '11px',
                        maxWidth: '100%',
                        overflow: 'auto',
                      }}
                    >
                      {codeStr}
                    </SyntaxHighlighter>
                  )
                },
                p({ children }) {
                  return <p className="mb-1.5 last:mb-0 leading-relaxed">{children}</p>
                },
                h1({ children }) {
                  return <h1 className="text-base font-bold mt-2 mb-1.5 first:mt-0">{children}</h1>
                },
                h2({ children }) {
                  return <h2 className="text-sm font-bold mt-2 mb-1 first:mt-0">{children}</h2>
                },
                h3({ children }) {
                  return <h3 className="text-[13px] font-semibold mt-1.5 mb-1 first:mt-0">{children}</h3>
                },
                ul({ children }) {
                  return <ul className="list-disc pl-4 mb-1.5 space-y-0.5">{children}</ul>
                },
                ol({ children }) {
                  return <ol className="list-decimal pl-4 mb-1.5 space-y-0.5">{children}</ol>
                },
                li({ children }) {
                  return <li className="leading-relaxed">{children}</li>
                },
                blockquote({ children }) {
                  return <blockquote className="border-l-2 border-emerald-500/40 pl-2 my-1.5 italic text-muted-foreground">{children}</blockquote>
                },
                a({ href, children }) {
                  return <a href={href} target="_blank" rel="noopener noreferrer" className="text-emerald-600 dark:text-emerald-400 underline underline-offset-2 hover:opacity-80">{children}</a>
                },
                img({ src, alt }) {
                  return (
                    <img
                      src={typeof src === 'string' ? src : ''}
                      alt={alt || ''}
                      loading="lazy"
                      className="max-w-full rounded-lg my-2 cursor-pointer hover:opacity-90 transition-opacity"
                      onClick={(e) => {
                        // 点击放大
                        const img = e.currentTarget
                        if (img.style.maxWidth === '100%') {
                          img.style.maxWidth = 'none'
                        } else {
                          img.style.maxWidth = '100%'
                        }
                      }}
                    />
                  )
                },
                table({ children }) {
                  return <div className="overflow-x-auto my-2"><table className="w-full text-[11px] border-collapse">{children}</table></div>
                },
                th({ children }) {
                  return <th className="border border-border bg-muted/50 px-2 py-1 text-left font-semibold">{children}</th>
                },
                td({ children }) {
                  return <td className="border border-border px-2 py-1">{children}</td>
                },
                hr() {
                  return <hr className="my-2 border-border" />
                },
                strong({ children }) {
                  return <strong className="font-semibold">{children}</strong>
                },
              }}
            >
              {seg.content}
            </ReactMarkdown>
          )
        })
      )}

      {/* 流式输出时的打字光标 */}
      {isStreaming && content && <span className="typing-cursor" />}

      {/* 截断提示 */}
      {truncated && !isStreaming && (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 px-2.5 py-1.5">
          <AlertTriangle className="h-3 w-3 text-amber-500 shrink-0" />
          <span className="text-[11px] text-amber-600 dark:text-amber-400">
            回复因长度限制被截断，可发送「继续」获取后续内容
          </span>
        </div>
      )}
    </div>
  )
}
