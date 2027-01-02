'use client'

// Mermaid 图表渲染：按需加载 mermaid，沙箱化渲染 SVG，失败时回退代码块。

import { useEffect, useId, useState } from 'react'
import { cn } from '@/lib/utils'
import { CodeBlockToolbar } from './code-block-toolbar'

const MERMAID_MAX_LENGTH = 20_000

export function MermaidBlock({
  code,
  agentId,
}: {
  code: string
  agentId?: string | null
}) {
  const reactId = useId()
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const trimmed = code.trim()
    if (!trimmed || trimmed.length > MERMAID_MAX_LENGTH) {
      setError(trimmed.length > MERMAID_MAX_LENGTH ? '图表内容过长，已回退为代码显示' : null)
      return
    }
    setError(null)
    setSvg(null)
    void (async () => {
      try {
        const mermaid = (await import('mermaid')).default
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          themeVariables: { primaryColor: '#10b981' },
        })
        const id = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now()}`
        const { svg: rendered } = await mermaid.render(id, trimmed)
        if (!cancelled) setSvg(rendered)
      } catch (e) {
        if (!cancelled) setError((e as Error)?.message?.slice(0, 120) || '图表渲染失败')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [code, reactId])

  if (error) {
    return (
      <div className="my-2 rounded-lg overflow-hidden border border-border/50">
        <CodeBlockToolbar code={code} language="mermaid" agentId={agentId} />
        <pre className="max-h-80 overflow-auto bg-muted/40 p-3 text-[11px] leading-relaxed">
          <code>{code}</code>
        </pre>
        <div className="border-t border-border/50 px-2 py-1 text-[10px] text-muted-foreground">
          图表未能渲染：{error}
        </div>
      </div>
    )
  }

  if (!svg) {
    return (
      <div
        className={cn(
          'my-2 flex h-24 items-center justify-center rounded-lg border border-border/50 bg-muted/30',
          'text-[11px] text-muted-foreground'
        )}
      >
        正在渲染图表…
      </div>
    )
  }

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border/50 bg-background">
      <div className="flex items-center justify-between border-b border-border/50 bg-muted/40 px-2 py-1">
        <span className="text-[10px] font-mono text-muted-foreground">mermaid</span>
        <span className="text-[10px] text-muted-foreground">图表</span>
      </div>
      <div
        className="max-h-[420px] overflow-auto p-3 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
        // mermaid 在 securityLevel: strict 下已净化输出，这里仅注入渲染结果
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  )
}
