'use client'

// ====================================================
// 代码块增强工具栏
// 复制 / 运行（沙箱）/ 保存到工作空间
// ====================================================

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Copy, Check, Play, Save, Loader2 } from 'lucide-react'
import { toast } from 'sonner'

interface CodeBlockToolbarProps {
  code: string
  language: string
}

export function CodeBlockToolbar({ code, language }: CodeBlockToolbarProps) {
  const [copied, setCopied] = useState(false)
  const [running, setRunning] = useState(false)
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

  const handleRun = async () => {
    setRunning(true)
    try {
      const res = await fetch('/api/workspace/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, language }),
      })
      const data = await res.json()
      if (data.error) {
        toast.error('执行失败', { description: data.error })
      } else {
        toast.success('执行完成', { description: data.output?.slice(0, 200) || '无输出' })
      }
    } catch {
      toast.error('执行请求失败')
    }
    setRunning(false)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const ext = language === 'python' ? 'py' : language === 'javascript' ? 'js' : language === 'typescript' ? 'ts' : language
      const filename = `snippet_${Date.now()}.${ext}`
      const res = await fetch('/api/workspace/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filename, content: code }),
      })
      if (res.ok) {
        toast.success('已保存到工作空间', { description: filename })
      } else {
        toast.error('保存失败')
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
      <button
        onClick={handleRun}
        disabled={running}
        className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
        title="运行代码"
      >
        {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
        <span className="hidden sm:inline">{running ? '运行中' : '运行'}</span>
      </button>
      <button
        onClick={handleSave}
        disabled={saving}
        className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
        title="保存到工作空间"
      >
        {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
        <span className="hidden sm:inline">{saving ? '保存中' : '保存'}</span>
      </button>
    </div>
  )
}
