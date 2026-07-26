'use client'

import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Pencil,
  Trash2,
  MoreHorizontal,
  Users,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { CATEGORY_LABEL_MAP, CATEGORY_COLOR_MAP } from './types'
import type { SkillData } from './types'

interface SkillCardProps {
  skill: SkillData
  compact?: boolean
  onEdit: (skill: SkillData) => void
  onDelete: (skill: SkillData) => void
  onToggle: (skill: SkillData, enabled: boolean) => void
  onAssign?: (skill: SkillData) => void
  onClick?: (skill: SkillData) => void
  agentCount?: number
}

export function SkillCard({ skill, compact, onEdit, onDelete, onToggle, onAssign, onClick, agentCount }: SkillCardProps) {
  const catLabel = CATEGORY_LABEL_MAP[skill.category] || skill.category
  const catColor = CATEGORY_COLOR_MAP[skill.category] || 'bg-muted text-muted-foreground'

  if (compact) {
    return (
      <Card
        className={cn(
          'group cursor-pointer hover:shadow-md transition-all duration-200',
          !skill.enabled && 'opacity-60'
        )}
        onClick={() => onClick?.(skill)}
      >
        <CardContent className="p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm truncate">{skill.name}</span>
                {skill.isBuiltin && (
                  <Badge variant="outline" className="text-[10px] h-4 px-1.5 py-0 shrink-0">内置</Badge>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <Badge variant="secondary" className={cn('text-[10px] h-4 px-1.5 py-0', catColor)}>
                  {catLabel}
                </Badge>
                <span className="text-[10px] text-muted-foreground">v{skill.version}</span>
                {agentCount !== undefined && agentCount > 0 && (
                  <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                    <Users className="size-2.5" />{agentCount}
                  </span>
                )}
              </div>
            </div>
            <Switch
              checked={skill.enabled}
              onCheckedChange={(v) => { onToggle(skill, v) }}
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card
      className={cn(
        'group transition-all duration-200',
        !skill.enabled && 'opacity-60'
      )}
    >
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-sm">{skill.name}</h3>
              <Badge variant="secondary" className={cn('text-[10px] h-5', catColor)}>{catLabel}</Badge>
              {skill.isBuiltin && (
                <Badge variant="outline" className="text-[10px] h-5 border-primary/30 text-primary">内置</Badge>
              )}
              <span className="text-[10px] text-muted-foreground">v{skill.version}</span>
              {agentCount !== undefined && agentCount > 0 && (
                <Badge variant="secondary" className="text-[10px] h-4.5 px-1 gap-0.5">
                  <Users className="size-2.5" />{agentCount}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1.5 line-clamp-2">{skill.description}</p>
            {skill.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {skill.tags.slice(0, 4).map((tag) => (
                  <Badge key={tag} variant="outline" className="text-[10px] h-4.5 px-1.5 py-0">{tag}</Badge>
                ))}
                {skill.tags.length > 4 && (
                  <Badge variant="outline" className="text-[10px] h-4.5 px-1.5 py-0">+{skill.tags.length - 4}</Badge>
                )}
              </div>
            )}
            {skill.tools.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {skill.tools.slice(0, 3).map((tool) => (
                  <code key={tool} className="text-[9px] bg-muted px-1 py-0.5 rounded font-mono">{tool}</code>
                ))}
                {skill.tools.length > 3 && (
                  <code className="text-[9px] bg-muted px-1 py-0.5 rounded font-mono">+{skill.tools.length - 3}</code>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Switch checked={skill.enabled} onCheckedChange={(v) => onToggle(skill, v)} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-7 opacity-0 group-hover:opacity-100 transition-opacity">
                  <MoreHorizontal className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem onClick={() => onAssign?.(skill)}>
                  <Users className="size-3.5 mr-2" />分配 Agent
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onEdit(skill)}>
                  <Pencil className="size-3.5 mr-2" />编辑
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={() => onDelete(skill)}
                  disabled={skill.isBuiltin}
                >
                  <Trash2 className="size-3.5 mr-2" />删除
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
