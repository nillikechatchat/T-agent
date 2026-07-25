'use client'

// ====================================================
// 快捷键帮助浮层
// Cmd/Ctrl + / 触发显示
// ====================================================

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { Keyboard, X } from 'lucide-react'

const SHORTCUTS = [
  { category: '全局', items: [
    { keys: ['Cmd', 'K'], desc: '打开命令面板' },
    { keys: ['Cmd', '/'], desc: '显示快捷键帮助' },
    { keys: ['Esc'], desc: '关闭弹窗/面板' },
  ]},
  { category: '对话', items: [
    { keys: ['Enter'], desc: '发送消息' },
    { keys: ['Shift', 'Enter'], desc: '换行' },
    { keys: ['Cmd', 'Shift', 'S'], desc: '停止生成' },
  ]},
  { category: '导航', items: [
    { keys: ['Cmd', '1'], desc: '仪表盘' },
    { keys: ['Cmd', '2'], desc: '智能体' },
    { keys: ['Cmd', '3'], desc: '对话' },
    { keys: ['Cmd', '4'], desc: '任务' },
  ]},
]

export function KeyboardShortcutsHelp() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === '/' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
      if (e.key === 'Escape' && open) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm" onClick={() => setOpen(false)}>
      <div className="w-full max-w-md mx-4 rounded-xl border border-border bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-emerald-500" />
            <span className="text-sm font-semibold">键盘快捷键</span>
          </div>
          <button onClick={() => setOpen(false)} className="p-1 rounded-md hover:bg-muted text-muted-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
          {SHORTCUTS.map((group) => (
            <div key={group.category}>
              <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                {group.category}
              </div>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div key={item.desc} className="flex items-center justify-between py-1">
                    <span className="text-sm text-foreground/80">{item.desc}</span>
                    <div className="flex items-center gap-0.5">
                      {item.keys.map((key, i) => (
                        <span key={i}>
                          <kbd className="inline-flex h-5 min-w-[20px] items-center justify-center rounded border border-border bg-muted px-1.5 text-[10px] font-mono text-muted-foreground">
                            {key}
                          </kbd>
                          {i < item.keys.length - 1 && <span className="text-[10px] text-muted-foreground mx-0.5">+</span>}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="px-4 py-2 border-t border-border text-[10px] text-muted-foreground text-center">
          按 <kbd className="mx-0.5 px-1 py-0.5 rounded border bg-muted font-mono">Cmd</kbd> + <kbd className="mx-0.5 px-1 py-0.5 rounded border bg-muted font-mono">/</kbd> 关闭此面板
        </div>
      </div>
    </div>
  )
}
