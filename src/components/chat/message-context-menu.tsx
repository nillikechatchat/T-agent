'use client'

// ====================================================
// 消息右键上下文菜单
// 复制、重发、编辑、删除操作
// ====================================================

import { useState, useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { Copy, RotateCcw, Pencil, Trash2 } from 'lucide-react'

interface MessageContextMenuProps {
  x: number
  y: number
  isUser: boolean
  onCopy: () => void
  onResend?: () => void
  onEdit?: () => void
  onDelete?: () => void
  onClose: () => void
}

export function MessageContextMenu({ x, y, isUser, onCopy, onResend, onEdit, onDelete, onClose }: MessageContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose()
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [onClose])

  const items = [
    { icon: Copy, label: '复制', onClick: onCopy },
    ...(isUser && onResend ? [{ icon: RotateCcw, label: '重发', onClick: onResend }] : []),
    ...(isUser && onEdit ? [{ icon: Pencil, label: '编辑', onClick: onEdit }] : []),
    ...(onDelete ? [{ icon: Trash2, label: '删除', onClick: onDelete, danger: true }] : []),
  ]

  return (
    <div
      ref={ref}
      className="fixed z-50 min-w-[120px] rounded-lg border border-border bg-card shadow-xl py-1 animate-in fade-in-0 zoom-in-95"
      style={{ left: x, top: y }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          onClick={() => { item.onClick(); onClose() }}
          className={cn(
            'flex items-center gap-2 w-full px-3 py-1.5 text-sm transition-colors',
            item.danger
              ? 'text-rose-600 hover:bg-rose-500/10'
              : 'text-foreground hover:bg-muted'
          )}
        >
          <item.icon className="h-3.5 w-3.5" />
          {item.label}
        </button>
      ))}
    </div>
  )
}

// ====================================================
// 右键菜单 Hook
// ====================================================

export function useMessageContextMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; messageId: string } | null>(null)

  const handleContextMenu = (e: React.MouseEvent, messageId: string) => {
    e.preventDefault()
    const x = Math.min(e.clientX, window.innerWidth - 150)
    const y = Math.min(e.clientY, window.innerHeight - 150)
    setMenu({ x, y, messageId })
  }

  const closeMenu = () => setMenu(null)

  return { menu, handleContextMenu, closeMenu }
}
