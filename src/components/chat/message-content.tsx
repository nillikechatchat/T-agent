'use client'

// 消息内容渲染：支持 Markdown 排版 + a2ui 富 UI 卡片 + think 思考折叠 + 信息图渲染

import { useMemo, useState, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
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
import { CodeBlockToolbar } from './code-block-toolbar'
import { MermaidBlock } from './mermaid-block'
import { CsvTableBlock, HtmlPreviewBlock, JsonPreviewBlock, DiffPreviewBlock } from './structured-block'
import { isSafeImageSrc, isSafeLinkHref } from '@/lib/render-safety'
import {
  Bot,
  CheckCircle2,
  AlertTriangle,
  Info,
  ListTodo,
  TrendingUp,
  Calendar,
  ChevronDown,
  Brain,
  Loader2,
} from 'lucide-react'
import { ToolCallPanel } from './tool-call-panel'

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
// 思考过程折叠组件
// ====================================================
function ThinkingBlock({ thinking, isStreaming }: { thinking: string; isStreaming?: boolean }) {
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null)
  const [streamEndTime, setStreamEndTime] = useState<number | null>(null)
  const [startTime, setStartTime] = useState<number | null>(null)

  // 记录思考开始时间（thinking 首次有内容时）
  useEffect(() => {
    if (thinking && thinking.trim() !== '' && startTime === null) {
      const timer = setTimeout(() => {
        setStartTime(Date.now())
      }, 0)
      return () => clearTimeout(timer)
    }
  }, [thinking, startTime])

  // 流式结束时记录结束时间
  useEffect(() => {
    if (!isStreaming && startTime !== null && streamEndTime === null) {
      const timer = setTimeout(() => {
        setStreamEndTime(Date.now())
      }, 0)
      return () => clearTimeout(timer)
    }
  }, [isStreaming, startTime, streamEndTime])

  // 流式结束后自动折叠
  const collapsed = userCollapsed ?? (streamEndTime !== null)

  // 计算思考用时
  const duration = startTime !== null && streamEndTime !== null
    ? Math.max(1, Math.round((streamEndTime - startTime) / 1000))
    : null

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
        onClick={() => setUserCollapsed(prev => prev === null ? !collapsed : !prev)}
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

type ChartDataItem = { label: string; value: number }

function parseChartData(code: string): { type: string; title?: string; data: ChartDataItem[] } | null {
  try {
    const parsed = JSON.parse(code)
    if (parsed && typeof parsed === 'object') {
      const candidate = parsed as { type?: unknown; title?: unknown; data?: unknown }
      if (
        typeof candidate.type === 'string' &&
        Array.isArray(candidate.data) &&
        candidate.data.length <= 100 &&
        candidate.data.every((item) =>
          item &&
          typeof item === 'object' &&
          typeof (item as ChartDataItem).label === 'string' &&
          typeof (item as ChartDataItem).value === 'number' &&
          Number.isFinite((item as ChartDataItem).value),
        )
      ) {
        return {
          type: candidate.type,
          title: typeof candidate.title === 'string' ? candidate.title : undefined,
          data: candidate.data as ChartDataItem[],
        }
      }
    }
  } catch {}
  return null
}

function BarChartView({ title, data }: { title?: string; data: ChartDataItem[] }) {
  if (data.length === 0) return null
  const maxVal = Math.max(...data.map(d => d.value), 1)
  return (
    <div className="my-2 rounded-lg border border-border bg-background/50 p-3">
      {title && <div className="text-xs font-semibold mb-2">{title}</div>}
      <div className="space-y-1.5">
        {data.map((d, i) => (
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

function PieChartView({ title, data }: { title?: string; data: ChartDataItem[] }) {
  if (data.length === 0) return null
  const total = data.reduce((s, d) => s + d.value, 0) || 1
  const colors = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899']
  const segments = data.reduce<Array<{ pct: number; dashArray: string; dashOffset: number }>>((acc, d) => {
    const pct = d.value / total
    const prevOffset = acc.length > 0 ? acc[acc.length - 1].dashOffset + acc[acc.length - 1].pct * 100 : 0
    acc.push({
      pct,
      dashArray: `${pct * 100} ${100 - pct * 100}`,
      dashOffset: -prevOffset,
    })
    return acc
  }, [])

  return (
    <div className="my-2 rounded-lg border border-border bg-background/50 p-3">
      {title && <div className="text-xs font-semibold mb-2">{title}</div>}
      <div className="flex items-center gap-3">
        <svg viewBox="0 0 36 36" className="w-20 h-20 shrink-0">
          {data.map((d, i) => (
            <circle
              key={i}
              cx="18" cy="18" r="15.915"
              fill="none"
              stroke={colors[i % colors.length]}
              strokeWidth="3"
              strokeDasharray={segments[i].dashArray}
              strokeDashoffset={segments[i].dashOffset}
              transform="rotate(-90 18 18)"
            />
          ))}
        </svg>
        <div className="space-y-1">
          {data.map((d, i) => (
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

function LineChartView({ title, data }: { title?: string; data: ChartDataItem[] }) {
  if (data.length === 0) return null
  if (data.length === 1) return <BarChartView title={title} data={data} />
  const maxVal = Math.max(...data.map(d => d.value), 1)
  const points = data.map((d, i) =>
    `${(i / (data.length - 1)) * 100},${100 - (d.value / maxVal) * 90}`
  ).join(' ')

  return (
    <div className="my-2 rounded-lg border border-border bg-background/50 p-3">
      {title && <div className="text-xs font-semibold mb-2">{title}</div>}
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
        {data.map((d, i) => (
          <span key={i} className="text-[9px] text-muted-foreground">{d.label}</span>
        ))}
      </div>
    </div>
  )
}

function ChartRenderer({ code, language }: { code: string; language: string }) {
  const chartData = parseChartData(code)

  if (chartData) {
    const { type, title, data } = chartData
    if (type === 'bar') return <BarChartView title={title} data={data} />
    if (type === 'pie') return <PieChartView title={title} data={data} />
    if (type === 'line') return <LineChartView title={title} data={data} />
  }

  // 解析失败或不支持的图表类型，回退为代码块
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
  onHITLDecision,
  onContinue,
  agentId,
}: {
  content: string
  thinking?: string
  isStreaming?: boolean
  toolCalls?: Array<{ tool: string; args: Record<string, unknown>; result?: unknown }>
  truncated?: boolean
  onContinue?: () => void
  onHITLDecision?: (snapshotId: string, decision: 'approved' | 'rejected') => Promise<void>
  /** 当前智能体 ID，用于代码块「保存到工作空间」 */
  agentId?: string | null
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
      <ToolCallPanel toolCalls={toolCalls || []} onHITLDecision={onHITLDecision} />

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
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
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

                  // Mermaid 图表（按需加载）
                  if (lang === 'mermaid') {
                    return <MermaidBlock code={codeStr} agentId={agentId} />
                  }

                  // CSV/TSV 表格视图
                  if (lang === 'csv' || lang === 'tsv') {
                    const table = <CsvTableBlock code={codeStr} language={lang} agentId={agentId} />
                    if (table) return table
                  }

                  // JSON 结构视图
                  if (lang === 'json') {
                    return <JsonPreviewBlock code={codeStr} language={lang} agentId={agentId} />
                  }

                  // Unified diff 差异视图
                  if (lang === 'diff' || lang === 'patch') {
                    const diff = <DiffPreviewBlock code={codeStr} language={lang} agentId={agentId} />
                    if (diff) return diff
                  }

                  // HTML 安全预览
                  if (lang === 'html' || lang === 'htm') {
                    return <HtmlPreviewBlock code={codeStr} language={lang} agentId={agentId} />
                  }

                  return (
                    <div className="my-2 rounded-lg overflow-hidden border border-border/50">
                      <CodeBlockToolbar code={codeStr} language={lang} agentId={agentId} />
                      <SyntaxHighlighter
                        style={oneDark as Record<string, React.CSSProperties>}
                        language={lang}
                        PreTag="div"
                        customStyle={{
                          margin: '0',
                          borderRadius: '0 0 8px 8px',
                          fontSize: '11px',
                          maxWidth: '100%',
                          overflow: 'auto',
                        }}
                      >
                        {codeStr}
                      </SyntaxHighlighter>
                    </div>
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
                  if (!isSafeLinkHref(href)) {
                    return <span className="text-muted-foreground">{children}</span>
                  }
                  const isExternal = /^https?:\/\//i.test(href || '')
                  return <a href={href} target={isExternal ? '_blank' : undefined} rel={isExternal ? 'noopener noreferrer nofollow' : undefined} className="text-emerald-600 dark:text-emerald-400 underline underline-offset-2 hover:opacity-80">{children}</a>
                },
                img({ src, alt }) {
                  if (typeof src !== 'string' || !isSafeImageSrc(src)) {
                    return <span className="text-[11px] text-muted-foreground">[图片：{alt || '已阻止不安全来源'}]</span>
                  }
                  return (
                    <img
                      src={src}
                      alt={alt || ''}
                      loading="lazy"
                      referrerPolicy="no-referrer"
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
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-2.5 py-1.5">
          <AlertTriangle className="h-3 w-3 text-amber-500 shrink-0" />
          <span className="text-[11px] text-amber-600 dark:text-amber-400">
            回复达到本次输出上限，尚未完成的部分可以继续生成
          </span>
          {onContinue && (
            <button
              type="button"
              onClick={onContinue}
              className="ml-auto rounded-md border border-amber-500/30 bg-background px-2 py-0.5 text-[10px] font-medium text-amber-700 transition-colors hover:bg-amber-500/10 dark:text-amber-300"
            >
              继续生成
            </button>
          )}
        </div>
      )}
    </div>
  )
}
