'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Sparkles,
  CheckCircle2,
  XCircle,
  Bot,
  History,
  Loader2,
  RefreshCw,
  FlaskConical,
  BrainCircuit,
  TrendingUp,
  Lightbulb,
  Gauge,
  Target,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCurrentUserRole } from '@/lib/use-current-user-role'
import { RsiEvolutionPanel } from '@/components/skills/rsi-evolution-panel'

interface Proposal {
  id: string
  agentId: string
  name: string
  description: string
  content: string
  category: string
  changeSummary: string
  validationScore: number
  baselineScore: number
  regressionDetected: boolean
  status: string
  createdAt: string
}

interface Agent {
  id: string
  name: string
}

export function SkillsEvolutionPanel() {
  const [mode, setMode] = useState<'skills' | 'rsi'>('skills')
  const role = useCurrentUserRole()
  const isAdmin = role === 'admin'
  const [tab, setTab] = useState('pending')
  const [proposals, setProposals] = useState<Proposal[]>([])
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const [agents, setAgents] = useState<Agent[]>([])
  const [selectedAgent, setSelectedAgent] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('general')
  const [analyzing, setAnalyzing] = useState(false)

  const categories = ['general', 'code_review', 'api_design', 'debugging', 'research', 'writing']

  const loadProposals = useCallback(async () => {
    setLoading(true)
    try {
      const status = tab === 'pending' ? 'pending' : tab === 'approved' ? 'approved' : 'rejected'
      const res = await api<{ proposals: Proposal[] }>(`/api/skills/evolution/proposals?status=${status}`)
      setProposals(res.proposals || [])
    } catch { toast.error('加载提案失败') }
    finally { setLoading(false) }
  }, [tab])

  const loadAgents = useCallback(async () => {
    try {
      const res = await api<{ agents: Agent[] }>('/api/agents')
      setAgents(res.agents || [])
    } catch {}
  }, [])

  useEffect(() => { loadProposals() }, [loadProposals])
  useEffect(() => { loadAgents() }, [])

  const handleAnalyze = async () => {
    if (!selectedAgent) { toast.error('请选择智能体'); return }
    setAnalyzing(true)
    try {
      const res = await api<{ proposal: Proposal; analysis: any; message: string }>(
        `/api/skills/evolution/analyze?agentId=${selectedAgent}&category=${selectedCategory}`,
        { method: 'POST' }
      )
      toast.success(res.message || '提案已生成')
      setTab('pending')
      await loadProposals()
    } catch (e) {
      toast.error((e as Error).message || '分析失败')
    }
    finally { setAnalyzing(false) }
  }

  const handleApprove = async (proposal: Proposal) => {
    setProcessing(proposal.id)
    try {
      await api(`/api/skills/evolution/proposals/${proposal.id}/approve`, { method: 'POST' })
      toast.success(`"${proposal.name}" 已采纳为新技能`)
      await loadProposals()
    } catch (e) {
      toast.error((e as Error).message || '审批失败')
    }
    finally { setProcessing(null) }
  }

  const handleReject = async (proposal: Proposal) => {
    setProcessing(proposal.id)
    try {
      await api(`/api/skills/evolution/proposals/${proposal.id}/reject`, { method: 'POST' })
      toast.success(`"${proposal.name}" 已拒绝`)
      await loadProposals()
    } catch (e) {
      toast.error((e as Error).message || '拒绝失败')
    }
    finally { setProcessing(null) }
  }

  const statusBadge = (status: string) => {
    const map: Record<string, { label: string; className: string }> = {
      pending: { label: '待审批', className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
      approved: { label: '已采纳', className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
      rejected: { label: '已拒绝', className: 'bg-muted text-muted-foreground' },
    }
    const s = map[status] || { label: status, className: '' }
    return <Badge className={cn('text-[10px]', s.className)}>{s.label}</Badge>
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button size="sm" variant={mode === 'skills' ? 'default' : 'outline'} onClick={() => setMode('skills')} className="gap-1.5">
          <FlaskConical className="size-3.5" />技能进化
        </Button>
        <Button size="sm" variant={mode === 'rsi' ? 'default' : 'outline'} onClick={() => setMode('rsi')} className="gap-1.5">
          <BrainCircuit className="size-3.5" />RSI 闭环
        </Button>
      </div>
      {mode === 'rsi' ? (
        <RsiEvolutionPanel agents={agents} selectedAgent={selectedAgent} onAgentChange={setSelectedAgent} isAdmin={isAdmin} />
      ) : (
      <>
      <Card className="shadow-none">
        <CardHeader className="pb-4">
          <CardTitle className="text-base flex items-center gap-2">
            <FlaskConical className="size-4 text-primary" />技能进化引擎
          </CardTitle>
          <CardDescription className="text-xs">
            分析智能体执行轨迹，自动生成技能提案。参考 Google/UIUC/MIT 的 SkillOS 论文设计。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium mb-1.5 block">目标智能体</label>
              <select
                value={selectedAgent}
                onChange={(e) => setSelectedAgent(e.target.value)}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="">-- 选择智能体 --</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium mb-1.5 block">分析分类</label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <Button
                onClick={handleAnalyze}
                disabled={analyzing || !selectedAgent}
                className="w-full gap-1.5 h-9"
              >
                {analyzing ? (
                  <><Loader2 className="size-3.5 animate-spin" />分析中...</>
                ) : (
                  <><BrainCircuit className="size-3.5" />生成提案</>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="pending" className="gap-1.5">
            <Lightbulb className="size-3" />待审批
          </TabsTrigger>
          <TabsTrigger value="approved" className="gap-1.5">
            <CheckCircle2 className="size-3" />已采纳
          </TabsTrigger>
          <TabsTrigger value="rejected" className="gap-1.5">
            <History className="size-3" />已拒绝
          </TabsTrigger>
        </TabsList>

        {['pending', 'approved', 'rejected'].map((t) => (
          <TabsContent key={t} value={t} className="mt-4">
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
              </div>
            ) : proposals.length === 0 ? (
              <div className="text-center py-12">
                <div className="size-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-3">
                  <FlaskConical className="size-5 text-muted-foreground" />
                </div>
                <p className="text-sm text-muted-foreground">
                  {t === 'pending' ? '暂无待审批的技能提案，选择一个智能体并点击「生成提案」' : '暂无记录'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {proposals.map((p) => (
                  <Card key={p.id} className="shadow-none hover:shadow-sm transition-shadow">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-semibold text-sm">{p.name}</h3>
                            {statusBadge(p.status)}
                            <Badge variant="secondary" className="text-[10px] h-4.5">{p.category}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">{p.description}</p>
                          <div className="flex items-center gap-3 mt-2 text-[10px] text-muted-foreground">
                            <span className="flex items-center gap-1"><Bot className="size-3" />{p.agentId.slice(0, 8)}</span>
                            <span className="flex items-center gap-1"><Target className="size-3" />验证分: {p.validationScore.toFixed(2)}</span>
                            <span className="flex items-center gap-1"><TrendingUp className="size-3" />基线: {p.baselineScore.toFixed(2)}</span>
                            {p.regressionDetected && (
                              <Badge variant="destructive" className="text-[10px] h-4">回归</Badge>
                            )}
                            <span>{new Date(p.createdAt).toLocaleDateString('zh-CN')}</span>
                          </div>
                        </div>
                        {p.status === 'pending' && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs gap-1"
                              onClick={() => handleReject(p)}
                              disabled={processing === p.id}
                            >
                              <XCircle className="size-3" />拒绝
                            </Button>
                            <Button
                              size="sm"
                              className="h-7 text-xs gap-1"
                              onClick={() => handleApprove(p)}
                              disabled={processing === p.id}
                            >
                              {processing === p.id ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <CheckCircle2 className="size-3" />
                              )}
                              采纳
                            </Button>
                          </div>
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 text-[10px] text-muted-foreground hover:text-foreground"
                          onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}
                        >
                          {expandedId === p.id ? '收起内容' : '展开内容'}
                        </Button>
                      </div>
                      {expandedId === p.id && (
                        <div className="mt-2 bg-muted rounded-lg p-3">
                          <pre className="text-xs font-mono whitespace-pre-wrap text-muted-foreground max-h-48 overflow-y-auto">
                            {p.content}
                          </pre>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>
      </>
      )}
    </div>
  )
}
