'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { X, Info, FileText, Code2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CATEGORIES, CATEGORY_LABEL_MAP } from './types'
import type { SkillData, SkillFormData } from './types'

interface SkillEditorDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  skill?: SkillData | null
  onSave: (data: SkillFormData, id?: string) => Promise<boolean>
}

export function SkillEditorDialog({ open, onOpenChange, skill, onSave }: SkillEditorDialogProps) {
  const isEditing = !!skill
  const [saving, setSaving] = useState(false)
  const [activeTab, setActiveTab] = useState<'form' | 'yaml'>('form')

  const [form, setForm] = useState<SkillFormData>({
    name: '',
    description: '',
    content: '',
    tools: [],
    tags: [],
    category: 'general',
    enabled: true,
    version: '1.0.0',
  })
  const [tagInput, setTagInput] = useState('')
  const [toolInput, setToolInput] = useState('')
  const [yamlPreview, setYamlPreview] = useState('')

  useEffect(() => {
    if (skill) {
      setForm({
        name: skill.name,
        description: skill.description,
        content: skill.content,
        tools: skill.tools || [],
        tags: skill.tags || [],
        category: skill.category,
        enabled: skill.enabled,
        version: skill.version,
      })
    } else {
      setForm({
        name: '',
        description: '',
        content: '',
        tools: [],
        tags: [],
        category: 'general',
        enabled: true,
        version: '1.0.0',
      })
    }
    setTagInput('')
    setToolInput('')
    setActiveTab('form')
  }, [skill, open])

  useEffect(() => {
    const yaml = generateYaml(form)
    setYamlPreview(yaml)
  }, [form])

  const addTag = () => {
    const t = tagInput.trim()
    if (t && !form.tags.includes(t)) {
      setForm((p) => ({ ...p, tags: [...p.tags, t] }))
      setTagInput('')
    }
  }

  const removeTag = (tag: string) => {
    setForm((p) => ({ ...p, tags: p.tags.filter((t) => t !== tag) }))
  }

  const addTool = () => {
    const t = toolInput.trim()
    if (t && !form.tools.includes(t)) {
      setForm((p) => ({ ...p, tools: [...p.tools, t] }))
      setToolInput('')
    }
  }

  const removeTool = (tool: string) => {
    setForm((p) => ({ ...p, tools: p.tools.filter((t) => t !== tool) }))
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('技能名称不能为空')
      return
    }
    setSaving(true)
    const ok = await onSave(form, skill?.id)
    setSaving(false)
    if (ok) onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{isEditing ? `编辑技能: ${skill?.name}` : '创建新技能'}</DialogTitle>
          <DialogDescription>
            {isEditing ? '修改技能配置和内容' : '创建可复用的技能，关联到 Agent 后即可在对话中自动激活'}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'form' | 'yaml')} className="flex-1 flex flex-col min-h-0">
          <TabsList className="w-full grid grid-cols-2">
            <TabsTrigger value="form" className="gap-1.5"><FileText className="size-3.5" />表单编辑</TabsTrigger>
            <TabsTrigger value="yaml" className="gap-1.5"><Code2 className="size-3.5" />YAML 预览</TabsTrigger>
          </TabsList>

          <TabsContent value="form" className="flex-1 overflow-y-auto space-y-4 mt-4 px-0.5">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sk-name">名称 *</Label>
                <Input
                  id="sk-name"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="例如: code-review"
                  disabled={skill?.isBuiltin}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sk-ver">版本</Label>
                <Input
                  id="sk-ver"
                  value={form.version}
                  onChange={(e) => setForm((p) => ({ ...p, version: e.target.value }))}
                  placeholder="1.0.0"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sk-desc">描述</Label>
              <Input
                id="sk-desc"
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="简要描述这个技能的用途"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>分类</Label>
                <Select
                  value={form.category}
                  onValueChange={(v) => setForm((p) => ({ ...p, category: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 flex items-end">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={form.enabled}
                    onCheckedChange={(v) => setForm((p) => ({ ...p, enabled: v }))}
                    id="sk-enabled"
                  />
                  <Label htmlFor="sk-enabled">启用</Label>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>标签</Label>
              <div className="flex gap-2">
                <Input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag() } }}
                  placeholder="输入后按回车添加"
                  className="flex-1"
                />
                <Button variant="outline" size="sm" onClick={addTag} type="button">添加</Button>
              </div>
              {form.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {form.tags.map((t) => (
                    <Badge key={t} variant="secondary" className="gap-1 pr-1">
                      {t}
                      <button onClick={() => removeTag(t)} className="hover:text-destructive"><X className="size-2.5" /></button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>工具</Label>
              <div className="flex gap-2">
                <Input
                  value={toolInput}
                  onChange={(e) => setToolInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTool() } }}
                  placeholder="输入后按回车添加"
                  className="flex-1"
                />
                <Button variant="outline" size="sm" onClick={addTool} type="button">添加</Button>
              </div>
              {form.tools.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {form.tools.map((t) => (
                    <code key={t} className="text-xs bg-muted px-1.5 py-0.5 rounded font-mono flex items-center gap-1">
                      {t}
                      <button onClick={() => removeTool(t)} className="hover:text-destructive"><X className="size-2.5" /></button>
                    </code>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sk-content">SKILL.md 内容（Markdown）</Label>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Info className="size-3" />
                使用 Markdown 编写技能的工作流、约束条件和最佳实践
              </p>
              <Textarea
                id="sk-content"
                value={form.content}
                onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
                placeholder={`# 技能名称

## 触发条件
当用户...

## 工作流程
1. 第一步
2. 第二步

## 约束条件
- 必须...
- 禁止...`}
                rows={10}
                className="font-mono text-xs"
              />
            </div>
          </TabsContent>

          <TabsContent value="yaml" className="flex-1 min-h-0 mt-4">
            <div className="bg-muted rounded-lg p-4 h-full overflow-auto">
              <pre className="text-xs font-mono whitespace-pre-wrap text-muted-foreground">{yamlPreview}</pre>
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter className="gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
          <Button onClick={handleSave} disabled={saving || !form.name.trim()}>
            {saving ? '保存中...' : isEditing ? '更新技能' : '创建技能'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function generateYaml(form: SkillFormData): string {
  const lines = [
    '---',
    `name: ${form.name}`,
    `description: ${form.description}`,
    `category: ${form.category}`,
    `version: ${form.version}`,
    `enabled: ${form.enabled}`,
    `tags:`,
    ...form.tags.map((t) => `  - ${t}`),
    `tools:`,
    ...form.tools.map((t) => `  - ${t}`),
    '---',
    '',
    form.content,
  ]
  return lines.join('\n')
}
