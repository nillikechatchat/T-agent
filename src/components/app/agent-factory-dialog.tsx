'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Wand2, Loader2, ArrowLeft, CheckCircle2 } from 'lucide-react'
import { api } from '@/lib/api'
import type { AgentDesign } from '@/lib/agent-factory-shared'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface FactoryResult {
  design: AgentDesign
  systemPrompt: string
  tagsString: string
}

interface Suggestion {
  id: string
  label: string
}

interface Skill {
  id: string
  name: string
}

export function AgentFactoryDialog({ open, onOpenChange, onCreated }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const [idea, setIdea] = useState('')
  const [domain, setDomain] = useState('')
  const [scenario, setScenario] = useState('')
  const [domains, setDomains] = useState<Suggestion[]>([])
  const [scenarios, setScenarios] = useState<Suggestion[]>([])
  const [result, setResult] = useState<FactoryResult | null>(null)
  const [skills, setSkills] = useState<Skill[]>([])
  const [generating, setGenerating] = useState(false)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!open) return
    void api<{ domains: Suggestion[]; scenarios: Suggestion[] }>('/api/agent-factory')
      .then((data) => { setDomains(data.domains); setScenarios(data.scenarios) })
      .catch(() => {})
    void api<{ skills: Skill[] }>('/api/skills').then((data) => setSkills(data.skills)).catch(() => {})
  }, [open])

  const close = (next: boolean) => {
    if (!next) {
      setIdea('')
      setDomain('')
      setScenario('')
      setResult(null)
    }
    onOpenChange(next)
  }

  const generate = async () => {
    if (!idea.trim()) {
      toast.error('请先描述智能体想法')
      return
    }
    setGenerating(true)
    try {
      setResult(await api<FactoryResult>('/api/agent-factory', {
        method: 'POST',
        body: JSON.stringify({ idea, domain, scenario }),
      }))
    } catch (error) {
      toast.error('生成失败', { description: (error as Error).message })
    } finally {
      setGenerating(false)
    }
  }

  const create = async () => {
    if (!result) return
    setCreating(true)
    try {
      const { design, systemPrompt, tagsString } = result
      const name = `${design.name} · ${design.chineseName}`.slice(0, 40)
      const created = await api<{ agent: { id: string } }>('/api/agents', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description: design.description.slice(0, 200),
          type: design.type,
          systemPrompt,
          temperature: design.temperature,
          tags: tagsString,
          capabilities: tagsString,
          runtime: 'built-in',
        }),
      })
      const skillIds = skills.filter((skill) => design.recommendedSkills.includes(skill.name)).map((skill) => skill.id)
      if (skillIds.length > 0) {
        await api(`/api/agents/${created.agent.id}/skills`, { method: 'POST', body: JSON.stringify({ skillIds }) })
      }
      toast.success(`智能体“${name}”已创建`)
      onCreated()
      close(false)
    } catch (error) {
      toast.error('创建失败', { description: (error as Error).message })
    } finally {
      setCreating(false)
    }
  }

  return <Dialog open={open} onOpenChange={close}>
    <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Wand2 className="h-5 w-5 text-violet-500" />AI 设计智能体</DialogTitle>
        <DialogDescription>描述目标，系统将生成可直接创建的人格、规则和工作流。</DialogDescription>
      </DialogHeader>
      {!result ? <div className="space-y-5 py-2">
        <div className="space-y-2">
          <Label htmlFor="factory-idea">智能体想法</Label>
          <Textarea id="factory-idea" value={idea} onChange={(event) => setIdea(event.target.value)} maxLength={500} rows={5} placeholder="例如：帮助团队将模糊需求拆解为可执行的研发计划" />
          <p className="text-xs text-muted-foreground">{idea.length}/500</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label>领域</Label><Input value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="例如：软件开发" /><div className="flex flex-wrap gap-1">{domains.map((item) => <Button key={item.id} type="button" size="sm" variant="outline" onClick={() => setDomain(item.label)}>{item.label}</Button>)}</div></div>
          <div className="space-y-2"><Label>场景</Label><Input value={scenario} onChange={(event) => setScenario(event.target.value)} placeholder="例如：需求规划" /><div className="flex flex-wrap gap-1">{scenarios.map((item) => <Button key={item.id} type="button" size="sm" variant="outline" onClick={() => setScenario(item.label)}>{item.label}</Button>)}</div></div>
        </div>
      </div> : <div className="space-y-5 py-2">
        <div><h3 className="text-lg font-semibold">{result.design.name} · {result.design.chineseName}</h3><p className="text-sm text-muted-foreground">{result.design.vibe}</p></div>
        <div className="flex flex-wrap gap-2"><Badge>{result.design.type}</Badge><Badge variant="outline">温度 {result.design.temperature}</Badge>{result.design.tags.map((tag) => <Badge variant="secondary" key={tag}>{tag}</Badge>)}</div>
        <section><h4 className="font-medium">角色定位</h4><p className="mt-1 text-sm text-muted-foreground">{result.design.role}</p></section>
        <section><h4 className="font-medium">关键规则</h4><ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">{result.design.criticalRules.map((item) => <li key={item}>{item}</li>)}</ul></section>
        <section><h4 className="font-medium">标准工作流</h4><ol className="mt-1 list-decimal pl-5 text-sm text-muted-foreground">{result.design.workflow.map((item) => <li key={item}>{item}</li>)}</ol></section>
      </div>}
      <DialogFooter>
        {result && <Button variant="outline" onClick={() => setResult(null)} disabled={creating}><ArrowLeft className="mr-1.5 h-4 w-4" />重新描述</Button>}
        {result ? <Button onClick={create} disabled={creating}>{creating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />}创建智能体</Button> : <Button onClick={generate} disabled={generating}>{generating && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}生成设计</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
