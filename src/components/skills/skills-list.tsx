'use client'

import { useMemo } from 'react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Search, Plus, ListFilter, LayoutGrid, LayoutList } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SkillCard } from './skill-card'
import { CATEGORIES } from './types'
import type { SkillData } from './types'

interface SkillsListProps {
  skills: SkillData[]
  loading: boolean
  search: string
  onSearchChange: (v: string) => void
  category: string
  onCategoryChange: (v: string) => void
  viewMode: 'grid' | 'list'
  onViewModeChange: (v: 'grid' | 'list') => void
  onCreate: () => void
  onEdit: (skill: SkillData) => void
  onDelete: (skill: SkillData) => void
  onToggle: (skill: SkillData, enabled: boolean) => void
  onAssign: (skill: SkillData) => void
  agentCounts?: Record<string, number>
}

export function SkillsList({
  skills,
  loading,
  search,
  onSearchChange,
  category,
  onCategoryChange,
  viewMode,
  onViewModeChange,
  onCreate,
  onEdit,
  onDelete,
  onToggle,
  onAssign,
  agentCounts,
}: SkillsListProps) {
  const filtered = useMemo(() => {
    return skills.filter((s) => {
      const matchSearch = !search || s.name.toLowerCase().includes(search.toLowerCase()) || s.description.toLowerCase().includes(search.toLowerCase())
      const matchCat = !category || category === 'all' || s.category === category
      return matchSearch && matchCat
    })
  }, [skills, search, category])

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
        <div className="flex items-center gap-2 flex-1 max-w-md w-full">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="搜索技能名称或描述..."
              className="pl-8 h-9 text-sm"
            />
          </div>
          <Select value={category || 'all'} onValueChange={(v) => onCategoryChange(v === 'all' ? '' : v)}>
            <SelectTrigger className="w-32 h-9 text-sm">
              <ListFilter className="size-3.5 mr-1.5" />
              <SelectValue placeholder="全部分类" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部分类</SelectItem>
              {CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="border rounded-md flex items-center p-0.5 mr-1">
            <Button
              variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
              size="icon"
              className="size-7"
              onClick={() => onViewModeChange('grid')}
            >
              <LayoutGrid className="size-3.5" />
            </Button>
            <Button
              variant={viewMode === 'list' ? 'secondary' : 'ghost'}
              size="icon"
              className="size-7"
              onClick={() => onViewModeChange('list')}
            >
              <LayoutList className="size-3.5" />
            </Button>
          </div>
          <Button size="sm" onClick={onCreate} className="gap-1.5 h-9">
            <Plus className="size-3.5" />创建技能
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 rounded-lg bg-muted animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="size-12 rounded-full bg-muted flex items-center justify-center mb-3">
            <Search className="size-5 text-muted-foreground" />
          </div>
          <p className="text-sm text-muted-foreground mb-1">
            {skills.length === 0 ? '还没有任何技能' : '没有匹配的技能'}
          </p>
          <p className="text-xs text-muted-foreground/60 mb-4">
            {skills.length === 0 ? '创建第一个技能或从市场安装' : '尝试修改搜索条件或分类过滤'}
          </p>
          {skills.length === 0 && (
            <Button size="sm" onClick={onCreate} className="gap-1.5">
              <Plus className="size-3.5" />创建第一个技能
            </Button>
          )}
        </div>
      ) : (
        <div className={cn(
          viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 gap-3' : 'space-y-2'
        )}>
          {filtered.map((s) => (
            <SkillCard
              key={s.id}
              skill={s}
              compact={viewMode === 'list'}
              onEdit={onEdit}
              onDelete={onDelete}
              onToggle={onToggle}
              onAssign={onAssign}
              agentCount={agentCounts?.[s.id] ?? 0}
            />
          ))}
        </div>
      )}
    </div>
  )
}
