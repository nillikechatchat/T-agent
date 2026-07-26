'use client'

import type { LucideIcon } from 'lucide-react'

export interface SkillData {
  id: string
  name: string
  description: string
  content: string
  tools: string[]
  tags: string[]
  category: string
  enabled: boolean
  isBuiltin: boolean
  version: string
  createdAt?: string
  updatedAt?: string
  usageCount?: number
  successRate?: number
}

export interface CatalogSkill {
  id: string
  name: string
  displayName: string
  description: string
  category: string
  priority: 'core' | 'recommended' | 'optional'
  source: 'builtin' | 'community' | 'scale-os'
  author?: string
  stars?: number
  tags: string[]
  trigger?: string
  installCommand?: string
  capabilities: string[]
  enabled?: boolean
}

export interface SkillStats {
  total: number
  enabled: number
  disabled: number
  builtin: number
  custom: number
  byCategory: { category: string; count: number }[]
  recentlyUpdated: SkillData[]
}

export interface SkillFormData {
  name: string
  description: string
  content: string
  tools: string[]
  tags: string[]
  category: string
  enabled: boolean
  version: string
}

export const CATEGORIES = [
  { value: 'general', label: '通用', icon: 'Globe', color: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400' },
  { value: 'coding', label: '编程', icon: 'Code2', color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  { value: 'research', label: '研究', icon: 'Search', color: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  { value: 'creative', label: '创意', icon: 'Sparkles', color: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
  { value: 'productivity', label: '效率', icon: 'Zap', color: 'bg-teal-500/10 text-teal-600 dark:text-teal-400' },
  { value: 'dev-lifecycle', label: '开发周期', icon: 'Code2', color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  { value: 'quality-security', label: '质量安全', icon: 'CheckCircle2', color: 'bg-rose-500/10 text-rose-600 dark:text-rose-400' },
  { value: 'tools-platform', label: '工具平台', icon: 'Zap', color: 'bg-teal-500/10 text-teal-600 dark:text-teal-400' },
  { value: 'creative-media', label: '创意媒体', icon: 'FileText', color: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
  { value: 'knowledge', label: '知识增强', icon: 'Brain', color: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  { value: 'role-preset', label: '角色预设', icon: 'Package', color: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400' },
] as const

export const CATEGORY_LABEL_MAP = Object.fromEntries(CATEGORIES.map(c => [c.value, c.label]))

export const CATEGORY_COLOR_MAP = Object.fromEntries(CATEGORIES.map(c => [c.value, c.color]))
