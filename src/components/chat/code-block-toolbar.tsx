'use client'

// ====================================================
// 代码块增强工具栏
// 复制 / 保存到工作空间
// ====================================================

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Copy, Check, Save, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { apiFetch } from '@/lib/api'
import { MAX_WORKSPACE_CONTENT_LENGTH, MAX_WORKSPACE_CONTENT_LABEL } from '@/lib/workspace-input'

interface CodeBlockToolbarProps {
  code: string
  language: string
  /** 当前会话所属智能体；缺失时无法定位工作空间，隐藏「保存」 */
  agentId?: string | null
}

/** 代码语言 → 文件扩展名 */
function extensionFor(language: string): string {
  const map: Record<string, string> = {
    python: 'py',
    javascript: 'js',
    typescript: 'ts',
    shell: 'sh',
    bash: 'sh',
    yaml: 'yml',
    markup: 'html',
    html: 'html',
  }
  return map[language] || language.replace(/[^\w]/g, '') || 'txt'
}

export function CodeBlockToolbar({ code, language, agentId }: CodeBlockToolbarProps) {
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      toast.success('已复制到剪贴板')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('复制失败')
    }
  }

  const handleSave = async () => {
    if (!agentId) return
    if (code.length > MAX_WORKSPACE_CONTENT_LENGTH) {
      toast.error('内容超过工作空间文件上限', { description: `最大 ${MAX_WORKSPACE_CONTENT_LABEL}` })
      return
    }
    setSaving(true)
    try {
      const filename = `snippets/snippet_${Date.now()}.${extensionFor(language)}`
      const res = await apiFetch(`/api/workspace/${agentId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filename, content: code }),
      })
      if (res.ok) {
        toast.success('已保存到工作空间', { description: filename })
      } else {
        const data = await res.json().catch(() => null) as { error?: string } | null
        toast.error('保存失败', { description: data?.error })
      }
    } catch {
      toast.error('保存请求失败')
    }
    setSaving(false)
  }

  return (
    <div className="flex items-center gap-1 px-2 py-1 bg-muted/50 border-b border-border/50 rounded-t-lg">
      <span className="text-[10px] text-muted-foreground font-mono mr-auto">{language}</span>
      <button
        type="button"
        onClick={handleCopy}
        className={cn(
          'flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors',
          copied ? 'text-emerald-500' : 'text-muted-foreground hover:text-foreground hover:bg-muted'
        )}
        title="复制代码"
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        <span className="hidden sm:inline">{copied ? '已复制' : '复制'}</span>
      </button>
      {agentId && (
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          title="保存到工作空间"
        >
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
          <span className="hidden sm:inline">{saving ? '保存中' : '保存'}</span>
        </button>
      )}
    </div>
  )
}
