'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Bot, Loader2, Users } from 'lucide-react'
import type { SkillData } from './types'

interface AgentInfo {
  id: string
  name: string
}

interface AgentSkillAssignDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  skill: SkillData | null
  onUpdated: () => void
}

export function AgentSkillAssignDialog({ open, onOpenChange, skill, onUpdated }: AgentSkillAssignDialogProps) {
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [allAgents, setAllAgents] = useState<AgentInfo[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    if (!skill) return
    setLoading(true)
    try {
      const res = await api<{ assigned: { agentId: string }[]; allAgents: AgentInfo[] }>(
        `/api/skills/${skill.id}/agents`
      )
      setAllAgents(res.allAgents)
      setSelectedIds(new Set(res.assigned.map((a) => a.agentId)))
    } catch { toast.error('加载失败') }
    finally { setLoading(false) }
  }, [skill])

  useEffect(() => {
    if (skill && open) load()
  }, [skill, open, load])

  const handleToggle = (agentId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(agentId)) next.delete(agentId)
      else next.add(agentId)
      return next
    })
  }

  const handleSave = async () => {
    if (!skill) return
    setSaving(true)
    try {
      await api(`/api/skills/${skill.id}/agents`, {
        method: 'PUT',
        body: JSON.stringify({ agentIds: Array.from(selectedIds) }),
      })
      toast.success(`已更新 "${skill.name}" 的 Agent 关联`)
      onUpdated()
      onOpenChange(false)
    } catch { toast.error('保存失败') }
    finally { setSaving(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="size-4 text-primary" />
            Agent 分配: {skill?.name}
          </DialogTitle>
          <DialogDescription>
            选择要关联此技能的智能体。关联后 Agent 在对话中将自动引用该技能。
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2 py-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : allAgents.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            暂无智能体，请先创建智能体
          </div>
        ) : (
          <div className="max-h-64 overflow-y-auto space-y-0.5 py-2">
            {allAgents.map((agent) => (
              <label
                key={agent.id}
                className="flex items-center gap-3 px-3 py-2.5 rounded-md hover:bg-muted cursor-pointer transition-colors"
              >
                <Checkbox
                  checked={selectedIds.has(agent.id)}
                  onCheckedChange={() => handleToggle(agent.id)}
                />
                <Bot className="size-3.5 text-muted-foreground shrink-0" />
                <span className="text-sm truncate">{agent.name}</span>
              </label>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>已选择 {selectedIds.size} / {allAgents.length} 个智能体</span>
          {allAgents.length > 0 && selectedIds.size === allAgents.length && (
            <Badge variant="secondary" className="text-[10px] h-4">全部</Badge>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} size="sm">取消</Button>
          <Button onClick={handleSave} disabled={saving} size="sm" className="gap-1.5">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
            保存分配
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
