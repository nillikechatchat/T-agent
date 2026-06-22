// ====================================================
// Recharts 图表主题工具
// 统一处理深色/浅色模式下的图表样式
//
// 重要：Tailwind CSS 4 的 CSS 变量值是 oklch() 格式（如 `--card: oklch(0.21 0.02 200)`），
// 不能用 `hsl(var(--card))` 包裹（会变成 `hsl(oklch(...))` 无效 CSS）。
// 正确做法：直接用 `var(--card)`，或用 oklch() / 颜色值。
// ====================================================

import { useEffect, useState } from 'react'

// 图表 tooltip 样式（自动适配深色模式）
export function useTooltipStyle() {
  const [isDark, setIsDark] = useState(false)
  useEffect(() => {
    const root = document.documentElement
    const update = () => {
      setIsDark(root.classList.contains('dark') || root.dataset.theme === 'dark')
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    return () => observer.disconnect()
  }, [])

  return {
    background: isDark ? 'rgba(33, 38, 45, 0.95)' : 'rgba(255, 255, 255, 0.98)',
    border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)'}`,
    borderRadius: '8px',
    fontSize: '12px',
    color: isDark ? '#e5e7eb' : '#1f2937',
    boxShadow: isDark ? '0 4px 12px rgba(0,0,0,0.4)' : '0 4px 12px rgba(0,0,0,0.08)',
  } as React.CSSProperties
}

// 图表轴线/网格颜色（适配深色模式）
export function useChartColors() {
  const [isDark, setIsDark] = useState(false)
  useEffect(() => {
    const root = document.documentElement
    const update = () => {
      setIsDark(root.classList.contains('dark') || root.dataset.theme === 'dark')
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    return () => observer.disconnect()
  }, [])

  return {
    grid: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
    axis: isDark ? 'rgba(229,231,235,0.6)' : 'rgba(107,114,128,0.8)',
    tick: { fontSize: 10, fill: isDark ? 'rgba(229,231,235,0.6)' : 'rgba(107,114,128,0.8)' },
  }
}

// 静态版本（不需要响应主题切换的场景，如 SSR 或简单图表）
export const CHART_COLORS = {
  grid: 'rgba(148,163,184,0.15)',
  axis: 'rgba(148,163,184,0.6)',
  tick: { fontSize: 10, fill: 'rgba(148,163,184,0.7)' },
}

// 饼图/柱状图配色（emerald/teal 主色系）
export const PIE_COLORS = ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#f43f5e']

// 模型颜色映射
export const MODEL_COLORS = ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6']
