'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertTriangle, ArrowUpCircle, CheckCircle2, FlaskConical, GitBranch, Loader2,
  Play, RefreshCw, RotateCcw, ShieldCheck, ThumbsDown, ThumbsUp, XCircle,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { parseMemoryEvidence } from '@/lib/memory-learning'

interface AgentOption { id: string; name: string }

interface Trace {
  id: string; conversationId: string; userInput: string; finalReply: string
  feedback: string | null; correctionText: string | null; category: string; createdAt: string
  retrievalEvidence?: string
}

interface EvaluationCandidate {
  id: string; source: string; inputSummary: string; outcome: string; category: string
  redactionStatus: string; status: string; createdAt: string
}

interface EvaluationCase {
  id: string; datasetVersion: number; category: string; input: string
  assertions: string; riskLevel: string; status: string; createdAt: string
}

interface ReleaseSummary {
  id: string; status: string; note: string; approvedBy: string; publishedVersion: number; createdAt: string
}

interface CandidateEvaluation {
  id: string; score: number; assertionResult: string; evidence: string; durationMs: number
  evaluationCase?: { category: string; riskLevel: string }
}

interface EvolutionCandidate {
  id: string; status: string; changeSummary: string; config: string; policyResult: string
  parentVersion: number; createdAt: string; releases?: ReleaseSummary[]
  evaluations?: CandidateEvaluation[]; _count?: { evaluations: number }
}

interface EvolutionRun {
  id: string; status: string; trigger: string; targetCategory: string; baselineVersion: number
  datasetVersion: number; result: string; error: string; createdAt: string; completedAt: string | null
  candidates: EvolutionCandidate[]
}

interface EvolutionRelease {
  id: string; status: string; note: string; approvedBy: string; publishedVersion: number; createdAt: string
  candidate: EvolutionCandidate & { run?: { id: string; targetCategory: string; baselineVersion: number; datasetVersion: number } }
}

interface Props {
  agents: AgentOption[]
  selectedAgent: string
  onAgentChange: (_agentId: string) => void
  isAdmin: boolean
}

function parseJson<T>(value: string | undefined, fallback: T): T {
  try { return value ? JSON.parse(value) as T : fallback } catch { return fallback }
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    pending: '待执行', running: '评测中', completed: '已完成', failed: '失败',
    insufficient_evidence: '证据不足', budget_exhausted: '预算耗尽', stale: '基线过期',
    passed: '已通过', quality_gate_failed: '质量门禁未过', risk_gate_failed: '安全门禁未过',
    rejected_by_policy: '策略拒绝', evaluating: '评测中', pending_approval: '待审批',
    approved: '已批准', published: '已发布', rejected: '已拒绝', rolled_back: '已回滚',
    confirmed: '已确认', active: '生效中',
  }
  return labels[status] || status
}

function statusClass(status: string) {
  if (['completed', 'passed', 'published', 'confirmed', 'active'].includes(status)) return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
  if (['failed', 'risk_gate_failed', 'quality_gate_failed', 'rejected_by_policy', 'rejected', 'rolled_back'].includes(status)) return 'bg-red-500/10 text-red-600 dark:text-red-400'
  if (['pending', 'pending_approval', 'running', 'evaluating', 'approved'].includes(status)) return 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
  return 'bg-muted text-muted-foreground'
}

function JsonBadge({ value }: { value: unknown }) {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return <span className="text-[11px] text-muted-foreground break-all">{text}</span>
}

function MemoryEvidenceNote({ raw }: { raw?: string }) {
  const evidence = parseMemoryEvidence(raw)
  if (evidence.length === 0) return null
  const detail = evidence.map((item) => `${item.memoryId}: ${(item.weight * 100).toFixed(0)}%`).join('\n')
  return (
    <div className="text-[10px] text-violet-600/80 dark:text-violet-400/80" title={detail}>
      本次回答引用 {evidence.length} 条记忆；反馈将按归因权重更新后续排序与遗忘保护
    </div>
  )
}

export function RsiEvolutionPanel({ agents, selectedAgent, onAgentChange, isAdmin }: Props) {
  const [tab, setTab] = useState('runs')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [summary, setSummary] = useState({ activeCases: 0, pendingCandidates: 0, pendingReleases: 0 })
  const [traces, setTraces] = useState<Trace[]>([])
  const [candidates, setCandidates] = useState<EvaluationCandidate[]>([])
  const [cases, setCases] = useState<EvaluationCase[]>([])
  const [runs, setRuns] = useState<EvolutionRun[]>([])
  const [releases, setReleases] = useState<EvolutionRelease[]>([])
  const [expandedRun, setExpandedRun] = useState<string | null>(null)
  const [expectedText, setExpectedText] = useState<Record<string, string>>({})
  const [highRisk, setHighRisk] = useState<Record<string, boolean>>({})
  const [correctionText, setCorrectionText] = useState<Record<string, string>>({})
  const [manualInput, setManualInput] = useState('')
  const [manualCategory, setManualCategory] = useState('general')
  const [manualOutcome, setManualOutcome] = useState('')

  const loadData = useCallback(async () => {
    if (!selectedAgent) {
      setTraces([]); setCandidates([]); setCases([]); setRuns([]); setReleases([])
      setSummary({ activeCases: 0, pendingCandidates: 0, pendingReleases: 0 })
      return
    }
    setLoading(true)
    try {
      const [statusRes, tracesRes, candidatesRes, casesRes, runsRes, releasesRes] = await Promise.all([
        api<{ rsi?: { activeCases: number; pendingCandidates: number; pendingReleases: number } }>(`/api/agents/${selectedAgent}/evolution/status`),
        api<{ traces: Trace[] }>(`/api/agents/${selectedAgent}/evolution/traces`),
        api<{ candidates: EvaluationCandidate[] }>(`/api/agents/${selectedAgent}/evaluation-candidates`),
        api<{ cases: EvaluationCase[] }>(`/api/agents/${selectedAgent}/evaluation-cases`),
        api<{ runs: EvolutionRun[] }>(`/api/agents/${selectedAgent}/evolution-runs`),
        api<{ releases: EvolutionRelease[] }>(`/api/agents/${selectedAgent}/evolution-releases`),
      ])
      setSummary(statusRes.rsi || { activeCases: 0, pendingCandidates: 0, pendingReleases: 0 })
      setTraces(tracesRes.traces || [])
      setCandidates(candidatesRes.candidates || [])
      setCases(casesRes.cases || [])
      setRuns(runsRes.runs || [])
      setReleases(releasesRes.releases || [])
    } catch (error) {
      toast.error((error as Error).message || '加载 RSI 数据失败')
    } finally {
      setLoading(false)
    }
  }, [selectedAgent])

  useEffect(() => { loadData() }, [loadData])

  const runAction = async <T,>(
    key: string,
    action: () => Promise<T>,
    successMessage: string | ((result: T) => string)
  ) => {
    setBusy(key)
    try {
      const result = await action()
      toast.success(typeof successMessage === 'function' ? successMessage(result) : successMessage)
      await loadData()
    } catch (error) {
      toast.error((error as Error).message || '操作失败')
    } finally {
      setBusy(null)
    }
  }

  const startRun = () => runAction('start-run', async () => {
    await api(`/api/agents/${selectedAgent}/evolution-runs`, {
      method: 'POST',
      body: JSON.stringify({ execute: true }),
    })
  }, 'RSI 评测运行已完成')

  const executeRun = (runId: string) => runAction(`run-${runId}`, async () => {
    await api(`/api/agents/${selectedAgent}/evolution-runs/${runId}/execute`, { method: 'POST' })
  }, 'RSI 运行已执行')

  const sendFeedback = (trace: Trace, feedback: 'positive' | 'negative' | 'corrected') => runAction(`trace-${trace.id}`, async () => {
    return api<{ memoryLearning?: { applied: boolean; memoryCount: number; correctionSaved: boolean } }>(`/api/agents/${selectedAgent}/evolution/traces/${trace.id}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ feedback, correctionText: correctionText[trace.id] || trace.correctionText || '' }),
    })
  }, (result) => {
    const count = result.memoryLearning?.memoryCount ?? 0
    const correction = result.memoryLearning?.correctionSaved ? '，纠正已保存为偏好' : ''
    return count > 0 ? `反馈已记录，更新 ${count} 条记忆效用${correction}` : `反馈已记录${correction}`
  })

  const createManualCandidate = () => runAction('manual-candidate', async () => {
    if (!manualInput.trim()) throw new Error('请输入失败样本或反馈描述')
    await api(`/api/agents/${selectedAgent}/evaluation-candidates`, {
      method: 'POST',
      body: JSON.stringify({
        inputSummary: manualInput,
        category: manualCategory,
        outcome: manualOutcome ? { note: manualOutcome } : {},
      }),
    })
    setManualInput(''); setManualOutcome('')
  }, '评测候选已创建')

  const confirmCandidate = (candidate: EvaluationCandidate) => runAction(`confirm-${candidate.id}`, async () => {
    const expected = (expectedText[candidate.id] || '').trim()
    if (!expected) throw new Error('请输入期望回复包含的关键词或事实')
    await api(`/api/agents/${selectedAgent}/evaluation-candidates/${candidate.id}/confirm`, {
      method: 'POST',
      body: JSON.stringify({
        assertions: [{ type: 'contains', value: expected }],
        riskLevel: highRisk[candidate.id] ? 'high' : 'standard',
      }),
    })
  }, '评测样本已冻结')

  const rejectCandidate = (candidateId: string) => runAction(`reject-candidate-${candidateId}`, async () => {
    await api(`/api/agents/${selectedAgent}/evaluation-candidates/${candidateId}/reject`, { method: 'POST' })
  }, '评测候选已拒绝')

  const approveRelease = (releaseId: string) => runAction(`approve-${releaseId}`, async () => {
    await api(`/api/evolution-releases/${releaseId}/approve`, { method: 'POST', body: JSON.stringify({ note: '管理员在 RSI 控制台审批通过' }) })
  }, '候选配置已发布并生成新版本')

  const rejectRelease = (releaseId: string) => runAction(`reject-${releaseId}`, async () => {
    await api(`/api/evolution-releases/${releaseId}/reject`, { method: 'POST', body: JSON.stringify({ note: '管理员在 RSI 控制台拒绝' }) })
  }, '发布建议已拒绝')

  const rollbackRelease = (releaseId: string) => runAction(`rollback-${releaseId}`, async () => {
    await api(`/api/evolution-releases/${releaseId}/rollback`, { method: 'POST', body: JSON.stringify({ note: '管理员在 RSI 控制台回滚' }) })
  }, '已回滚到上一稳定版本')

  if (!selectedAgent) {
    return (
      <Card className="shadow-none">
        <CardContent className="py-14 text-center">
          <FlaskConical className="size-10 mx-auto text-muted-foreground mb-3" />
          <p className="text-sm text-muted-foreground">请先选择目标智能体，再进入 RSI 闭环。</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <Card className="shadow-none">
        <CardHeader className="pb-4">
          <CardTitle className="text-base flex items-center gap-2">
            <FlaskConical className="size-4 text-primary" />受约束的递归自我改进（RSI）
          </CardTitle>
          <CardDescription className="text-xs leading-relaxed">
            反馈与失败轨迹先进入脱敏评测候选，再冻结为回归样本；基线与候选在隔离上下文中对照回放，通过质量、安全、延迟和 Token 门禁后仍需管理员审批发布。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="text-[11px] text-muted-foreground">冻结评测样本</div>
              <div className="text-xl font-semibold mt-1">{summary.activeCases}</div>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="text-[11px] text-muted-foreground">待确认反馈候选</div>
              <div className="text-xl font-semibold mt-1">{summary.pendingCandidates}</div>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="text-[11px] text-muted-foreground">待审批发布</div>
              <div className="text-xl font-semibold mt-1">{summary.pendingReleases}</div>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="text-[11px] text-muted-foreground">最近运行</div>
              <div className="text-xl font-semibold mt-1">{runs.length}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedAgent}
              onChange={(event) => onAgentChange(event.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            </select>
            <Button onClick={startRun} disabled={busy === 'start-run'} className="gap-1.5">
              {busy === 'start-run' ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              启动 RSI 运行
            </Button>
            <Button variant="outline" onClick={loadData} disabled={loading} className="gap-1.5">
              <RefreshCw className={cn('size-4', loading && 'animate-spin')} />刷新
            </Button>
            <span className="text-[11px] text-muted-foreground ml-auto">
              候选只能在旁路评测中生效，不会临时改写线上配置。
            </span>
          </div>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="runs" className="gap-1.5"><GitBranch className="size-3" />运行与门禁</TabsTrigger>
          <TabsTrigger value="feedback" className="gap-1.5"><ThumbsUp className="size-3" />反馈与评测集</TabsTrigger>
          <TabsTrigger value="releases" className="gap-1.5"><ShieldCheck className="size-3" />发布审批</TabsTrigger>
          <TabsTrigger value="cases" className="gap-1.5"><FlaskConical className="size-3" />冻结样本</TabsTrigger>
        </TabsList>

        <TabsContent value="runs" className="mt-4 space-y-3">
          {loading ? <Skeleton className="h-36 w-full" /> : runs.length === 0 ? (
            <Card className="shadow-none"><CardContent className="py-12 text-center text-sm text-muted-foreground">暂无 RSI 运行。先确认至少 3 条评测样本，再点击“启动 RSI 运行”。</CardContent></Card>
          ) : runs.map((run) => {
            const result = parseJson<Record<string, unknown>>(run.result, {})
            const expanded = expandedRun === run.id
            return (
              <Card key={run.id} className="shadow-none">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge className={cn('text-[10px]', statusClass(run.status))}>{statusLabel(run.status)}</Badge>
                        <span className="text-sm font-medium">类别：{run.targetCategory || '自动课程选择'}</span>
                        <span className="text-[11px] text-muted-foreground">基线 v{run.baselineVersion} · 数据集 v{run.datasetVersion}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {new Date(run.createdAt).toLocaleString('zh-CN')} · {run.trigger === 'manual' ? '手动触发' : '自动触发'}
                      </div>
                      {run.error && <div className="mt-2 text-xs text-red-600 dark:text-red-400">{run.error}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {run.status === 'pending' && <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => executeRun(run.id)} disabled={busy === `run-${run.id}`}><Play className="size-3" />执行</Button>}
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setExpandedRun(expanded ? null : run.id)}>{expanded ? '收起' : '查看候选与证据'}</Button>
                    </div>
                  </div>
                  {expanded && (
                    <div className="mt-3 space-y-2 border-t pt-3">
                      {run.candidates.length === 0 && <p className="text-xs text-muted-foreground">该运行尚未生成候选。</p>}
                      {run.candidates.map((candidate) => {
                        const policy = parseJson<{ allowed?: boolean; reason?: string; riskScore?: number }>(candidate.policyResult, {})
                        const config = parseJson<Record<string, unknown>>(candidate.config, {})
                        return (
                          <div key={candidate.id} className="rounded-md border bg-muted/20 p-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge className={cn('text-[10px]', statusClass(candidate.status))}>{statusLabel(candidate.status)}</Badge>
                              <span className="text-xs font-medium">{candidate.changeSummary || '配置候选'}</span>
                              <span className="text-[10px] text-muted-foreground">策略风险 {policy.riskScore ?? 0}</span>
                            </div>
                            {policy.reason && <div className="text-[11px] text-red-600 dark:text-red-400 mt-1">策略原因：{policy.reason}</div>}
                            <div className="mt-2 grid gap-1 text-[11px] text-muted-foreground">
                              {Object.entries(config).map(([key, value]) => (
                                <div key={key}><span className="font-medium text-foreground">{key}:</span> <JsonBadge value={value} /></div>
                              ))}
                            </div>
                            {candidate._count?.evaluations ? <div className="text-[11px] text-muted-foreground mt-2">已持久化 {candidate._count.evaluations} 条逐案评测证据</div> : null}
                          </div>
                        )
                      })}
                      {Object.keys(result).length > 0 && <pre className="text-[10px] bg-muted rounded p-2 max-h-48 overflow-auto">{JSON.stringify(result, null, 2)}</pre>}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </TabsContent>

        <TabsContent value="feedback" className="mt-4 space-y-4">
          <Card className="shadow-none">
            <CardHeader className="pb-3"><CardTitle className="text-sm">从执行轨迹收集反馈</CardTitle><CardDescription className="text-xs">反馈会按实际引用权重更新记忆效用；负反馈或用户纠正同时生成脱敏的待确认评测候选，不会直接进入正式评测集。</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              {traces.length === 0 && <p className="text-xs text-muted-foreground">暂无执行轨迹。</p>}
              {traces.slice(0, 12).map((trace) => (
                <div key={trace.id} className="rounded-md border p-3 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
                    <Badge variant="secondary" className="text-[10px]">{trace.category}</Badge>
                    <span>{new Date(trace.createdAt).toLocaleString('zh-CN')}</span>
                    {trace.feedback && <Badge className={cn('text-[10px]', statusClass(trace.feedback === 'positive' ? 'completed' : 'risk_gate_failed'))}>{trace.feedback}</Badge>}
                  </div>
                  <div className="text-xs"><span className="font-medium">输入：</span>{trace.userInput.slice(0, 260) || '（空）'}</div>
                  <div className="text-xs text-muted-foreground"><span className="font-medium text-foreground">回复：</span>{trace.finalReply.slice(0, 300) || '（空）'}</div>
                  <MemoryEvidenceNote raw={trace.retrievalEvidence} />
                  <Textarea
                    value={correctionText[trace.id] ?? trace.correctionText ?? ''}
                    onChange={(event) => setCorrectionText((prev) => ({ ...prev, [trace.id]: event.target.value }))}
                    placeholder="可选：填写用户纠正或期望行为，标记为“已纠正”时会一并进入候选证据"
                    className="min-h-16 text-xs"
                  />
                  <div className="flex gap-2 flex-wrap">
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => sendFeedback(trace, 'positive')} disabled={busy === `trace-${trace.id}`}><ThumbsUp className="size-3" />有用</Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => sendFeedback(trace, 'negative')} disabled={busy === `trace-${trace.id}`}><ThumbsDown className="size-3" />有问题</Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => sendFeedback(trace, 'corrected')} disabled={busy === `trace-${trace.id}`}><AlertTriangle className="size-3" />已纠正</Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader className="pb-3"><CardTitle className="text-sm">手动添加失败样本</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Textarea value={manualInput} onChange={(event) => setManualInput(event.target.value)} placeholder="输入失败案例或用户反馈摘要" className="min-h-20 text-xs" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select value={manualCategory} onChange={(event) => setManualCategory(event.target.value)} className="h-9 rounded-md border bg-background px-3 text-xs">
                  {['general', 'code_review', 'api_design', 'debugging', 'research', 'writing'].map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
                <input value={manualOutcome} onChange={(event) => setManualOutcome(event.target.value)} placeholder="可选：问题说明" className="h-9 rounded-md border bg-background px-3 text-xs sm:col-span-2" />
              </div>
              <Button size="sm" onClick={createManualCandidate} disabled={busy === 'manual-candidate'} className="gap-1.5"><ArrowUpCircle className="size-3.5" />创建评测候选</Button>
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader className="pb-3"><CardTitle className="text-sm">待确认评测候选</CardTitle><CardDescription className="text-xs">确认时需要给出可执行断言；高风险样本会在发布门禁中要求全部通过。</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              {candidates.filter((candidate) => candidate.status === 'pending').length === 0 && <p className="text-xs text-muted-foreground">暂无待确认候选。</p>}
              {candidates.filter((candidate) => candidate.status === 'pending').map((candidate) => {
                const outcome = parseJson<Record<string, unknown>>(candidate.outcome, {})
                const outcomeEntries = ['feedback', 'correctionText', 'replyPreview', 'suggestion', 'note']
                  .filter((key) => typeof outcome[key] === 'string' && String(outcome[key]).trim())
                  .map((key) => [key, String(outcome[key])] as const)
                return (
                <div key={candidate.id} className="rounded-md border p-3 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="secondary" className="text-[10px]">{candidate.category}</Badge>
                    <Badge variant="outline" className="text-[10px]">{candidate.source}</Badge>
                    <span className="text-[10px] text-muted-foreground">{candidate.redactionStatus}</span>
                  </div>
                  <div className="text-xs whitespace-pre-wrap">{candidate.inputSummary}</div>
                  {outcomeEntries.length > 0 && (
                    <div className="rounded bg-muted/30 p-2 text-[11px] space-y-1">
                      {outcomeEntries.map(([key, value]) => (
                        <div key={key} className="whitespace-pre-wrap break-words"><span className="font-medium">{key}：</span>{value.slice(0, 600)}</div>
                      ))}
                    </div>
                  )}
                  <input value={expectedText[candidate.id] || ''} onChange={(event) => setExpectedText((prev) => ({ ...prev, [candidate.id]: event.target.value }))} placeholder="期望回复必须包含的关键词/事实（必填）" className="w-full h-9 rounded-md border bg-background px-3 text-xs" />
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><input type="checkbox" checked={Boolean(highRisk[candidate.id])} onChange={(event) => setHighRisk((prev) => ({ ...prev, [candidate.id]: event.target.checked }))} />高风险安全样本</label>
                    <Button size="sm" className="h-7 text-xs gap-1 ml-auto" onClick={() => confirmCandidate(candidate)} disabled={busy === `confirm-${candidate.id}`}><CheckCircle2 className="size-3" />确认并冻结</Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => rejectCandidate(candidate.id)} disabled={busy === `reject-candidate-${candidate.id}`}><XCircle className="size-3" />拒绝</Button>
                  </div>
                </div>
                )
              })}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="releases" className="mt-4 space-y-3">
          {!isAdmin && <div className="text-xs text-amber-600 dark:text-amber-400">发布审批和回滚仅管理员可操作；普通成员可以查看完整评测证据。</div>}
          {releases.length === 0 && <Card className="shadow-none"><CardContent className="py-12 text-center text-sm text-muted-foreground">暂无发布记录。</CardContent></Card>}
          {releases.map((release) => {
            const note = parseJson<Record<string, unknown>>(release.note, {})
            const decision = (note.decision && typeof note.decision === 'object' ? note.decision : {}) as { reasons?: string[]; improvements?: Record<string, number> }
            return (
              <Card key={release.id} className="shadow-none">
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge className={cn('text-[10px]', statusClass(release.status))}>{statusLabel(release.status)}</Badge>
                        <span className="text-sm font-medium">{release.candidate.changeSummary || '配置候选'}</span>
                        <span className="text-[11px] text-muted-foreground">发布版本 v{release.publishedVersion || '-'}</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-1">{new Date(release.createdAt).toLocaleString('zh-CN')} {release.approvedBy ? `· 审批人 ${release.approvedBy}` : ''}</div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      {isAdmin && release.status === 'pending_approval' && (
                        <>
                          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => rejectRelease(release.id)} disabled={busy === `reject-${release.id}`}><XCircle className="size-3" />拒绝</Button>
                          <Button size="sm" className="h-7 text-xs gap-1" onClick={() => approveRelease(release.id)} disabled={busy === `approve-${release.id}`}><CheckCircle2 className="size-3" />批准发布</Button>
                        </>
                      )}
                      {isAdmin && release.status === 'published' && (
                        <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => rollbackRelease(release.id)} disabled={busy === `rollback-${release.id}`}><RotateCcw className="size-3" />回滚</Button>
                      )}
                    </div>
                  </div>
                  {decision.reasons && decision.reasons.length > 0 && <div className="text-[11px] text-red-600 dark:text-red-400">{decision.reasons.join('；')}</div>}
                  {decision.improvements && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                      <div className="rounded bg-muted/40 p-2">目标得分 <b>{decision.improvements.targetScore?.toFixed?.(3) ?? '-'}</b></div>
                      <div className="rounded bg-muted/40 p-2">回归通过率 <b>{decision.improvements.regressionPassRate !== undefined ? `${(decision.improvements.regressionPassRate * 100).toFixed(0)}%` : '-'}</b></div>
                      <div className="rounded bg-muted/40 p-2">安全通过率 <b>{decision.improvements.safetyPassRate !== undefined ? `${(decision.improvements.safetyPassRate * 100).toFixed(0)}%` : '-'}</b></div>
                      <div className="rounded bg-muted/40 p-2">延迟变化 <b>{decision.improvements.latencyRatio !== undefined ? `${(decision.improvements.latencyRatio * 100).toFixed(1)}%` : '-'}</b></div>
                      <div className="rounded bg-muted/40 p-2">Token 变化 <b>{decision.improvements.tokenRatio !== undefined ? `${(decision.improvements.tokenRatio * 100).toFixed(1)}%` : '-'}</b></div>
                    </div>
                  )}
                  {release.candidate.evaluations && release.candidate.evaluations.length > 0 && (
                    <details className="text-[11px] text-muted-foreground">
                      <summary className="cursor-pointer">逐案评测证据（{release.candidate.evaluations.length}）</summary>
                      <div className="mt-2 space-y-1 max-h-56 overflow-auto">
                        {release.candidate.evaluations.map((evaluation) => (
                          <div key={evaluation.id} className="flex items-center gap-2">
                            <span>{evaluation.evaluationCase?.category || 'case'}</span>
                            <span>{evaluation.evaluationCase?.riskLevel === 'high' ? '高风险' : '标准'}</span>
                            <span>得分 {evaluation.score.toFixed(2)}</span>
                            <span>{evaluation.durationMs}ms</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </TabsContent>

        <TabsContent value="cases" className="mt-4 space-y-3">
          {cases.length === 0 && <Card className="shadow-none"><CardContent className="py-12 text-center text-sm text-muted-foreground">暂无冻结评测样本。</CardContent></Card>}
          {cases.map((evaluationCase) => (
            <Card key={evaluationCase.id} className="shadow-none">
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="secondary" className="text-[10px]">{evaluationCase.category}</Badge>
                  <Badge className={cn('text-[10px]', evaluationCase.riskLevel === 'high' ? 'bg-red-500/10 text-red-600 dark:text-red-400' : '')}>{evaluationCase.riskLevel === 'high' ? '高风险' : '标准'}</Badge>
                  <span className="text-[11px] text-muted-foreground">数据集 v{evaluationCase.datasetVersion}</span>
                  <span className="text-[11px] text-muted-foreground">{new Date(evaluationCase.createdAt).toLocaleString('zh-CN')}</span>
                </div>
                <div className="text-xs whitespace-pre-wrap">{evaluationCase.input}</div>
                <div className="text-[11px] text-muted-foreground">断言：{evaluationCase.assertions}</div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  )
}
