'use client'

// 消息内容渲染：支持 Markdown 排版 + a2ui 富 UI 卡片
// a2ui 协议：LLM 可在回复中输出 ```a2ui 代码块，内含 JSON，前端渲染为交互式卡片

import { useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { cn } from '@/lib/utils'
import {
  Bot,
  CheckCircle2,
  AlertTriangle,
  Info,
  ListTodo,
  TrendingUp,
  Calendar,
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

export function MessageContent({ content }: { content: string }) {
  // 预处理：提取 a2ui 代码块，分割为 Markdown 段落和 a2ui 卡片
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
      {segments.map((seg, i) => {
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
                return (
                  <SyntaxHighlighter
                    style={oneDark as Record<string, React.CSSProperties>}
                    language={match?.[1] || 'text'}
                    PreTag="div"
                    customStyle={{
                      margin: '8px 0',
                      borderRadius: '8px',
                      fontSize: '11px',
                      maxWidth: '100%',
                      overflow: 'auto',
                    }}
                  >
                    {String(children).replace(/\n$/, '')}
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
      })}
    </div>
  )
}
