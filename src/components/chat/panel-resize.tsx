'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export const CHAT_SIDEBAR_WIDTH_KEY = 'chat.sidebarWidth'
export const CHAT_DOCK_WIDTH_KEY = 'chat.dockWidth'

export const CHAT_SIDEBAR_MIN = 220
export const CHAT_SIDEBAR_MAX = 420
export const CHAT_DOCK_MIN = 300
export const CHAT_DOCK_MAX = 520

export function readPanelWidth(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === 'undefined') return fallback
  const stored = Number(localStorage.getItem(key))
  if (!Number.isFinite(stored)) return fallback
  return Math.min(max, Math.max(min, stored))
}

export function usePanelResize(options: {
  storageKey: string
  min: number
  max: number
  defaultWidth: number
  direction: 'left' | 'right'
}) {
  const { storageKey, min, max, defaultWidth, direction } = options
  const [width, setWidth] = useState(() => readPanelWidth(storageKey, defaultWidth, min, max))
  const draggingRef = useRef(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    localStorage.setItem(storageKey, String(width))
  }, [storageKey, width])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault()
      draggingRef.current = true
      const startX = event.clientX
      const startWidth = width
      const target = event.currentTarget
      target.setPointerCapture(event.pointerId)
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      const onMove = (moveEvent: PointerEvent) => {
        if (!draggingRef.current) return
        const delta = direction === 'left' ? moveEvent.clientX - startX : startX - moveEvent.clientX
        setWidth(Math.min(max, Math.max(min, startWidth + delta)))
      }
      const onUp = () => {
        draggingRef.current = false
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [direction, max, min, width]
  )

  const resizeHandle = (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={direction === 'left' ? '拖动调整会话栏宽度' : '拖动调整助手坞宽度'}
      onPointerDown={onPointerDown}
      className={`group absolute inset-y-0 z-20 flex w-1.5 cursor-col-resize items-center justify-center touch-none ${
        direction === 'left' ? '-right-1.5' : '-left-1.5'
      }`}
    >
      <span className="h-10 w-0.5 rounded-full bg-transparent transition-colors group-hover:bg-emerald-500/60" />
    </div>
  )

  return { width, resizeHandle }
}
