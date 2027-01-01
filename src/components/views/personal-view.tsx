'use client'

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react'
import {
  AlertTriangle,
  BrainCircuit,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Inbox,
  ExternalLink,
  Download,
  History,
  Wand2,
  Cable,
  Loader2,
  MessageSquare,
  Moon,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Target,
  TrendingUp,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import {
  buildInboxPatrolPolicyPatch,
  inboxPatrolRecommendationConfidence,
  type InboxPatrolPolicy,
  type InboxPatrolPolicyExperimentView,
  type InboxPatrolPolicyRecommendation,
  type InboxPatrolPolicyRevision,
  type InboxPatrolPolicyVersionEvaluation,
} from '@/lib/personal-patrol-policy'
import { useAppStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { PersonalCommandBar } from '@/components/personal/personal-command-bar'

interface AgentOption {
  id: string
  name: string
  type: string
  description: string
}

interface BriefItem {
  id: string
  kind: 'task' | 'reminder' | 'approval' | 'task_loop' | 'goal' | 'inbox'
  title: string
  detail: string
  priority: 'urgent' | 'high' | 'medium' | 'low'
  dueAt: string | null
  overdue: boolean
}

interface PersonalBrief {
  generatedAt: string
  windowHours: number
  profile: Array<{ label: string; content: string; version: number }>
  attention: BriefItem[]
  counts: {
    overdueTasks: number
    openTasks: number
    upcomingReminders: number
    pendingApprovals: number
    activeTaskLoops: number
    activeGoals: number
    inboxItems: number
    urgentInbox: number
  }
  nextActions: string[]
}

interface InboxItem {
  id: string
  source: 'email' | 'matrix' | 'calendar' | 'document' | 'manual' | 'webhook'
  kind: 'message' | 'event' | 'document' | 'mention' | 'task'
  title: string
  summary: string
  content: string
  sender: string
  url: string
  status: 'unread' | 'reading' | 'done' | 'archived' | 'snoozed'
  priority: 'low' | 'medium' | 'high' | 'urgent'
  occurredAt: string | null
  dueAt: string | null
  snoozedUntil: string | null
  metadata?: string
}

interface InboxTriaged {
  summary: string
  priority: 'low' | 'medium' | 'high' | 'urgent'
  actionType: 'reply' | 'task' | 'schedule' | 'archive' | 'merge'
  linkedGoalId: string
  duplicateOf: string
  replyDraft: string
  reasons: string[]
  generatedAt: string
}

interface InboxPatrolItem {
  itemId: string
  title: string
  priority: 'low' | 'medium' | 'high' | 'urgent'
  actionType: 'reply' | 'task' | 'schedule' | 'archive' | 'merge'
  summary: string
  reason: string
  source: string
  duplicateOf: string
  linkedGoalId: string
  hasReplyDraft: boolean
}

interface InboxPatrolDigest {
  agentId: string
  dateKey: string
  ranAt: string
  scanned: number
  triaged: number
  failed: number
  remainingUntriaged: number
  pendingConfirm: InboxPatrolItem[]
  applyCandidates: InboxPatrolItem[]
  counts: Record<'reply' | 'task' | 'schedule' | 'archive' | 'merge', number>
  pushed: boolean
  policyExperiment?: {
    id: string
    arm: 'control' | 'candidate'
    controlVersion: number
    candidateId?: string
  }
  autoApplied?: {
    processed: number
    archived: number
    tasksCreated: number
    skipped: number
    failed: number
    byAction?: { archive: number; task: number }
    bySource?: Record<string, number>
  }
  appliedItems?: Array<{
    itemId: string
    action: 'archived' | 'snoozed' | 'task_created'
    mode: 'automatic' | 'manual'
    at: string
    error?: string
  }>
}

interface ScheduleBlock {
  id: string
  kind: 'busy' | 'focus'
  title: string
  detail: string
  startAt: string
  endAt: string
  minutes: number
  priority: 'urgent' | 'high' | 'medium' | 'low'
  goalId: string
  stepId: string
  source: string
  suggestion: boolean
}

interface PersonalSchedule {
  agentId: string
  generatedAt: string
  windowDays: number
  timezone: string
  workHours: { start: number; end: number }
  focusMinutes: number
  blocks: ScheduleBlock[]
  unscheduled: Array<{ title: string; reason: string; goalId: string; stepId: string }>
  totals: {
    busyMinutes: number
    focusMinutes: number
    scheduledItems: number
    unscheduledItems: number
  }
  notes: string[]
}

interface InboxBatchSuggestion {
  itemId: string
  title: string
  source: InboxItem['source']
  actionType: InboxTriaged['actionType']
  priority: InboxTriaged['priority']
  linkedGoalId: string
  duplicateOf: string
  reasons: string[]
}

interface TriageRule {
  id: string
  enabled: boolean
  source: InboxItem['source'] | ''
  priority: InboxTriaged['priority'] | ''
  action: 'archive' | 'snooze'
  snoozeHours: number
}

interface TriageRulesConfig {
  enabled: boolean
  rules: TriageRule[]
}

interface PersonalConnector {
  id: string
  type: string
  name: string
  enabled: boolean
  status: 'idle' | 'syncing' | 'error'
  lastSyncAt: string | null
  lastError: string
  authMode?: 'oauth_refresh' | 'static_token'
  tokenExpiresAt?: string
  nextRetryAt?: string
}

interface ConnectorSyncHistoryEntry {
  connectorId: string
  connectorName: string
  connectorType: string
  status: string
  imported: number
  error: string
  at: string
}

interface PersonalNextAction {
  id: string
  key: string
  kind: string
  title: string
  detail: string
  priority: 'urgent' | 'high' | 'medium' | 'low'
  method: 'POST' | 'PUT' | 'PATCH'
  endpoint: string
  body: Record<string, unknown>
}

interface WebhookSecret {
  id: string
  label: string
  prefix: string
  createdAt: string
  lastUsedAt: string | null
}

interface WebhookBatch {
  id: string
  externalId: string
  secretId: string
  imported: number
  skipped: number
  receivedAt: string
}

interface PushChannel {
  id: string
  name: string
  url: string
  events: string[]
  enabled: boolean
  createdAt: string
  lastDeliveryAt: string
  lastError: string
  pendingCount?: number
  deliveries?: PushDeliveryItem[]
}

interface PushDeliveryItem {
  id: string
  event: string
  status: 'delivered' | 'failed'
  attempts: number
  error: string
  at: string
  retryable?: boolean
}

const PUSH_EVENT_LABELS: Array<{ key: string; label: string }> = [
  { key: 'daily_plan', label: '每日计划' },
  { key: 'briefing', label: '今日简报' },
  { key: 'weekly_review', label: '周复盘' },
  { key: 'reminder', label: '提醒唤醒' },
  { key: 'inbox_priority', label: '高优收件' },
  { key: 'triage_result', label: '分诊结果' },
  { key: 'inbox_patrol', label: '巡检摘要' },
  { key: 'billing_reminder', label: '订阅提醒' },
]

interface MemoryRevision {
  id: string
  label: string
  action: 'create' | 'update' | 'delete'
  contentBefore: string
  contentAfter: string
  version: number
  createdAt: string
}

interface ProfileSuggestion {
  label: string
  content: string
  reason: string
  confidence: number
  evidenceCount: number
  evidence: Array<{
    traceId: string
    userInput: string
    assistantReply: string
    correction: string
    createdAt: string
  }>
}

interface MemoryCurationSuggestion {
  id: string
  action: 'merge' | 'trim' | 'delete'
  labels: string[]
  content: string
  reason: string
}

interface PersonalReview {
  generatedAt: string
  windowDays: number
  metrics: {
    completedGoals: number
    activeGoals: number
    completedTasks: number
    failedTasks: number
    positiveFeedback: number
    negativeFeedback: number
    corrections: number
    pendingApprovals: number
  }
  highlights: string[]
  risks: string[]
  nextWeekFocus: string[]
  recentFeedback: Array<{
    reviewDateKey: string
    helpfull: boolean
    note: string
  }>
}

interface QuietHoursConfig {
  enabled: boolean
  start: string
  end: string
  timezone: string
}

interface DailyPlanConfig {
  enabled: boolean
  start: string
  end: string
  focusMinutes: number
  density: 'concise' | 'standard' | 'detailed'
}

interface TodayPlanStatus {
  id: string
  status: string
  priority: string
  planConfidence?: number | null
  preferenceSignals?: TodayPlanPreferenceSignal[]
  clarification?: TodayPlanClarification | null
  feedback: { action: string; note: string } | null
}

interface TodayPlanPreferenceSignal {
  id: string
  kind: string
  label: string
  status: string
  confidence: number
  sampleSize: number
  statement: string
}

interface TodayPlanClarification {
  id: string
  signalId?: string
  question: string
  reason: string
  confidence: number
}

interface ScheduleRulesConfig {
  enabled: boolean
  autoAccept: boolean
  minPriority: 'urgent' | 'high' | 'medium' | 'low'
  maxPerRun: number
  snoozeLowPriority: boolean
  snoozeHours: number
}

interface ScheduleMuteEntry {
  goalId: string
  stepId: string
  until: string
  goalTitle: string
  stepTitle: string
}

interface PersonalInsights {
  generatedAt: string
  windowDays: number
  weekly: {
    current: {
      startDate: string
      endDate: string
      delivered: number
      done: number
      skipped: number
      completionRate: number
    }
    previous: {
      startDate: string
      endDate: string
      delivered: number
      done: number
      skipped: number
      completionRate: number
    }
    completionRateDelta: number
    riskLevel: 'none' | 'watch' | 'risk'
    message: string
  }
  dailyPlan: {
    delivered: number
    done: number
    skipped: number
    completionRate: number
    trend: Array<{
      dateKey: string
      delivered: boolean
      outcome: 'done' | 'skip' | 'pending'
      density: string
      focusMinutes: number | null
      adaptationReason: string
    }>
    adaptations: Array<{ dateKey: string; reason: string; density: string }>
  }
  inbox: { pending: number; done: number; archived: number; convertedToTasks: number }
  goals: { active: number; stepsCompleted: number }
  schedule: { acceptedBlocks: number; activeMutes: number }
  patrol: {
    runs: number
    scanned: number
    triaged: number
    autoApplied: number
    pendingConfirm: number
    applyCandidates: number
    waiting: number
    autoApplyRate: number
    lastRunAt: string
    deliveryPending: number
    byAction: {
      archive: { applied: number; waiting: number; adoptionRate: number }
      task: { applied: number; waiting: number; adoptionRate: number }
    }
    bySource: Array<{
      source: string
      applied: number
      waiting: number
      adoptionRate: number
    }>
    recommendation: InboxPatrolPolicyRecommendation
    policyVersion: number
    policyHistory: InboxPatrolPolicyRevision[]
    policyEffect: InboxPatrolPolicyVersionEvaluation
    experiment?: {
      active: InboxPatrolPolicyExperimentView | null
      history: InboxPatrolPolicyExperimentView[]
    }
  }
  flywheel: {
    pendingCandidates: number
    byCategory: Array<{ category: string; count: number }>
    recent: Array<{ id: string; category: string; source: string; summary: string; createdAt: string }>
  }
  preferenceMemory?: {
    generatedAt: string
    windowDays: number
    summary: string
    signals: Array<{
      id: string
      kind: string
      label: string
      statement: string
      status: 'positive' | 'negative' | 'mixed' | 'insufficient'
      confidence: number
      sampleSize: number
      supportRate: number
      evidence: Array<{ source: string; summary: string; count?: number; at?: string }>
      needsClarification: boolean
      suggestion?: { density?: string; focusMinutes?: number }
    }>
    clarifications: Array<{
      id: string
      signalId: string
      question: string
      reason: string
      confidence: number
    }>
  }
  preferenceReplay?: {
    generatedAt: string
    windowDays: number
    totalJudgedDays: number
    summary: string
    shadow: {
      runs: number
      judged: number
      agreement: number
      diverged: number
      agreementRate: number
    }
    replays: Array<{
      kind: 'density' | 'focus'
      label: string
      candidate: string
      candidateLabel: string
      totalJudgedDays: number
      coverage: number
      judgedDays: number
      matchedDays: number
      mismatchDays: number
      policyEstimatedRate: number
      baselineActualRate: number
      uplift: number
      lowerBound: number
      upperBound: number
      verdict: 'promising' | 'not_beneficial' | 'inconclusive' | 'insufficient'
      reasonCode: string
      recommendation: 'suggest' | 'clarify' | 'hold'
      confidence: number
      statement: string
    }>
  }
  goalReplay?: {
    generatedAt: string
    windowDays: number
    totalGoals: number
    summary: string
    replays: Array<{
      goalId: string
      goalTitle: string
      totalAttempts: number
      judgedAttempts: number
      coverage: number
      completedAttempts: number
      failedAttempts: number
      successRate: number
      matchedAttempts: number
      mismatchAttempts: number
      policyEstimatedRate: number
      gatedEstimatedRate: number
      uplift: number
      lowerBound: number
      upperBound: number
      verdict: 'promising' | 'not_beneficial' | 'inconclusive' | 'insufficient'
      reasonCode: string
      recommendation: 'suggest' | 'clarify' | 'hold'
      confidence: number
      gate: 'allow' | 'confirm' | 'block'
      gateReasonCode: string
      gateConfidence: number
      suppressed: boolean
      recentFailureStreak: number
      statement: string
    }>
  }
  reminderReplay?: {
    generatedAt: string
    windowDays: number
    totalReviews: number
    totalFeedback: number
    summary: string
    replays: Array<{
      kind: 'reminder_cadence'
      label: string
      candidate: string
      candidateLabel: string
      totalReviews: number
      coverage: number
      judgedDays: number
      matchedDays: number
      mismatchDays: number
      policyEstimatedRate: number
      baselineActualRate: number
      uplift: number
      lowerBound: number
      upperBound: number
      verdict: 'promising' | 'not_beneficial' | 'inconclusive' | 'insufficient'
      reasonCode: string
      recommendation: 'suggest' | 'clarify' | 'hold'
      confidence: number
      statement: string
    }>
  }
  explorationBudget?: {
    percent: number
    status: 'cautious' | 'neutral' | 'exploratory'
    reasonCode: string
    statement: string
    signals: {
      preferenceHold: number
      preferencePromising: number
      preferenceClarify: number
      goalSuppressed: number
      goalPromising: number
      goalConfirm: number
    }
  }
  insights: string[]
}

interface GoalStep {
  id: string
  position: number
  title: string
  description: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  result: string
  verificationNote?: string
}

interface PersonalGoal {
  id: string
  title: string
  description: string
  successCriteria: string
  status: 'active' | 'waiting_user' | 'paused' | 'completed' | 'cancelled'
  priority: 'low' | 'medium' | 'high' | 'urgent'
  autonomyLevel: 'suggest' | 'confirm' | 'autonomous'
  progress: number
  deadline: string | null
  lastSummary: string
  replanCount?: number
  steps: GoalStep[]
}

const KIND_META: Record<BriefItem['kind'], { label: string; icon: typeof Target; color: string }> = {
  task: { label: '任务', icon: CheckCircle2, color: 'text-emerald-500' },
  reminder: { label: '提醒', icon: Clock3, color: 'text-blue-500' },
  approval: { label: '待审批', icon: AlertTriangle, color: 'text-amber-500' },
  task_loop: { label: '持续任务', icon: RefreshCw, color: 'text-violet-500' },
  goal: { label: '长期目标', icon: Target, color: 'text-cyan-500' },
  inbox: { label: '收件箱', icon: Inbox, color: 'text-orange-500' },
}

const INBOX_SOURCE_LABEL: Record<InboxItem['source'], string> = {
  email: '邮件',
  matrix: 'Matrix',
  calendar: '日历',
  document: '文档',
  manual: '手动',
  webhook: 'Webhook',
}

const GOAL_STATUS: Record<PersonalGoal['status'], { label: string; className: string }> = {
  active: { label: '推进中', className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  waiting_user: { label: '等待确认', className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  paused: { label: '已暂停', className: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
  completed: { label: '已完成', className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  cancelled: { label: '已取消', className: 'bg-red-500/10 text-red-600 dark:text-red-400' },
}

const PRIORITY_LABEL = { urgent: '紧急', high: '高', medium: '中', low: '低' }
const PATROL_PRIORITY_LABEL = {
  urgent: '紧急及以上',
  high: '高及以上',
  medium: '中及以上',
  low: '全部优先级',
}
const PATROL_RECOMMENDATION_LABEL: Record<string, string> = {
  coverage_gap: '待处理建议积压，建议下调优先级门槛',
  balanced: '当前自动应用覆盖平稳',
  insufficient_data: '样本不足，继续积累巡检记录',
  policy_disabled: '自动应用策略尚未开启',
}
const PREFERENCE_STATUS_LABEL: Record<string, string> = {
  positive: '倾向支持',
  negative: '倾向反对',
  mixed: '证据混合',
  insufficient: '样本不足',
}
const REPLAY_VERDICT_LABEL: Record<string, string> = {
  promising: '回放显示收益',
  not_beneficial: '回放未显示收益',
  inconclusive: '回放尚不确定',
  insufficient: '回放样本不足',
}
const GOAL_GATE_LABEL: Record<string, string> = {
  allow: '继续自动推进',
  confirm: '推进前建议确认',
  block: '已暂缓自动推进',
}
const AUTONOMY_LABEL = { suggest: '只建议', confirm: '确认后推进', autonomous: '后台自主推进' }
const INBOX_TRIAGE_ACTION_LABEL: Record<InboxTriaged['actionType'], string> = {
  reply: '建议回复',
  task: '建议转为任务',
  schedule: '关联日程',
  archive: '建议归档',
  merge: '疑似重复',
}

function formatTime(value: string | null): string {
  if (!value) return '未设置'
  return new Date(value).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function parseInboxTriage(item: InboxItem): InboxTriaged | null {
  try {
    const parsed = JSON.parse(item.metadata || '{}') as { triage?: unknown } | null
    const triage = parsed?.triage
    if (!triage || typeof triage !== 'object') return null
    const record = triage as Record<string, unknown>
    const actions = ['reply', 'task', 'schedule', 'archive', 'merge']
    const priorities = ['low', 'medium', 'high', 'urgent']
    if (typeof record.actionType !== 'string' || !actions.includes(record.actionType)) return null
    if (typeof record.priority !== 'string' || !priorities.includes(record.priority)) return null
    return {
      summary: typeof record.summary === 'string' ? record.summary : '',
      priority: record.priority as InboxTriaged['priority'],
      actionType: record.actionType as InboxTriaged['actionType'],
      linkedGoalId: typeof record.linkedGoalId === 'string' ? record.linkedGoalId : '',
      duplicateOf: typeof record.duplicateOf === 'string' ? record.duplicateOf : '',
      replyDraft: typeof record.replyDraft === 'string' ? record.replyDraft : '',
      reasons: Array.isArray(record.reasons)
        ? record.reasons.filter((value): value is string => typeof value === 'string')
        : [],
      generatedAt: typeof record.generatedAt === 'string' ? record.generatedAt : '',
    }
  } catch {
    return null
  }
}

export function PersonalView() {
  const { selectedAgentId, setSelectedAgentId, setView } = useAppStore()
  const [agents, setAgents] = useState<AgentOption[]>([])
  const [agentId, setAgentId] = useState('')
  const [brief, setBrief] = useState<PersonalBrief | null>(null)
  const [review, setReview] = useState<PersonalReview | null>(null)
  const [reviewFeedbackBusy, setReviewFeedbackBusy] = useState(false)
  const [goals, setGoals] = useState<PersonalGoal[]>([])
  const [schedule, setSchedule] = useState<PersonalSchedule | null>(null)
  const [inboxItems, setInboxItems] = useState<InboxItem[]>([])
  const [batchSuggestions, setBatchSuggestions] = useState<InboxBatchSuggestion[]>([])
  const [batchBusy, setBatchBusy] = useState(false)
  const [inboxPatrol, setInboxPatrol] = useState<InboxPatrolDigest | null>(null)
  const [inboxPatrolHistory, setInboxPatrolHistory] = useState<InboxPatrolDigest[]>([])
  const [patrolBusy, setPatrolBusy] = useState(false)
  const [patrolPolicy, setPatrolPolicy] = useState<InboxPatrolPolicy>({
    version: 1,
    enabled: false,
    minPriority: 'high',
    autoArchive: true,
    autoTask: true,
    archiveMinPriority: 'high',
    taskMinPriority: 'high',
    sourceMinPriority: {},
    maxPerRun: 3,
  })
  const [patrolPolicyHistory, setPatrolPolicyHistory] = useState<InboxPatrolPolicyRevision[]>([])
  const [patrolPolicyBusy, setPatrolPolicyBusy] = useState(false)
  const [triageRules, setTriageRules] = useState<TriageRulesConfig>({ enabled: false, rules: [] })
  const [triageRulesBusy, setTriageRulesBusy] = useState(false)
  const [triageRuleForm, setTriageRuleForm] = useState<{
    source: TriageRule['source']
    priority: TriageRule['priority']
    action: TriageRule['action']
    snoozeHours: number
  }>({ source: '', priority: '', action: 'archive', snoozeHours: 24 })
  const [connectors, setConnectors] = useState<PersonalConnector[]>([])
  const [webhookSecrets, setWebhookSecrets] = useState<WebhookSecret[]>([])
  const [webhookBatches, setWebhookBatches] = useState<WebhookBatch[]>([])
  const [showWebhookForm, setShowWebhookForm] = useState(false)
  const [webhookLabel, setWebhookLabel] = useState('')
  const [webhookSecretCreated, setWebhookSecretCreated] = useState('')
  const [webhookBusy, setWebhookBusy] = useState('')
  const [pushChannels, setPushChannels] = useState<PushChannel[]>([])
  const [showPushForm, setShowPushForm] = useState(false)
  const [pushName, setPushName] = useState('')
  const [pushUrl, setPushUrl] = useState('')
  const [pushEvents, setPushEvents] = useState<string[]>(PUSH_EVENT_LABELS.map((item) => item.key))
  const [pushSecretCreated, setPushSecretCreated] = useState('')
  const [pushBusy, setPushBusy] = useState('')
  const [pushHistoryChannelId, setPushHistoryChannelId] = useState('')
  const [pushHistoryItems, setPushHistoryItems] = useState<PushDeliveryItem[]>([])
  const [pushHistoryEvent, setPushHistoryEvent] = useState('')
  const [pushHistoryBusy, setPushHistoryBusy] = useState('')
  const [showConnectorForm, setShowConnectorForm] = useState(false)
  const [connectorForm, setConnectorForm] = useState({
    name: '',
    url: '',
    type: 'ical',
    token: '',
    refreshToken: '',
    tokenEndpoint: '',
    clientId: '',
    clientSecret: '',
    mcpTool: '',
  })
  const [revisions, setRevisions] = useState<MemoryRevision[]>([])
  const [quietHours, setQuietHours] = useState<QuietHoursConfig>({
    enabled: false,
    start: '22:00',
    end: '07:00',
    timezone: '',
  })
  const [quietHoursBusy, setQuietHoursBusy] = useState(false)
  const [dailyPlanConfig, setDailyPlanConfig] = useState<DailyPlanConfig>({
    enabled: true,
    start: '07:30',
    end: '11:00',
    focusMinutes: 50,
    density: 'standard',
  })
  const [dailyPlanConfigBusy, setDailyPlanConfigBusy] = useState(false)
  const [todayPlan, setTodayPlan] = useState<{ dateKey: string; plan: TodayPlanStatus | null } | null>(null)
  const [briefingBusy, setBriefingBusy] = useState(false)
  const [scheduleRules, setScheduleRules] = useState<ScheduleRulesConfig>({
    enabled: false,
    autoAccept: false,
    minPriority: 'high',
    maxPerRun: 2,
    snoozeLowPriority: false,
    snoozeHours: 24,
  })
  const [scheduleRulesBusy, setScheduleRulesBusy] = useState(false)
  const [scheduleMutes, setScheduleMutes] = useState<ScheduleMuteEntry[]>([])
  const [connectorHistory, setConnectorHistory] = useState<ConnectorSyncHistoryEntry[]>([])
  const [connectorHistoryArchived, setConnectorHistoryArchived] = useState(false)
  const [insights, setInsights] = useState<PersonalInsights | null>(null)
  const [nextActions, setNextActions] = useState<PersonalNextAction[]>([])
  const [snoozedActions, setSnoozedActions] = useState(0)
  const [inboxFilter, setInboxFilter] = useState<'pending' | 'done' | 'archived'>('pending')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [showGoalForm, setShowGoalForm] = useState(false)
  const [editingBlock, setEditingBlock] = useState<string | null>(null)
  const [blockDraft, setBlockDraft] = useState('')
  const [showBlockForm, setShowBlockForm] = useState(false)
  const [blockForm, setBlockForm] = useState({ label: '', content: '' })
  const [profileSuggestions, setProfileSuggestions] = useState<ProfileSuggestion[]>([])
  const [profileSuggestionNote, setProfileSuggestionNote] = useState('')
  const [profileBusy, setProfileBusy] = useState(false)
  const [curationSuggestions, setCurationSuggestions] = useState<MemoryCurationSuggestion[]>([])
  const [curationNote, setCurationNote] = useState('')
  const [curationBusy, setCurationBusy] = useState(false)
  const [goalForm, setGoalForm] = useState({
    title: '',
    description: '',
    successCriteria: '',
    priority: 'medium',
    autonomyLevel: 'confirm',
    deadline: '',
  })

  useEffect(() => {
    api<{ agents: AgentOption[] }>('/api/agents')
      .then((result) => {
        const sorted = [...result.agents].sort((left, right) => {
          if (left.type === 'personal' && right.type !== 'personal') return -1
          if (left.type !== 'personal' && right.type === 'personal') return 1
          return left.name.localeCompare(right.name)
        })
        setAgents(sorted)
        const preferred = sorted.find((agent) => agent.id === selectedAgentId)
          || sorted.find((agent) => agent.type === 'personal')
          || sorted[0]
        if (preferred) {
          setAgentId(preferred.id)
          setSelectedAgentId(preferred.id)
        }
      })
      .catch((error) => toast.error('加载智能体失败', { description: (error as Error).message }))
      .finally(() => setLoading(false))
  }, [selectedAgentId, setSelectedAgentId])

  const loadData = useCallback(async (targetAgentId: string) => {
    if (!targetAgentId) return
    try {
      const [briefResult, goalsResult, reviewResult, scheduleResult, inboxResult, triageRulesResult, privacyResult, connectorsResult, webhooksResult, pushChannelsResult, quietHoursResult, dailyPlanResult, todayPlanResult, scheduleRulesResult, insightsResult, mutesResult, connectorHistoryResult, actionsResult, patrolResult, patrolPolicyResult] = await Promise.all([
        api<PersonalBrief>(`/api/agents/${targetAgentId}/personal/brief?windowHours=24`),
        api<{ goals: PersonalGoal[] }>(`/api/agents/${targetAgentId}/personal/goals?includeCompleted=false`),
        api<PersonalReview>(`/api/agents/${targetAgentId}/personal/review?days=7`),
        api<PersonalSchedule>(`/api/agents/${targetAgentId}/personal/schedule?days=5&focusMinutes=50`),
        api<{ items: InboxItem[] }>(`/api/agents/${targetAgentId}/personal/inbox`),
        api<{ config: TriageRulesConfig }>(`/api/agents/${targetAgentId}/personal/inbox/rules`),
        api<{ revisions: MemoryRevision[] }>(`/api/agents/${targetAgentId}/personal/privacy?limit=50`),
        api<{ connectors: PersonalConnector[] }>(`/api/agents/${targetAgentId}/personal/connectors`),
        api<{ secrets: WebhookSecret[]; batches: WebhookBatch[] }>(`/api/agents/${targetAgentId}/personal/webhooks`),
        api<{ channels: PushChannel[] }>(`/api/agents/${targetAgentId}/personal/push-channels`)
          .catch(() => ({ channels: [] as PushChannel[] })),
        api<{ quietHours: QuietHoursConfig }>(`/api/agents/${targetAgentId}/personal/quiet-hours`),
        api<{ config: DailyPlanConfig }>(`/api/agents/${targetAgentId}/personal/daily-plan/prefs`),
        api<{ dateKey: string; plan: TodayPlanStatus | null }>(`/api/agents/${targetAgentId}/personal/daily-plan`),
        api<{ config: ScheduleRulesConfig }>(`/api/agents/${targetAgentId}/personal/schedule/rules`),
        api<PersonalInsights>(`/api/agents/${targetAgentId}/personal/insights?days=14`),
        api<{ mutes: ScheduleMuteEntry[] }>(`/api/agents/${targetAgentId}/personal/schedule/mutes`),
        api<{ entries: ConnectorSyncHistoryEntry[] }>(`/api/agents/${targetAgentId}/personal/connectors/history?limit=10`),
        api<{ actions: PersonalNextAction[]; snoozed?: number }>(`/api/agents/${targetAgentId}/personal/actions`)
          .catch(() => ({ actions: [] as PersonalNextAction[], snoozed: 0 })),
        api<{ digest: InboxPatrolDigest | null; history?: InboxPatrolDigest[] }>(
          `/api/agents/${targetAgentId}/personal/inbox/patrol`
        ).catch(() => ({ digest: null as InboxPatrolDigest | null, history: [] as InboxPatrolDigest[] })),
        api<{ policy: InboxPatrolPolicy; history?: InboxPatrolPolicyRevision[] }>(
          `/api/agents/${targetAgentId}/personal/inbox/patrol/policy`
        ).catch(() => ({
          policy: {
            version: 1,
            enabled: false,
            minPriority: 'high',
            autoArchive: true,
            autoTask: true,
            archiveMinPriority: 'high',
            taskMinPriority: 'high',
            sourceMinPriority: {},
            maxPerRun: 3,
          } as InboxPatrolPolicy,
          history: [] as InboxPatrolPolicyRevision[],
        })),
      ])
      setBrief(briefResult)
      setGoals(goalsResult.goals)
      setReview(reviewResult)
      setSchedule(scheduleResult)
      setInboxItems(inboxResult.items)
      setTriageRules(triageRulesResult.config)
      setRevisions(privacyResult.revisions)
      setConnectors(connectorsResult.connectors)
      setWebhookSecrets(webhooksResult.secrets)
      setWebhookBatches(webhooksResult.batches)
      setPushChannels(pushChannelsResult.channels)
      setQuietHours(quietHoursResult.quietHours)
      setDailyPlanConfig(dailyPlanResult.config)
      setTodayPlan(todayPlanResult)
      setScheduleRules(scheduleRulesResult.config)
      setInsights(insightsResult)
      setScheduleMutes(mutesResult.mutes)
      setConnectorHistoryArchived(false)
      setConnectorHistory(connectorHistoryResult.entries)
      setNextActions(actionsResult.actions)
      setSnoozedActions(actionsResult.snoozed ?? 0)
      setInboxPatrol(patrolResult.digest)
      setInboxPatrolHistory(patrolResult.history ?? [])
      setPatrolPolicy(patrolPolicyResult.policy)
      setPatrolPolicyHistory(patrolPolicyResult.history ?? [])
    } catch (error) {
      toast.error('加载 Personal 工作台失败', { description: (error as Error).message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!agentId) return
    const timer = window.setTimeout(() => {
      void loadData(agentId)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [agentId, loadData])

  const currentAgent = useMemo(() => agents.find((agent) => agent.id === agentId), [agents, agentId])

  const changeAgent = (nextId: string) => {
    setLoading(true)
    setAgentId(nextId)
    setSelectedAgentId(nextId)
  }

  const createGoal = async () => {
    if (!agentId || !goalForm.title.trim()) {
      toast.error('请填写目标标题')
      return
    }
    setBusy('create-goal')
    try {
      await api(`/api/agents/${agentId}/personal/goals`, {
        method: 'POST',
        body: JSON.stringify({
          ...goalForm,
          deadline: goalForm.deadline ? new Date(goalForm.deadline).toISOString() : null,
        }),
      })
      toast.success('长期目标已创建', { description: 'Personal Agent 将在后台按步骤推进。' })
      setShowGoalForm(false)
      setGoalForm({ title: '', description: '', successCriteria: '', priority: 'medium', autonomyLevel: 'confirm', deadline: '' })
      await loadData(agentId)
    } catch (error) {
      toast.error('创建目标失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const goalAction = async (goal: PersonalGoal, action: 'advance' | 'pause' | 'resume' | 'cancel') => {
    if (!agentId) return
    setBusy(`${action}-${goal.id}`)
    try {
      if (action === 'advance') {
        await api(`/api/agents/${agentId}/personal/goals/${goal.id}/advance`, { method: 'POST' })
        toast.success('已触发下一步推进')
      } else {
        const status = action === 'pause' ? 'paused' : action === 'resume' ? 'active' : 'cancelled'
        await api(`/api/agents/${agentId}/personal/goals/${goal.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        })
        toast.success(action === 'pause' ? '目标已暂停' : action === 'resume' ? '目标已恢复' : '目标已取消')
      }
      await loadData(agentId)
    } catch (error) {
      toast.error('目标操作失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const retryGoalStep = async (goal: PersonalGoal, stepId: string) => {
    if (!agentId) return
    setBusy(`retry-${goal.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/goals/${goal.id}/retry`, {
        method: 'POST',
        body: JSON.stringify({ stepId }),
      })
      toast.success('已重置失败步骤', { description: 'Personal Agent 会在下一轮巡检中重新尝试。' })
      await loadData(agentId)
    } catch (error) {
      toast.error('重试失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const deleteGoal = async (goal: PersonalGoal) => {
    if (!agentId) return
    if (!window.confirm(`确认永久删除目标「${goal.title}」？其步骤记录也会一并删除，且无法恢复。`)) {
      return
    }
    setBusy(`delete-${goal.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/goals/${goal.id}`, { method: 'DELETE' })
      toast.success('目标已永久删除')
      await loadData(agentId)
    } catch (error) {
      toast.error('删除目标失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const replanGoal = async (goal: PersonalGoal) => {
    if (!agentId) return
    setBusy(`replan-${goal.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/goals/${goal.id}/replan`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      toast.success('已重规划剩余步骤', { description: '已保留完成记录，并针对失败原因调整后续计划。' })
      await loadData(agentId)
    } catch (error) {
      toast.error('重规划失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const saveMemoryBlock = async (label: string, content: string) => {
    if (!agentId || !label.trim()) {
      toast.error('记忆块名称不能为空')
      return
    }
    setBusy(`memory-${label}`)
    try {
      await api(`/api/agents/${agentId}/memory-blocks`, {
        method: 'PUT',
        body: JSON.stringify({ label, content, pinned: true }),
      })
      toast.success('记忆已更新', { description: '后续对话会优先使用这条常驻记忆。' })
      setEditingBlock(null)
      setBlockDraft('')
      setShowBlockForm(false)
      setBlockForm({ label: '', content: '' })
      await loadData(agentId)
    } catch (error) {
      toast.error('保存记忆失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const deleteMemoryBlock = async (label: string) => {
    if (!agentId) return
    setBusy(`memory-${label}`)
    try {
      await api(`/api/agents/${agentId}/memory-blocks?label=${encodeURIComponent(label)}`, {
        method: 'DELETE',
      })
      toast.success('已忘记这条记忆')
      await loadData(agentId)
    } catch (error) {
      toast.error('删除记忆失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const restoreMemoryRevision = async (revision: MemoryRevision) => {
    if (!agentId) return
    setBusy(`restore-${revision.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/privacy/restore`, {
        method: 'POST',
        body: JSON.stringify({ revisionId: revision.id }),
      })
      toast.success('已恢复到该版本之前的记忆')
      await loadData(agentId)
    } catch (error) {
      toast.error('恢复记忆失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const discoverProfileSuggestions = async () => {
    if (!agentId) return
    setProfileBusy(true)
    try {
      const result = await api<{
        suggestions: ProfileSuggestion[]
        evidenceCount: number
        reason: string
      }>(`/api/agents/${agentId}/personal/profile/suggestions`, { method: 'POST' })
      setProfileSuggestions(result.suggestions)
      setProfileSuggestionNote(result.reason)
    } catch (error) {
      toast.error('提炼画像失败', { description: (error as Error).message })
    } finally {
      setProfileBusy(false)
    }
  }

  const applyProfileSuggestion = async (suggestion: ProfileSuggestion) => {
    const existing = brief?.profile.find((block) => block.label === suggestion.label)?.content || ''
    const merged = existing
      ? `${existing}\n- ${suggestion.content}`
      : suggestion.content
    await saveMemoryBlock(suggestion.label, merged)
    setProfileSuggestions((items) => items.filter((item) => item !== suggestion))
  }

  const discoverCurationSuggestions = async () => {
    if (!agentId) return
    setCurationBusy(true)
    try {
      const result = await api<{ suggestions: MemoryCurationSuggestion[]; reason: string }>(
        `/api/agents/${agentId}/personal/memory/curation`
      )
      setCurationSuggestions(result.suggestions)
      setCurationNote(result.reason)
    } catch (error) {
      toast.error('整理记忆失败', { description: (error as Error).message })
    } finally {
      setCurationBusy(false)
    }
  }

  const applyCurationSuggestion = async (suggestion: MemoryCurationSuggestion) => {
    if (!agentId) return
    setCurationBusy(true)
    try {
      await api(`/api/agents/${agentId}/personal/memory/curation`, {
        method: 'POST',
        body: JSON.stringify({ suggestion }),
      })
      setCurationSuggestions((items) => items.filter((item) => item.id !== suggestion.id))
      toast.success('整理建议已应用', { description: '可通过记忆审计回滚。' })
      await loadData(agentId)
    } catch (error) {
      toast.error('应用整理建议失败', { description: (error as Error).message })
    } finally {
      setCurationBusy(false)
    }
  }

  const inboxAction = async (item: InboxItem, action: 'done' | 'archive' | 'snooze' | 'reading') => {
    if (!agentId) return
    setBusy(`inbox-${item.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/inbox/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(
          action === 'snooze'
            ? { status: 'snoozed', snoozeHours: 4 }
            : action === 'archive'
              ? { status: 'archived' }
              : { status: action === 'done' ? 'done' : 'reading' }
        ),
      })
      toast.success(
        action === 'snooze' ? '已静音 4 小时'
          : action === 'archive' ? '事件已归档'
            : action === 'done' ? '事件已完成'
              : '已标记为处理中'
      )
      await loadData(agentId)
    } catch (error) {
      toast.error('收件箱操作失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const convertInboxToTask = async (item: InboxItem) => {
    if (!agentId) return
    setBusy(`inbox-${item.id}`)
    try {
      const result = await api<{ task: { id: string } }>(
        `/api/agents/${agentId}/personal/inbox/${item.id}/convert`,
        { method: 'POST' }
      )
      toast.success('已转为任务', { description: `任务 ${result.task.id} 已进入执行队列。` })
      await loadData(agentId)
    } catch (error) {
      toast.error('转为任务失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const triageInbox = async (item: InboxItem) => {
    if (!agentId) return
    setBusy(`triage-${item.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/inbox/${item.id}/triage`, { method: 'POST' })
      toast.success('分诊建议已生成', { description: '建议不会自动发送、归档或执行，仍需你确认。' })
      await loadData(agentId)
    } catch (error) {
      toast.error('智能分诊失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const runInboxPatrol = async () => {
    if (!agentId) return
    setPatrolBusy(true)
    try {
      const result = await api<{ digest: InboxPatrolDigest }>(
        `/api/agents/${agentId}/personal/inbox/patrol`,
        { method: 'POST', body: JSON.stringify({}) }
      )
      setInboxPatrol(result.digest)
      await loadData(agentId)
      toast.success('收件巡检完成', {
        description: `新分诊 ${result.digest.triaged} 条，待确认 ${result.digest.pendingConfirm.length} 条${
          result.digest.autoApplied
            ? `，已自动应用 ${result.digest.autoApplied.processed} 条`
            : ''
        }。`,
      })
    } catch (error) {
      toast.error('收件巡检失败', { description: (error as Error).message })
    } finally {
      setPatrolBusy(false)
    }
  }

  const applyInboxPatrol = async () => {
    if (!agentId) return
    setPatrolBusy(true)
    try {
      const result = await api<{
        result: { processed: number; archived: number; tasksCreated: number; snoozed: number }
        digest: InboxPatrolDigest | null
      }>(
        `/api/agents/${agentId}/personal/inbox/patrol/apply`,
        { method: 'POST', body: JSON.stringify({}) }
      )
      toast.success('已应用巡检建议', {
        description: `处理 ${result.result.processed} 条，新建任务 ${result.result.tasksCreated} 个，归档 ${result.result.archived} 条。`,
      })
      await loadData(agentId)
    } catch (error) {
      toast.error('应用巡检建议失败', { description: (error as Error).message })
    } finally {
      setPatrolBusy(false)
    }
  }

  const savePatrolPolicy = async (next: InboxPatrolPolicy) => {
    if (!agentId) return
    setPatrolPolicyBusy(true)
    try {
      const result = await api<{ policy: InboxPatrolPolicy; history?: InboxPatrolPolicyRevision[] }>(
        `/api/agents/${agentId}/personal/inbox/patrol/policy`,
        { method: 'PUT', body: JSON.stringify(next) }
      )
      setPatrolPolicy(result.policy)
      setPatrolPolicyHistory(result.history ?? [])
      toast.success('巡检自动应用策略已保存')
    } catch (error) {
      toast.error('保存巡检策略失败', { description: (error as Error).message })
    } finally {
      setPatrolPolicyBusy(false)
    }
  }

  const rollbackPatrolPolicy = async (version: number) => {
    if (!agentId) return
    setPatrolPolicyBusy(true)
    try {
      const result = await api<{ policy: InboxPatrolPolicy; history?: InboxPatrolPolicyRevision[] }>(
        `/api/agents/${agentId}/personal/inbox/patrol/policy`,
        { method: 'PUT', body: JSON.stringify({ rollbackFromVersion: version }) }
      )
      setPatrolPolicy(result.policy)
      setPatrolPolicyHistory(result.history ?? [])
      toast.success('巡检策略已回滚', { description: `当前策略版本 v${result.policy.version}` })
    } catch (error) {
      toast.error('回滚巡检策略失败', { description: (error as Error).message })
    } finally {
      setPatrolPolicyBusy(false)
    }
  }

  const managePatrolExperiment = async (
    action: 'start' | 'adopt' | 'discard',
    experimentId?: string
  ) => {
    if (!agentId) return
    setPatrolPolicyBusy(true)
    try {
      await api<{
        experiment?: unknown
        policy?: InboxPatrolPolicy
      }>(`/api/agents/${agentId}/personal/inbox/patrol/experiment`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          ...(action === 'start' ? { mode: 'series' } : {}),
          ...(experimentId ? { experimentId } : {}),
        }),
      })
      if (action === 'start') {
        toast.success('巡检策略多候选实验已启动', {
          description: '后续巡检会按实验 ID 与日期稳定分流，并用上下文 bandit 在候选间序列化探索。',
        })
      } else if (action === 'adopt') {
        toast.success('实验候选已采纳', { description: '候选阈值已生成新的巡检策略版本。' })
      } else {
        toast.success('实验已停止', { description: '继续使用当前控制策略。' })
      }
      await loadData(agentId)
    } catch (error) {
      toast.error(
        action === 'start'
          ? '启动巡检多候选实验失败'
          : action === 'adopt'
            ? '采纳实验候选失败'
            : '停止巡检 A/B 实验失败',
        { description: (error as Error).message }
      )
    } finally {
      setPatrolPolicyBusy(false)
    }
  }

  const acceptScheduleBlock = async (block: ScheduleBlock) => {
    if (!agentId || !block.goalId || !block.stepId) return
    setBusy(`schedule-${block.id}`)
    try {
      const result = await api<{ task: { id: string }; reused: boolean }>(
        `/api/agents/${agentId}/personal/schedule/accept`,
        {
          method: 'POST',
          body: JSON.stringify({
            goalId: block.goalId,
            stepId: block.stepId,
            startAt: block.startAt,
            endAt: block.endAt,
          }),
        }
      )
      toast.success(
        result.reused ? '时间块已存在' : '已接受时间块',
        { description: `任务 ${result.task.id} 已加入计划。` }
      )
      await loadData(agentId)
    } catch (error) {
      toast.error('接受时间块失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const muteScheduleStep = async (block: ScheduleBlock) => {
    if (!agentId || !block.goalId || !block.stepId) return
    setBusy(`mute-${block.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/schedule/mutes`, {
        method: 'POST',
        body: JSON.stringify({ goalId: block.goalId, stepId: block.stepId, hours: 24 }),
      })
      toast.success('已静音该步骤 24 小时', { description: '静音期间规划会跳过这个步骤，可随时恢复。' })
      await loadData(agentId)
    } catch (error) {
      toast.error('静音步骤失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const restoreScheduleMute = async (mute: ScheduleMuteEntry) => {
    if (!agentId) return
    setBusy(`unmute-${mute.goalId}-${mute.stepId}`)
    try {
      await api(`/api/agents/${agentId}/personal/schedule/mutes`, {
        method: 'DELETE',
        body: JSON.stringify({ goalId: mute.goalId, stepId: mute.stepId }),
      })
      toast.success('已恢复该步骤排期')
      await loadData(agentId)
    } catch (error) {
      toast.error('恢复排期失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const saveScheduleRules = async (next: ScheduleRulesConfig) => {
    if (!agentId) return
    setScheduleRulesBusy(true)
    try {
      const result = await api<{ config: ScheduleRulesConfig }>(
        `/api/agents/${agentId}/personal/schedule/rules`,
        { method: 'PUT', body: JSON.stringify(next) }
      )
      setScheduleRules(result.config)
      toast.success('时间块规则已保存')
    } catch (error) {
      toast.error('保存时间块规则失败', { description: (error as Error).message })
    } finally {
      setScheduleRulesBusy(false)
    }
  }

  const applyScheduleRulesNow = async () => {
    if (!agentId) return
    setScheduleRulesBusy(true)
    try {
      const result = await api<{
        scanned: number
        accepted: number
        reused: number
        snoozed: number
        skipped: number
      }>(`/api/agents/${agentId}/personal/schedule/rules/apply`, { method: 'POST' })
      toast.success('时间块规则已应用', {
        description: `扫描 ${result.scanned} 个建议 · 接受 ${result.accepted} · 复用 ${result.reused} · 静音 ${result.snoozed} · 跳过 ${result.skipped}`,
      })
      await loadData(agentId)
    } catch (error) {
      toast.error('应用时间块规则失败', { description: (error as Error).message })
    } finally {
      setScheduleRulesBusy(false)
    }
  }

  const reviewFlywheelCandidate = async (candidateId: string, action: 'accept' | 'reject') => {
    if (!agentId) return
    setBusy(`candidate-${candidateId}-${action}`)
    try {
      const result = await api<{ advanced?: boolean; datasetVersion?: number }>(
        `/api/agents/${agentId}/personal/insights/candidates/${candidateId}`,
        { method: 'POST', body: JSON.stringify({ action }) }
      )
      if (action === 'accept') {
        toast.success(`候选已进入评测集 v${result.datasetVersion ?? ''}`, {
          description: result.advanced ? '已触发进化飞轮推进。' : '下次评估会纳入该样本。',
        })
      } else {
        toast.success('候选已拒绝', { description: '不会进入评测集。' })
      }
      await loadData(agentId)
    } catch (error) {
      toast.error(action === 'accept' ? '接受候选失败' : '拒绝候选失败', {
        description: (error as Error).message,
      })
    } finally {
      setBusy('')
    }
  }

  const runPersonalAction = async (action: PersonalNextAction) => {
    if (!agentId) return
    setBusy(`action-${action.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/actions/execute`, {
        method: 'POST',
        body: JSON.stringify({ actionId: action.id }),
      })
      toast.success(`已执行：${action.title}`)
      await loadData(agentId)
    } catch (error) {
      toast.error('执行下一步行动失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const snoozeNextAction = async (action: PersonalNextAction) => {
    if (!agentId) return
    setBusy(`action-${action.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/actions/snooze`, {
        method: 'POST',
        body: JSON.stringify({ key: action.key, hours: 24 }),
      })
      toast.success('已延后 24 小时', { description: action.title })
      await loadData(agentId)
    } catch (error) {
      toast.error('延后建议失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const runInboxBatchTriage = async () => {
    if (!agentId) return
    setBatchBusy(true)
    try {
      const result = await api<{ suggestions: InboxBatchSuggestion[] }>(
        `/api/agents/${agentId}/personal/inbox/triage-batch`,
        { method: 'POST', body: JSON.stringify({ limit: 20 }) }
      )
      setBatchSuggestions(result.suggestions)
      toast.success('批量建议已生成', { description: '请确认后再应用归档、静音或转任务。' })
    } catch (error) {
      toast.error('批量分诊失败', { description: (error as Error).message })
    } finally {
      setBatchBusy(false)
    }
  }

  const pushPersonalBriefing = async () => {
    if (!agentId) return
    setBriefingBusy(true)
    try {
      await api(`/api/agents/${agentId}/personal/briefings?windowHours=24`, { method: 'POST' })
      toast.success('今日简报已投递到收件箱')
      await loadData(agentId)
    } catch (error) {
      toast.error('投递今日简报失败', { description: (error as Error).message })
    } finally {
      setBriefingBusy(false)
    }
  }

  const applyInboxBatchTriage = async () => {
    if (!agentId) return
    setBatchBusy(true)
    try {
      const result = await api<{ processed: number; archived: number; snoozed: number; tasksCreated: number; errors: unknown[] }>(
        `/api/agents/${agentId}/personal/inbox/triage-batch`,
        {
          method: 'POST',
          body: JSON.stringify({
            mode: 'apply',
            itemIds: batchSuggestions.map((suggestion) => suggestion.itemId),
            applyArchive: true,
            applySnooze: true,
            applyTask: true,
            snoozeHours: 24,
          }),
        }
      )
      toast.success('批量处理完成', {
        description: `处理 ${result.processed} 项 · 归档 ${result.archived} · 静音 ${result.snoozed} · 转任务 ${result.tasksCreated}`,
      })
      setBatchSuggestions([])
      await loadData(agentId)
    } catch (error) {
      toast.error('批量应用失败', { description: (error as Error).message })
    } finally {
      setBatchBusy(false)
    }
  }

  const saveTriageRules = async (config: TriageRulesConfig) => {
    if (!agentId) return
    setTriageRulesBusy(true)
    try {
      const result = await api<{ config: TriageRulesConfig }>(
        `/api/agents/${agentId}/personal/inbox/rules`,
        { method: 'PUT', body: JSON.stringify(config) }
      )
      setTriageRules(result.config)
    } catch (error) {
      toast.error('保存分诊规则失败', { description: (error as Error).message })
    } finally {
      setTriageRulesBusy(false)
    }
  }

  const deliverDailyPlan = async () => {
    if (!agentId) return
    setBusy('daily-plan')
    try {
      const result = await api<{ delivered: boolean; itemId?: string }>(
        `/api/agents/${agentId}/personal/daily-plan`,
        { method: 'POST' }
      )
      if (result.delivered) {
        toast.success('今日计划已投递到收件箱')
        await loadData(agentId)
      } else {
        toast.info('今日计划未投递')
      }
    } catch (error) {
      toast.error('投递今日计划失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const submitDailyPlanFeedback = async (action: 'done' | 'skip') => {
    if (!agentId || !todayPlan?.plan) return
    setBusy(`daily-plan-${action}`)
    try {
      await api(`/api/agents/${agentId}/personal/daily-plan/feedback`, {
        method: 'POST',
        body: JSON.stringify({ dateKey: todayPlan.dateKey, action }),
      })
      toast.success(action === 'done' ? '已记录完成反馈' : '已跳过今日计划', {
        description: '反馈会回流到个人数据飞轮，用于优化后续计划。',
      })
      await loadData(agentId)
    } catch (error) {
      toast.error('提交每日计划反馈失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const addTriageRule = async () => {
    if (!triageRuleForm.source && !triageRuleForm.priority) {
      toast.error('至少选择来源或优先级之一')
      return
    }
    const rule: TriageRule = {
      id: `rule-${Date.now()}`,
      enabled: true,
      source: triageRuleForm.source,
      priority: triageRuleForm.priority,
      action: triageRuleForm.action,
      snoozeHours: triageRuleForm.snoozeHours,
    }
    await saveTriageRules({
      enabled: true,
      rules: [...triageRules.rules, rule].slice(0, 20),
    })
    toast.success('分诊规则已添加')
  }

  const toggleTriageRule = async (rule: TriageRule) => {
    await saveTriageRules({
      ...triageRules,
      rules: triageRules.rules.map((item) => (
        item.id === rule.id ? { ...item, enabled: !item.enabled } : item
      )),
    })
  }

  const deleteTriageRule = async (rule: TriageRule) => {
    await saveTriageRules({
      ...triageRules,
      rules: triageRules.rules.filter((item) => item.id !== rule.id),
    })
    toast.success('分诊规则已删除')
  }

  const applyTriageRulesNow = async () => {
    if (!agentId) return
    setTriageRulesBusy(true)
    try {
      const result = await api<{ scanned: number; archived: number; snoozed: number; skips: number }>(
        `/api/agents/${agentId}/personal/inbox/rules/apply`,
        { method: 'POST' }
      )
      toast.success('分诊规则已应用', {
        description: `扫描 ${result.scanned} 条 · 归档 ${result.archived} · 静音 ${result.snoozed}`,
      })
      await loadData(agentId)
    } catch (error) {
      toast.error('应用分诊规则失败', { description: (error as Error).message })
    } finally {
      setTriageRulesBusy(false)
    }
  }

  const mergeInboxItem = async (item: InboxItem, target: InboxItem) => {
    if (!agentId) return
    setBusy(`merge-${item.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/inbox/${item.id}/merge`, {
        method: 'POST',
        body: JSON.stringify({ targetId: target.id }),
      })
      toast.success('重复事件已归并', { description: '原事件已归档保留，摘要与来源已合并到目标事件。' })
      await loadData(agentId)
    } catch (error) {
      toast.error('归并失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const addConnector = async () => {
    if (!agentId || !connectorForm.name.trim() || !connectorForm.url.trim()) {
      toast.error('请填写连接器名称和地址')
      return
    }
    setBusy('add-connector')
    try {
      await api(`/api/agents/${agentId}/personal/connectors`, {
        method: 'POST',
        body: JSON.stringify(connectorForm),
      })
      const oauthEnabled = Boolean(connectorForm.refreshToken.trim() && connectorForm.tokenEndpoint.trim())
      toast.success('连接器已添加', {
        description: connectorForm.type === 'email'
          ? oauthEnabled
            ? '邮件会在下一轮同步进入收件箱，访问令牌将自动续期。'
            : '邮件会在下一轮同步进入收件箱。'
          : connectorForm.type === 'mcp'
            ? 'MCP 邮件工具会在下一轮同步把邮箱变更送入收件箱。'
          : '日历事件会在下一轮同步进入收件箱。',
      })
      setShowConnectorForm(false)
      setConnectorForm({
        name: '',
        url: '',
        type: 'ical',
        token: '',
        refreshToken: '',
        tokenEndpoint: '',
        clientId: '',
        clientSecret: '',
        mcpTool: '',
      })
      await loadData(agentId)
    } catch (error) {
      toast.error('添加连接器失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const connectorAction = async (connector: PersonalConnector, action: 'sync' | 'toggle' | 'delete') => {
    if (!agentId) return
    setBusy(`connector-${connector.id}`)
    try {
      if (action === 'sync') {
        const result = await api<{ imported?: number; error?: string }>(
          `/api/agents/${agentId}/personal/connectors/${connector.id}/sync`,
          { method: 'POST' }
        )
        if (result.error) toast.error('同步失败', { description: result.error })
        else {
          const unit = connector.type === 'ical' ? '个日历事件' : '封邮件'
          toast.success('同步完成', { description: `导入 ${result.imported || 0} ${unit}。` })
        }
      } else if (action === 'toggle') {
        await api(`/api/agents/${agentId}/personal/connectors/${connector.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: !connector.enabled }),
        })
      } else {
        await api(`/api/agents/${agentId}/personal/connectors/${connector.id}`, { method: 'DELETE' })
        toast.success('连接器已删除')
      }
      await loadData(agentId)
    } catch (error) {
      toast.error('连接器操作失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const toggleConnectorHistoryArchive = async () => {
    if (!agentId) return
    const nextArchived = !connectorHistoryArchived
    setBusy('connector-history')
    try {
      const result = await api<{ entries: ConnectorSyncHistoryEntry[] }>(
        `/api/agents/${agentId}/personal/connectors/history?limit=10${nextArchived ? '&archived=1' : ''}`
      )
      setConnectorHistoryArchived(nextArchived)
      setConnectorHistory(result.entries)
    } catch (error) {
      toast.error('加载归档记录失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const createWebhook = async () => {
    if (!agentId) return
    setWebhookBusy('create')
    try {
      const result = await api<{ secret: WebhookSecret & { secret: string; masked: string } }>(
        `/api/agents/${agentId}/personal/webhooks`,
        { method: 'POST', body: JSON.stringify({ label: webhookLabel }) }
      )
      setWebhookSecretCreated(result.secret.secret)
      setWebhookLabel('')
      setShowWebhookForm(false)
      await loadData(agentId)
      toast.success('Webhook 密钥已创建', { description: '密钥只显示一次，请立即保存。' })
    } catch (error) {
      toast.error('创建 Webhook 密钥失败', { description: (error as Error).message })
    } finally {
      setWebhookBusy('')
    }
  }

  const revokeWebhook = async (secretId: string) => {
    if (!agentId) return
    setWebhookBusy(secretId)
    try {
      await api(`/api/agents/${agentId}/personal/webhooks/${secretId}`, { method: 'DELETE' })
      setWebhookSecretCreated('')
      await loadData(agentId)
      toast.success('Webhook 密钥已撤销')
    } catch (error) {
      toast.error('撤销 Webhook 密钥失败', { description: (error as Error).message })
    } finally {
      setWebhookBusy('')
    }
  }

  const togglePushEvent = (key: string) => {
    setPushEvents((events) => (
      events.includes(key) ? events.filter((item) => item !== key) : [...events, key]
    ))
  }

  const toggleChannelEvent = async (channel: PushChannel, key: string) => {
    if (!agentId) return
    const current = Array.isArray(channel.events) ? channel.events : []
    const next = current.includes(key)
      ? current.filter((item) => item !== key)
      : [...current, key]
    if (next.length === 0) {
      toast.error('至少保留一个订阅事件')
      return
    }
    setPushBusy(`events-${channel.id}`)
    try {
      await api(`/api/agents/${agentId}/personal/push-channels/${channel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ events: next }),
      })
      await loadData(agentId)
    } catch (error) {
      toast.error('更新订阅事件失败', { description: (error as Error).message })
    } finally {
      setPushBusy('')
    }
  }

  const createPushChannel = async () => {
    if (!agentId) return
    if (!pushName.trim() || !pushUrl.trim()) {
      toast.error('请填写推送通道名称与地址')
      return
    }
    setPushBusy('create')
    try {
      const result = await api<{ channel: PushChannel; secret: string }>(
        `/api/agents/${agentId}/personal/push-channels`,
        { method: 'POST', body: JSON.stringify({ name: pushName, url: pushUrl, events: pushEvents }) }
      )
      setPushSecretCreated(result.secret)
      setPushName('')
      setPushUrl('')
      setShowPushForm(false)
      await loadData(agentId)
      toast.success('推送通道已创建', { description: '签名密钥只显示一次，请立即保存。' })
    } catch (error) {
      toast.error('创建推送通道失败', { description: (error as Error).message })
    } finally {
      setPushBusy('')
    }
  }

  const pushChannelAction = async (channel: PushChannel, action: 'toggle' | 'delete' | 'test') => {
    if (!agentId) return
    setPushBusy(`${action}-${channel.id}`)
    try {
      if (action === 'toggle') {
        await api(`/api/agents/${agentId}/personal/push-channels/${channel.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: !channel.enabled }),
        })
        await loadData(agentId)
        toast.success(channel.enabled ? '推送通道已暂停' : '推送通道已启用')
      } else if (action === 'delete') {
        await api(`/api/agents/${agentId}/personal/push-channels/${channel.id}`, { method: 'DELETE' })
        setPushSecretCreated('')
        await loadData(agentId)
        toast.success('推送通道已删除')
      } else {
        await api(`/api/agents/${agentId}/personal/push-channels/${channel.id}/test`, { method: 'POST' })
        await loadData(agentId)
        toast.success('测试推送已发送')
      }
    } catch (error) {
      toast.error(action === 'test' ? '测试推送失败' : '操作推送通道失败', {
        description: (error as Error).message,
      })
    } finally {
      setPushBusy('')
    }
  }

  const loadPushHistory = async (channelId: string, eventFilter = pushHistoryEvent) => {
    if (!agentId) return
    setPushHistoryBusy(channelId)
    try {
      const suffix = eventFilter ? `&event=${encodeURIComponent(eventFilter)}` : ''
      const result = await api<{ deliveries: PushDeliveryItem[] }>(
        `/api/agents/${agentId}/personal/push-channels/${channelId}/deliveries?limit=20${suffix}`
      )
      setPushHistoryItems(result.deliveries)
      setPushHistoryChannelId(channelId)
    } catch (error) {
      toast.error('加载投递历史失败', { description: (error as Error).message })
    } finally {
      setPushHistoryBusy('')
    }
  }

  const togglePushHistory = (channelId: string) => {
    if (pushHistoryChannelId === channelId) {
      setPushHistoryChannelId('')
      setPushHistoryItems([])
      return
    }
    void loadPushHistory(channelId)
  }

  const selectPushHistoryEvent = (event: string) => {
    setPushHistoryEvent(event)
    if (pushHistoryChannelId) void loadPushHistory(pushHistoryChannelId, event)
  }

  const retryPushDelivery = async (channelId: string, deliveryId: string) => {
    if (!agentId) return
    setPushHistoryBusy(deliveryId)
    try {
      const result = await api<{ delivered: boolean; error?: string }>(
        `/api/agents/${agentId}/personal/push-channels/${channelId}/deliveries`,
        { method: 'POST', body: JSON.stringify({ deliveryId }) }
      )
      if (result.delivered) toast.success('已重新投递成功')
      else toast.error('重发未成功', { description: result.error || '稍后会自动重试' })
      await loadPushHistory(channelId)
      await loadData(agentId)
    } catch (error) {
      toast.error('重发失败', { description: (error as Error).message })
    } finally {
      setPushHistoryBusy('')
    }
  }

  const saveQuietHours = async (next: QuietHoursConfig) => {
    if (!agentId) return
    setQuietHoursBusy(true)
    try {
      const result = await api<{ quietHours: QuietHoursConfig }>(
        `/api/agents/${agentId}/personal/quiet-hours`,
        { method: 'PUT', body: JSON.stringify(next) }
      )
      setQuietHours(result.quietHours)
      toast.success(next.enabled ? '免打扰时段已开启' : '免打扰时段已关闭')
    } catch (error) {
      toast.error('保存免打扰设置失败', { description: (error as Error).message })
    } finally {
      setQuietHoursBusy(false)
    }
  }

  const saveDailyPlanConfig = async (next: DailyPlanConfig) => {
    if (!agentId) return
    setDailyPlanConfigBusy(true)
    try {
      const result = await api<{ config: DailyPlanConfig }>(
        `/api/agents/${agentId}/personal/daily-plan/prefs`,
        { method: 'PUT', body: JSON.stringify(next) }
      )
      setDailyPlanConfig(result.config)
      toast.success('每日计划投递设置已保存')
    } catch (error) {
      toast.error('保存每日计划设置失败', { description: (error as Error).message })
    } finally {
      setDailyPlanConfigBusy(false)
    }
  }

  const exportPersonalPreferences = async () => {
    setBusy('export-preferences')
    try {
      const data = await api<unknown>('/api/personal/preferences')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `tagent-personal-preferences-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      toast.success('偏好已导出', { description: '可在其他设备导入该 JSON 恢复设置。' })
    } catch (error) {
      toast.error('导出偏好失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const importPersonalPreferences = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy('import-preferences')
    try {
      const parsed = JSON.parse(await file.text()) as unknown
      const result = await api<{ imported: string[]; skipped: string[] }>('/api/personal/preferences', {
        method: 'PUT',
        body: JSON.stringify(parsed),
      })
      toast.success('偏好已导入', {
        description: `写入 ${result.imported.length} 项${result.skipped.length > 0 ? `，跳过 ${result.skipped.length} 项无权智能体的静音` : ''}`,
      })
      if (agentId) await loadData(agentId)
    } catch (error) {
      toast.error('导入偏好失败', { description: (error as Error).message })
    } finally {
      setBusy('')
    }
  }

  const submitReviewFeedback = async (helpfull: boolean) => {
    if (!agentId || !review) return
    setReviewFeedbackBusy(true)
    try {
      await api(`/api/agents/${agentId}/personal/review/feedback`, {
        method: 'POST',
        body: JSON.stringify({ reviewDateKey: review.generatedAt.slice(0, 10), helpfull }),
      })
      await loadData(agentId)
      toast.success('反馈已记录', { description: helpfull ? '下周重点会参考本次反馈。' : '下次复盘将只保留最高优先级重点。' })
    } catch (error) {
      toast.error('提交反馈失败', { description: (error as Error).message })
    } finally {
      setReviewFeedbackBusy(false)
    }
  }

  if (loading && agents.length === 0) {
    return <div className="grid gap-4 lg:grid-cols-3">{[0, 1, 2].map((item) => <Skeleton key={item} className="h-40" />)}</div>
  }

  const patrolRecommendation = insights?.patrol.recommendation ?? null
  const patrolRecommendationConfidence = patrolRecommendation
    ? Math.max(
        patrolRecommendation.confidence,
        patrolRecommendation.archive.confidence,
        patrolRecommendation.task.confidence,
        ...patrolRecommendation.sources.map((source) => source.confidence)
      )
    : 0
  const patrolAdoptionConfidence = patrolRecommendation
    ? inboxPatrolRecommendationConfidence(patrolRecommendation)
    : 0
  const patrolPolicyPatch = patrolRecommendation
    ? buildInboxPatrolPolicyPatch(patrolRecommendation)
    : null
  const activePatrolExperiment = insights?.patrol.experiment?.active ?? null
  const activePatrolSeries = activePatrolExperiment?.evaluation.series ?? null
  const activePatrolCandidateId = activePatrolSeries?.recommendedCandidateId
    || activePatrolSeries?.selectedCandidateId
    || ''
  const activePatrolCandidatePolicy = activePatrolExperiment?.experiment.candidates
    ?.find((candidate) => candidate.id === activePatrolCandidateId)?.policy
    ?? activePatrolExperiment?.experiment.candidatePolicy

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-blue-500/20 bg-gradient-to-br from-blue-500/10 via-cyan-500/5 to-transparent p-5 sm:p-6">
        <div className="absolute right-6 top-4 h-32 w-32 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 text-white shadow-lg shadow-blue-500/20">
              <UserRound className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">Personal Agent 工作台</h2>
                <Badge variant="secondary" className="bg-blue-500/10 text-blue-600 dark:text-blue-400">持续运行</Badge>
              </div>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                汇总今天最值得处理的事，并把跨天目标拆成可验证步骤在后台推进。重要动作仍由你确认。
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={agentId}
              onChange={(event) => changeAgent(event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-3 text-sm"
              aria-label="选择 Personal Agent"
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}{agent.type === 'personal' ? ' · Personal' : ''}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLoading(true)
                void loadData(agentId)
              }}
              disabled={!agentId || loading}
            >
              <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', loading && 'animate-spin')} />
              刷新
            </Button>
            <Button size="sm" onClick={() => setView('chat')} disabled={!agentId}>
              <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
              和 {currentAgent?.name || '助理'} 对话
            </Button>
          </div>
        </div>
      </section>

      <PersonalCommandBar agentId={agentId} agentName={currentAgent?.name} />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        {[
          { label: '逾期任务', value: brief?.counts.overdueTasks || 0, icon: AlertTriangle, tone: 'text-red-500' },
          { label: '待审批', value: brief?.counts.pendingApprovals || 0, icon: CheckCircle2, tone: 'text-amber-500' },
          { label: '24h 提醒', value: brief?.counts.upcomingReminders || 0, icon: Clock3, tone: 'text-blue-500' },
          { label: '持续任务', value: brief?.counts.activeTaskLoops || 0, icon: RefreshCw, tone: 'text-violet-500' },
          { label: '长期目标', value: brief?.counts.activeGoals || 0, icon: Target, tone: 'text-cyan-500' },
          { label: '收件箱', value: brief?.counts.inboxItems || 0, icon: Inbox, tone: 'text-orange-500' },
        ].map((item) => (
          <Card key={item.label} className="shadow-none">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <div className="text-xs text-muted-foreground">{item.label}</div>
                <div className="mt-1 text-2xl font-semibold">{item.value}</div>
              </div>
              <item.icon className={cn('h-5 w-5', item.tone)} />
            </CardContent>
          </Card>
        ))}
      </section>

      {insights && (
        <section>
          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <TrendingUp className="h-4 w-4 text-emerald-500" />
                  个人数据飞轮
                </CardTitle>
                <CardDescription>
                  最近 {insights.windowDays} 天 · {new Date(insights.generatedAt).toLocaleString('zh-CN')}，完成与跳过反馈会自动回流下一轮评估
                </CardDescription>
              </div>
              <div className="flex items-center gap-1.5">
                {insights.dailyPlan.trend.map((day) => (
                  <div key={day.dateKey} className="flex flex-col items-center gap-1" title={`${day.dateKey} · ${day.outcome === 'done' ? '完成' : day.outcome === 'skip' ? '跳过' : day.delivered ? '待反馈' : '未投递'}`}>
                    <div
                      className={cn(
                        'h-8 w-5 rounded-sm',
                        day.outcome === 'done' && 'bg-emerald-500/70',
                        day.outcome === 'skip' && 'bg-orange-400/60',
                        day.outcome === 'pending' && day.delivered && 'bg-muted-foreground/30',
                        !day.delivered && 'border border-dashed border-border'
                      )}
                    />
                    <span className="text-[8px] text-muted-foreground">{day.dateKey.slice(8)}</span>
                  </div>
                ))}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
                {[
                  { label: '计划完成率', value: `${insights.dailyPlan.completionRate}%` },
                  { label: '完成 / 跳过', value: `${insights.dailyPlan.done} / ${insights.dailyPlan.skipped}` },
                  { label: '已转任务', value: insights.inbox.convertedToTasks },
                  { label: '巡检自动应用', value: insights.patrol.autoApplied },
                  { label: '静音步骤', value: insights.schedule.activeMutes },
                  { label: '待进化候选', value: insights.flywheel.pendingCandidates },
                ].map((metric) => (
                  <div key={metric.label} className="rounded-md border border-border/60 px-3 py-2">
                    <div className="text-[10px] text-muted-foreground">{metric.label}</div>
                    <div className="mt-0.5 text-lg font-semibold">{metric.value}</div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <Badge
                  variant={insights.weekly.riskLevel === 'risk' ? 'destructive' : 'outline'}
                  className={cn(
                    'h-4 px-1.5 text-[9px]',
                    insights.weekly.riskLevel === 'watch' && 'border-amber-500/40 text-amber-600 dark:text-amber-400'
                  )}
                >
                  {insights.weekly.riskLevel === 'risk'
                    ? '完成率风险'
                    : insights.weekly.riskLevel === 'watch'
                      ? '需要关注'
                      : '走势平稳'}
                </Badge>
                {insights.patrol.runs > 0 && (
                  <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                    巡检采用率 {insights.patrol.autoApplyRate}%
                    {' '}· 待处理 {insights.patrol.waiting}
                  </Badge>
                )}
                <span className="text-muted-foreground">
                  本周完成率 {insights.weekly.current.completionRate}%（完成 {insights.weekly.current.done} / 跳过 {insights.weekly.current.skipped}）
                  · 上周 {insights.weekly.previous.completionRate}%
                  {insights.weekly.current.done + insights.weekly.current.skipped > 0
                    && insights.weekly.previous.done + insights.weekly.previous.skipped > 0
                    && ` · 变化 ${insights.weekly.completionRateDelta > 0 ? '+' : ''}${insights.weekly.completionRateDelta} 个百分点`}
                </span>
              </div>
              {insights.weekly.message && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">{insights.weekly.message}</p>
              )}
              <ul className="space-y-1">
                {insights.insights.map((line) => (
                  <li key={line} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                    <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />
                    {line}
                  </li>
                ))}
              </ul>
              {insights.flywheel.byCategory.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {insights.flywheel.byCategory.map((row) => (
                    <Badge key={row.category} variant="outline" className="h-4 px-1.5 text-[9px]">
                      {row.category} · {row.count}
                    </Badge>
                  ))}
                </div>
              )}
              {insights.flywheel.recent.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-muted-foreground">待确认候选</p>
                  {insights.flywheel.recent.map((candidate) => (
                    <div key={candidate.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 px-2 py-1.5 text-[11px]">
                      <Badge variant="outline" className="h-4 px-1.5 text-[9px]">{candidate.category}</Badge>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">{candidate.summary}</span>
                      <Button
                        size="sm"
                        className="h-6 text-[10px]"
                        onClick={() => void reviewFlywheelCandidate(candidate.id, 'accept')}
                        disabled={busy === `candidate-${candidate.id}-accept`}
                      >
                        接受
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 text-[10px]"
                        onClick={() => void reviewFlywheelCandidate(candidate.id, 'reject')}
                        disabled={busy === `candidate-${candidate.id}-reject`}
                      >
                        拒绝
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      )}

      {(insights?.preferenceMemory || insights?.preferenceReplay) && (
        <section>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BrainCircuit className="h-4 w-4 text-violet-500" />
                偏好因果记忆
              </CardTitle>
              <CardDescription>
                最近 {insights.preferenceMemory?.windowDays ?? insights.preferenceReplay?.windowDays ?? 30} 天 · 由每日计划反馈、周复盘、巡检与明确纠正推导，不修改用户明文设定
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {insights.preferenceMemory && (
                <>
                  <p className="text-xs text-muted-foreground">{insights.preferenceMemory.summary}</p>
                  {insights.preferenceMemory.signals.slice(0, 5).map((signal) => (
                    <div key={signal.id} className="rounded-md border border-border/60 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">{signal.label}</Badge>
                        <Badge
                          variant={signal.status === 'negative' ? 'destructive' : 'outline'}
                          className={cn(
                            'h-4 px-1.5 text-[9px]',
                            signal.status === 'positive' && 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
                            signal.status === 'mixed' && 'border-amber-500/40 text-amber-600 dark:text-amber-400'
                          )}
                        >
                          {PREFERENCE_STATUS_LABEL[signal.status] || signal.status} · {signal.confidence}%
                        </Badge>
                        <span className="text-[10px] text-muted-foreground">
                          样本 {signal.sampleSize} · 支持率 {signal.supportRate}%
                        </span>
                      </div>
                      <p className="mt-1 text-xs">{signal.statement}</p>
                      {signal.evidence.length > 0 && (
                        <div className="mt-1 space-y-0.5">
                          {signal.evidence.slice(0, 3).map((evidence, index) => (
                            <p key={`${signal.id}-evidence-${index}`} className="text-[10px] text-muted-foreground">
                              · {evidence.summary}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {insights.preferenceMemory.clarifications.length > 0 && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2">
                      <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">待主动澄清</p>
                      {insights.preferenceMemory.clarifications.map((clarification) => (
                        <div key={clarification.id} className="mt-1 text-[11px]">
                          <p>{clarification.question}</p>
                          <p className="text-[10px] text-muted-foreground">{clarification.reason}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              {insights.preferenceReplay && (
                <div className="rounded-md border border-border/60 bg-muted/20 px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-medium">离线回放与影子执行</p>
                    <span className="text-[10px] text-muted-foreground">
                      影子执行 {insights.preferenceReplay.shadow.runs} 次 · 一致率 {insights.preferenceReplay.shadow.agreementRate}%
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    {insights.preferenceReplay.summary}
                  </p>
                  <div className="mt-1.5 space-y-1.5">
                    {insights.preferenceReplay.replays.map((replay) => (
                      <div key={replay.kind} className="text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="h-4 px-1.5 text-[9px]">{replay.label}</Badge>
                          <Badge
                            variant={replay.verdict === 'not_beneficial' ? 'destructive' : 'outline'}
                            className={cn(
                              'h-4 px-1.5 text-[9px]',
                              replay.verdict === 'promising' && 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
                              replay.verdict === 'inconclusive' && 'border-amber-500/40 text-amber-600 dark:text-amber-400'
                            )}
                          >
                            {REPLAY_VERDICT_LABEL[replay.verdict] || replay.verdict} · {replay.confidence}%
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">
                            回放 {replay.judgedDays}/{replay.totalJudgedDays} 天（一致 {replay.matchedDays} / 不一致 {replay.mismatchDays}）
                          </span>
                        </div>
                        <p className="mt-0.5 text-muted-foreground">{replay.statement}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      )}

      {insights?.goalReplay && (
        <section>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Target className="h-4 w-4 text-cyan-500" />
                目标推进离线回放
              </CardTitle>
              <CardDescription>
                最近 {insights.goalReplay.windowDays} 天 · 走步式配对回放目标步骤执行记录，仅对证据不足或成功率偏低的目标暂缓自动推进
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-xs text-muted-foreground">{insights.goalReplay.summary}</p>
              {insights.goalReplay.replays.length === 0 && (
                <p className="text-[11px] text-muted-foreground">
                  目标步骤完成后会回流到回放，积累 8 次判定后给出门控结论。
                </p>
              )}
              {insights.goalReplay.replays.map((replay) => (
                <div key={replay.goalId} className="rounded-md border border-border/60 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium">{replay.goalTitle}</span>
                    <Badge
                      variant={replay.gate === 'block' ? 'destructive' : 'outline'}
                      className={cn(
                        'h-4 px-1.5 text-[9px]',
                        replay.gate === 'allow' && 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
                        replay.gate === 'confirm' && 'border-amber-500/40 text-amber-600 dark:text-amber-400'
                      )}
                    >
                      {GOAL_GATE_LABEL[replay.gate] || replay.gate} · {replay.gateConfidence}%
                    </Badge>
                    <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                      {REPLAY_VERDICT_LABEL[replay.verdict] || replay.verdict}
                    </Badge>
                    <span className="text-[10px] text-muted-foreground">
                      判定 {replay.judgedAttempts}/{replay.totalAttempts} 次（一致 {replay.matchedAttempts} / 不一致 {replay.mismatchAttempts}）· 成功率 {replay.successRate}%
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{replay.statement}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      )}

      {insights?.reminderReplay && (
        <section>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarClock className="h-4 w-4 text-blue-500" />
                提醒频率离线回放
              </CardTitle>
              <CardDescription>
                最近 {insights.reminderReplay.windowDays} 天 · 走步式配对回放周复盘投递频率，降频未显示收益时拦截自动降频
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-xs text-muted-foreground">{insights.reminderReplay.summary}</p>
              {insights.reminderReplay.replays.map((replay) => (
                <div key={replay.kind} className="rounded-md border border-border/60 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="h-4 px-1.5 text-[9px]">{replay.label}</Badge>
                    <Badge
                      variant={replay.verdict === 'not_beneficial' ? 'destructive' : 'outline'}
                      className={cn(
                        'h-4 px-1.5 text-[9px]',
                        replay.verdict === 'promising' && 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
                        replay.verdict === 'inconclusive' && 'border-amber-500/40 text-amber-600 dark:text-amber-400'
                      )}
                    >
                      {REPLAY_VERDICT_LABEL[replay.verdict] || replay.verdict} · {replay.confidence}%
                    </Badge>
                    <span className="text-[10px] text-muted-foreground">
                      判定 {replay.judgedDays}/{replay.totalReviews} 周（一致 {replay.matchedDays} / 不一致 {replay.mismatchDays}）· 覆盖 {replay.coverage}%
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{replay.statement}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      )}

      {nextActions.length > 0 && (
        <section>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-violet-500" />
                下一步行动
              </CardTitle>
              <CardDescription>
                由简报、目标、排期与飞轮数据本地推导；执行前服务端会重新校验并写入审计
                {snoozedActions > 0 && ` · ${snoozedActions} 条已延后`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {nextActions.map((action) => (
                <div
                  key={action.id}
                  className="flex flex-wrap items-start gap-2 rounded-md border border-border/60 px-3 py-2"
                >
                  <Badge
                    variant={action.priority === 'urgent' ? 'destructive' : 'outline'}
                    className={cn(
                      'mt-0.5 h-4 px-1.5 text-[9px]',
                      action.priority === 'high' && 'border-amber-500/40 text-amber-600 dark:text-amber-400'
                    )}
                  >
                    {action.priority === 'urgent'
                      ? '紧急'
                      : action.priority === 'high'
                        ? '高'
                        : action.priority === 'medium'
                          ? '中'
                          : '低'}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{action.title}</p>
                    <p className="text-[11px] text-muted-foreground">{action.detail}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-[11px]"
                    onClick={() => void snoozeNextAction(action)}
                    disabled={busy === `action-${action.id}`}
                  >
                    <Clock3 className="mr-1 h-3 w-3" />
                    延后
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    onClick={() => void runPersonalAction(action)}
                    disabled={busy === `action-${action.id}`}
                  >
                    {busy === `action-${action.id}`
                      ? <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                      : <Play className="mr-1 h-3 w-3" />}
                    执行
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="space-y-5">
          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4 text-blue-500" />
                  今日简报
                </CardTitle>
                <CardDescription>
                  {brief ? `未来 ${brief.windowHours} 小时 · ${new Date(brief.generatedAt).toLocaleString('zh-CN')}` : '正在生成'}
                </CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void deliverDailyPlan()}
                disabled={!agentId || busy === 'daily-plan'}
              >
                {busy === 'daily-plan'
                  ? <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                  : <Inbox className="mr-1 h-3 w-3" />}
                投递到收件箱
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {todayPlan && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 p-3 text-xs">
                  <span className="text-muted-foreground">
                    {!todayPlan.plan
                      ? '今日计划尚未投递，可按投递设置自动送达或手动补发。'
                      : todayPlan.plan.feedback?.action === 'done'
                        ? '今日计划已完成，反馈已回流数据飞轮。'
                        : todayPlan.plan.feedback?.action === 'skip'
                          ? '今日计划已跳过，反馈已回流数据飞轮。'
                          : '今日计划已投递到收件箱，完成后记得反馈。'}
                  </span>
                  {todayPlan.plan && !todayPlan.plan.feedback && (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        className="h-7 text-[11px]"
                        onClick={() => void submitDailyPlanFeedback('done')}
                        disabled={busy === 'daily-plan-done'}
                      >
                        <CheckCircle2 className="mr-1 h-3 w-3" />完成计划
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-[11px]"
                        onClick={() => void submitDailyPlanFeedback('skip')}
                        disabled={busy === 'daily-plan-skip'}
                      >
                        跳过
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {todayPlan?.plan && (
                (todayPlan.plan.preferenceSignals?.length ?? 0) > 0
                || todayPlan.plan.clarification
                || typeof todayPlan.plan.planConfidence === 'number'
              ) && (
                <div className="space-y-1.5 rounded-lg border border-border/60 bg-background/40 p-3 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">计划来源置信度</span>
                    {typeof todayPlan.plan.planConfidence === 'number' && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                        {todayPlan.plan.planConfidence}%
                      </Badge>
                    )}
                    {(todayPlan.plan.preferenceSignals || []).map((signal) => (
                      <Badge key={signal.id} variant="outline" className="h-4 px-1.5 text-[9px]">
                        {signal.label} · {PREFERENCE_STATUS_LABEL[signal.status] || signal.status} · 样本 {signal.sampleSize}
                      </Badge>
                    ))}
                  </div>
                  {(todayPlan.plan.preferenceSignals || []).slice(0, 2).map((signal) => (
                    <p key={`${signal.id}-statement`} className="text-muted-foreground">
                      {signal.statement}
                    </p>
                  ))}
                  {todayPlan.plan.clarification && (
                    <p className="text-amber-600 dark:text-amber-400">
                      待澄清：{todayPlan.plan.clarification.question}
                    </p>
                  )}
                </div>
              )}
              {brief?.nextActions.map((action) => (
                <div key={action} className="flex items-start gap-2 rounded-lg border border-blue-500/15 bg-blue-500/5 p-3 text-sm">
                  <Target className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                  <span>{action}</span>
                </div>
              ))}
              <div className="space-y-2">
                {(brief?.attention || []).map((item) => {
                  const meta = KIND_META[item.kind]
                  return (
                    <div key={`${item.kind}-${item.id}`} className="flex items-start gap-3 rounded-lg border border-border/60 p-3">
                      <meta.icon className={cn('mt-0.5 h-4 w-4 shrink-0', meta.color)} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{item.title}</span>
                          {item.overdue && <Badge variant="destructive" className="h-4 px-1.5 text-[9px]">已逾期</Badge>}
                          <Badge variant="outline" className="h-4 px-1.5 text-[9px]">{meta.label}</Badge>
                        </div>
                        {item.detail && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{item.detail}</p>}
                        <div className="mt-1.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                          <CalendarClock className="h-3 w-3" />
                          {formatTime(item.dueAt)} · {PRIORITY_LABEL[item.priority]}
                        </div>
                        {item.kind === 'task_loop' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="mt-2 h-7 text-[11px]"
                            onClick={async () => {
                              try {
                                await api(`/api/task-loops/${item.id}/resume`, { method: 'POST' })
                                toast.success('任务已从断点继续执行')
                                if (agentId) await loadData(agentId)
                              } catch (error) {
                                toast.error('恢复任务失败', { description: (error as Error).message })
                              }
                            }}
                          >
                            <Play className="mr-1 h-3 w-3" />
                            从断点继续
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
                {brief && brief.attention.length === 0 && (
                  <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                    今天没有紧急事项，可以专注长期目标。
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Inbox className="h-4 w-4 text-orange-500" />
                统一收件箱
              </CardTitle>
              <CardDescription>邮件、IM、日历、文档和人工事件汇入同一处待处理队列</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2 rounded-lg border border-sky-500/20 bg-sky-500/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">每日主动巡检</p>
                    <p className="text-[10px] text-muted-foreground">
                      每天 08:00 后自动分诊高优收件并把待确认建议汇总成一条“巡检摘要”推送；默认不会自动发送、归档或执行。
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={runInboxPatrol} disabled={patrolBusy}>
                      <RefreshCw className="mr-1 h-3 w-3" />立即巡检
                    </Button>
                    <Button
                      size="sm"
                      onClick={applyInboxPatrol}
                      disabled={
                        patrolBusy
                        || !inboxPatrol
                        || (inboxPatrol.pendingConfirm.length === 0
                          && inboxPatrol.applyCandidates.length === 0)
                      }
                    >
                      <CheckCircle2 className="mr-1 h-3 w-3" />确认应用
                    </Button>
                  </div>
                </div>
                {inboxPatrol ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-muted-foreground">
                      最近巡检 {formatTime(inboxPatrol.ranAt)} · 扫描 {inboxPatrol.scanned} 条高优事件 · 新分诊 {inboxPatrol.triaged} 条
                      {inboxPatrol.applyCandidates.length > 0
                        ? ` · 可应用 ${inboxPatrol.applyCandidates.length} 条`
                        : ''}
                      {inboxPatrol.failed > 0 ? ` · 失败 ${inboxPatrol.failed} 条` : ''}
                      {inboxPatrol.remainingUntriaged > 0 ? ` · 待下轮 ${inboxPatrol.remainingUntriaged} 条` : ''}
                      {inboxPatrol.pushed ? ' · 已推送摘要' : ''}
                    </p>
                    {inboxPatrol.pendingConfirm.length > 0 ? (
                      <div className="space-y-1">
                        {inboxPatrol.pendingConfirm.map((item) => (
                          <div key={item.itemId} className="flex flex-wrap items-center gap-2 text-[11px]">
                            <Badge variant="secondary" className="h-4 px-1.5 text-[9px]">
                              {INBOX_TRIAGE_ACTION_LABEL[item.actionType]}
                            </Badge>
                            <span>{item.title}</span>
                            <span className="text-muted-foreground">{PRIORITY_LABEL[item.priority]}</span>
                            {item.hasReplyDraft && (
                              <Badge variant="outline" className="h-4 px-1.5 text-[9px]">含回复草稿</Badge>
                            )}
                          </div>
                        ))}
                        <p className="text-[10px] text-muted-foreground">
                          确认应用会把“转任务”建议批量转为任务；回复、合并与静音仍由你手动确认。
                        </p>
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">当前没有待确认的分诊建议。</p>
                    )}
                    {inboxPatrol.autoApplied && (
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                        已按策略自动应用 {inboxPatrol.autoApplied.processed} 条
                        {inboxPatrol.autoApplied.archived > 0 ? ` · 归档 ${inboxPatrol.autoApplied.archived}` : ''}
                        {inboxPatrol.autoApplied.tasksCreated > 0 ? ` · 转任务 ${inboxPatrol.autoApplied.tasksCreated}` : ''}
                        {inboxPatrol.autoApplied.failed > 0 ? ` · 失败 ${inboxPatrol.autoApplied.failed}` : ''}
                      </p>
                    )}
                    {inboxPatrolHistory.length > 1 && (
                      <div className="space-y-1 border-t border-border/60 pt-1.5">
                        <p className="text-[10px] text-muted-foreground">最近巡检历史</p>
                        {inboxPatrolHistory.slice(0, 5).map((entry) => (
                          <div
                            key={`${entry.dateKey}-${entry.ranAt}`}
                            className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground"
                          >
                            <span>{entry.dateKey}</span>
                            <span>扫描 {entry.scanned}</span>
                            <span>新分诊 {entry.triaged}</span>
                            <span>待确认 {entry.pendingConfirm.length}</span>
                            <span>可应用 {entry.applyCandidates.length}</span>
                            {entry.autoApplied && <span>自动应用 {entry.autoApplied.processed}</span>}
                            {entry.pushed && <span>已推送</span>}
                          </div>
                        ))}
                      </div>
                    )}
                    {(inboxPatrol.appliedItems?.length ?? 0) > 0 && (
                      <div className="space-y-1 border-t border-border/60 pt-1.5">
                        <p className="text-[10px] text-muted-foreground">最近应用轨迹</p>
                        {[...(inboxPatrol.appliedItems ?? [])].slice(-3).reverse().map((item) => (
                          <div
                            key={`${item.itemId}-${item.mode}-${item.at}`}
                            className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground"
                          >
                            <Badge
                              variant={item.error ? 'destructive' : 'secondary'}
                              className="h-4 px-1.5 text-[9px]"
                            >
                              {item.error ? '失败' : item.mode === 'automatic' ? '自动' : '手动'}
                            </Badge>
                            <span>{item.itemId}</span>
                            <span>
                              {item.action === 'archived'
                                ? '归档'
                                : item.action === 'snoozed'
                                  ? '静音'
                                  : '转任务'}
                            </span>
                            <span>{formatTime(item.at)}</span>
                            {item.error && <span className="truncate">{item.error}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    尚无巡检记录，可点击“立即巡检”生成待确认摘要。
                  </p>
                )}
                <div className="space-y-2 border-t border-border/60 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium">巡检自动应用策略</p>
                      <p className="text-[10px] text-muted-foreground">
                        开启后，每日巡检仅自动处理达到优先级门槛的归档/转任务建议，并回流 RSI 评估候选；回复、合并与静音始终需要人工确认。当前 v{patrolPolicy.version}。
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={patrolPolicy.enabled ? 'secondary' : 'outline'}
                      onClick={() => void savePatrolPolicy({ ...patrolPolicy, enabled: !patrolPolicy.enabled })}
                      disabled={patrolPolicyBusy}
                    >
                      {patrolPolicy.enabled ? '已开启' : '已关闭'}
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={patrolPolicy.autoArchive}
                        onChange={(event) => setPatrolPolicy((config) => ({
                          ...config, autoArchive: event.target.checked,
                        }))}
                      />
                      自动归档
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={patrolPolicy.autoTask}
                        onChange={(event) => setPatrolPolicy((config) => ({
                          ...config, autoTask: event.target.checked,
                        }))}
                      />
                      自动转任务
                    </label>
                    <select
                      value={patrolPolicy.minPriority}
                      onChange={(event) => setPatrolPolicy((config) => ({
                        ...config,
                        minPriority: event.target.value as InboxPatrolPolicy['minPriority'],
                      }))}
                      className="h-7 rounded border border-border bg-background px-1 text-[11px]"
                    >
                      <option value="urgent">紧急及以上</option>
                      <option value="high">高及以上</option>
                      <option value="medium">中及以上</option>
                      <option value="low">全部优先级</option>
                    </select>
                    <span className="text-muted-foreground">归档</span>
                    <select
                      value={patrolPolicy.archiveMinPriority ?? patrolPolicy.minPriority}
                      onChange={(event) => setPatrolPolicy((config) => ({
                        ...config,
                        archiveMinPriority: event.target.value as InboxPatrolPolicy['archiveMinPriority'],
                      }))}
                      className="h-7 rounded border border-border bg-background px-1 text-[11px]"
                    >
                      <option value="urgent">紧急及以上</option>
                      <option value="high">高及以上</option>
                      <option value="medium">中及以上</option>
                      <option value="low">全部优先级</option>
                    </select>
                    <span className="text-muted-foreground">转任务</span>
                    <select
                      value={patrolPolicy.taskMinPriority ?? patrolPolicy.minPriority}
                      onChange={(event) => setPatrolPolicy((config) => ({
                        ...config,
                        taskMinPriority: event.target.value as InboxPatrolPolicy['taskMinPriority'],
                      }))}
                      className="h-7 rounded border border-border bg-background px-1 text-[11px]"
                    >
                      <option value="urgent">紧急及以上</option>
                      <option value="high">高及以上</option>
                      <option value="medium">中及以上</option>
                      <option value="low">全部优先级</option>
                    </select>
                    <span className="text-muted-foreground">单次最多</span>
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      value={patrolPolicy.maxPerRun}
                      onChange={(event) => setPatrolPolicy((config) => ({
                        ...config,
                        maxPerRun: Number(event.target.value) || config.maxPerRun,
                      }))}
                      className="h-7 w-16 text-[11px]"
                    />
                    <Button
                      size="sm"
                      className="h-7 text-[11px]"
                      onClick={() => void savePatrolPolicy(patrolPolicy)}
                      disabled={patrolPolicyBusy}
                    >
                      <Save className="mr-1 h-3 w-3" />保存策略
                    </Button>
                  </div>
                  {Object.keys(patrolPolicy.sourceMinPriority ?? {}).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                      <span>来源门槛</span>
                      {Object.entries(patrolPolicy.sourceMinPriority).map(([source, minPriority]) => (
                        <Badge key={source} variant="outline" className="h-4 px-1.5 text-[9px]">
                          {INBOX_SOURCE_LABEL[source as InboxItem['source']] || source}
                          {' '}{PATROL_PRIORITY_LABEL[minPriority]}
                        </Badge>
                      ))}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-5 px-1 text-[9px]"
                        onClick={() => setPatrolPolicy((config) => ({
                          ...config,
                          sourceMinPriority: {},
                        }))}
                      >
                        清空来源门槛
                      </Button>
                    </div>
                  )}
                  {activePatrolExperiment && (
                    <div className="space-y-1.5 rounded-md border border-violet-500/25 bg-violet-500/5 p-2">
                      <div className="flex flex-wrap items-center gap-2 text-[10px]">
                        <span className="font-medium text-violet-700 dark:text-violet-400">
                          {activePatrolSeries ? '巡检策略多候选实验' : '巡检策略 A/B 实验'}
                        </span>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          {activePatrolSeries?.earlyConverged
                            ? '提前收敛'
                            : activePatrolExperiment.evaluation.reasonCode === 'max_duration_reached'
                            ? '实验到期'
                            : activePatrolExperiment.evaluation.decision === 'adopt'
                              ? '建议采纳'
                              : activePatrolExperiment.evaluation.decision === 'discard'
                                ? '建议停止'
                                : '继续观察'}
                          {' '}· 置信度 {activePatrolExperiment.evaluation.confidence}%
                        </Badge>
                        <span className="text-muted-foreground">
                          已运行 {activePatrolExperiment.evaluation.elapsedDays}/
                          {activePatrolExperiment.evaluation.maxDurationDays} 天
                          {activePatrolExperiment.evaluation.expired
                            ? ' · 已到期'
                            : ` · 剩余 ${activePatrolExperiment.evaluation.remainingDays} 天`}
                        </span>
                        {activePatrolSeries && (
                          <span className="text-muted-foreground">
                            已探索 {activePatrolSeries.exploredCandidates}/
                            {activePatrolSeries.totalCandidates} 个候选
                            {activePatrolSeries.selectedCandidateId
                              ? ` · ${activePatrolSeries.action === 'switch' ? '下一步切换' : '下一步'} ${activePatrolSeries.selectedCandidateId}`
                              : ''}
                            {activePatrolSeries.recommendedCandidateId
                              ? ` · 推荐 ${activePatrolSeries.recommendedCandidateId}`
                              : ''}
                          </span>
                        )}
                        {activePatrolSeries?.calibration && (
                          <span className="text-muted-foreground">
                            历史校准 {activePatrolSeries.calibration.knownFingerprints} 指纹 ·{' '}
                            {activePatrolSeries.calibration.status} · 先验权重{' '}
                            {activePatrolSeries.calibration.priorWeight}%
                          </span>
                        )}
                        {activePatrolSeries?.explorationBudget && (
                          <span
                            className="text-muted-foreground"
                            title={insights?.explorationBudget?.statement}
                          >
                            探索预算 {activePatrolSeries.explorationBudget.percent}% ·{' '}
                            {activePatrolSeries.explorationBudget.status}
                            {activePatrolSeries.explorationBudget.reasonCode
                              ? ` · ${activePatrolSeries.explorationBudget.reasonCode}`
                              : ''}
                          </span>
                        )}
                        <span className="text-muted-foreground">
                          控制 v{activePatrolExperiment.experiment.controlVersion}
                          {' '}→ 候选阈值 · 质量差{' '}
                          {activePatrolExperiment.evaluation.qualityDelta >= 0 ? '+' : ''}
                          {activePatrolExperiment.evaluation.qualityDelta}
                          {' '}/ 覆盖率差{' '}
                          {activePatrolExperiment.evaluation.adoptionDelta >= 0 ? '+' : ''}
                          {activePatrolExperiment.evaluation.adoptionDelta} 个百分点
                        </span>
                        {activePatrolExperiment.evaluation.decision === 'adopt' && (
                          <Button
                            size="sm"
                            className="h-6 text-[10px]"
                            onClick={() => void managePatrolExperiment(
                              'adopt',
                              activePatrolExperiment.experiment.id
                            )}
                            disabled={patrolPolicyBusy}
                          >
                            采纳候选
                          </Button>
                        )}
                        {activePatrolExperiment.evaluation.decision === 'adopt' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 text-[10px]"
                            onClick={() => void managePatrolExperiment(
                              'discard',
                              activePatrolExperiment.experiment.id
                            )}
                            disabled={patrolPolicyBusy}
                          >
                            停止实验
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 text-[10px]"
                            onClick={() => void managePatrolExperiment(
                              'discard',
                              activePatrolExperiment.experiment.id
                            )}
                            disabled={patrolPolicyBusy}
                          >
                            停止实验
                          </Button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                        <span className="rounded border border-border/70 px-1.5 py-0.5">
                          控制组 {activePatrolExperiment.evaluation.controlMetrics.runs} 次 ·
                          自动 {activePatrolExperiment.evaluation.controlMetrics.autoApplied}
                          {' '}/ 手动 {activePatrolExperiment.evaluation.controlMetrics.manualApplied}
                          {' '}/ 待处理 {activePatrolExperiment.evaluation.controlMetrics.waiting}
                          {' '}· 覆盖率 {activePatrolExperiment.evaluation.controlAdoptionRate}%
                          {' '}· 质量分 {activePatrolExperiment.evaluation.controlQualityScore}
                        </span>
                        <span className="rounded border border-border/70 px-1.5 py-0.5">
                          {activePatrolSeries
                            ? `候选 ${activePatrolExperiment.evaluation.candidateMetrics.candidateId || '-'}`
                            : '候选组'}{' '}
                          {activePatrolExperiment.evaluation.candidateMetrics.runs} 次 ·
                          自动 {activePatrolExperiment.evaluation.candidateMetrics.autoApplied}
                          {' '}/ 手动 {activePatrolExperiment.evaluation.candidateMetrics.manualApplied}
                          {' '}/ 待处理 {activePatrolExperiment.evaluation.candidateMetrics.waiting}
                          {' '}· 覆盖率 {activePatrolExperiment.evaluation.candidateAdoptionRate}%
                          {' '}· 质量分 {activePatrolExperiment.evaluation.candidateQualityScore}
                        </span>
                        {activePatrolExperiment.evaluation.candidateMetrics.failed > 0 && (
                          <span className="text-amber-700 dark:text-amber-400">
                            候选失败 {activePatrolExperiment.evaluation.candidateMetrics.failed} 次
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                        <span>候选阈值</span>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          全局 {PATROL_PRIORITY_LABEL[
                            activePatrolCandidatePolicy?.minPriority
                              ?? activePatrolExperiment.experiment.candidatePolicy.minPriority
                          ]}
                        </Badge>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          归档 {PATROL_PRIORITY_LABEL[
                            activePatrolCandidatePolicy?.archiveMinPriority
                              ?? activePatrolExperiment.experiment.candidatePolicy.archiveMinPriority
                          ]}
                        </Badge>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          转任务 {PATROL_PRIORITY_LABEL[
                            activePatrolCandidatePolicy?.taskMinPriority
                              ?? activePatrolExperiment.experiment.candidatePolicy.taskMinPriority
                          ]}
                        </Badge>
                        {inboxPatrol?.policyExperiment?.id
                          === activePatrolExperiment.experiment.id && (
                          <span>
                            最近巡检分流：{inboxPatrol.policyExperiment.arm === 'candidate'
                              ? `候选组${inboxPatrol.policyExperiment.candidateId
                                ? ` ${inboxPatrol.policyExperiment.candidateId}`
                                : ''}`
                              : '控制组'}
                          </span>
                        )}
                      </div>
                      {activePatrolSeries && (
                        <div className="flex flex-wrap items-center gap-1 text-[9px] text-muted-foreground">
                          {activePatrolSeries.candidates.map((candidate) => (
                            <span
                              key={candidate.candidateId}
                              className={cn(
                                'rounded border px-1.5 py-0.5',
                                candidate.recommended
                                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                  : candidate.selected
                                    ? 'border-violet-500/50 bg-violet-500/10 text-violet-700 dark:text-violet-400'
                                    : 'border-border/70'
                              )}
                            >
                              {candidate.candidateId} · {candidate.runs} 次 · 质量{' '}
                              {candidate.qualityScore}（
                              {candidate.qualityDelta >= 0 ? '+' : ''}
                              {candidate.qualityDelta}）· 覆盖率{' '}
                              {candidate.adoptionRate}% · bandit {candidate.banditScore}
                              {candidate.historySource !== 'none' ? ` · ${candidate.historySource}先验${candidate.historyStatus ? `/${candidate.historyStatus}` : ''}` : ''}
                              {candidate.recommended
                                ? ' · 推荐'
                                : candidate.selected
                                  ? ' · 下一步'
                                  : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {insights && insights.patrol.policyEffect
                    && insights.patrol.policyEffect.metrics.length > 0 && (
                    <div className="space-y-1 rounded-md border border-sky-500/20 bg-sky-500/5 p-2">
                      <div className="flex flex-wrap items-center gap-2 text-[10px]">
                        <span className="font-medium text-sky-700 dark:text-sky-400">
                          策略版本效果
                        </span>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          {insights.patrol.policyEffect.status === 'regressed'
                            ? '出现回归'
                            : insights.patrol.policyEffect.status === 'improving'
                              ? '持续改善'
                              : insights.patrol.policyEffect.status === 'stable'
                                ? '表现稳定'
                                : '样本不足'}
                          {' '}· 置信度 {insights.patrol.policyEffect.confidence}%
                        </Badge>
                        {insights.patrol.policyEffect.status === 'regressed'
                          && insights.patrol.policyEffect.rollbackVersion && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 text-[10px]"
                              onClick={() => void rollbackPatrolPolicy(
                                insights.patrol.policyEffect.rollbackVersion as number
                              )}
                              disabled={patrolPolicyBusy}
                            >
                              回滚到 v{insights.patrol.policyEffect.rollbackVersion}
                            </Button>
                          )}
                      </div>
                      {insights.patrol.policyEffect.status === 'regressed' && (
                        <p className="text-[10px] text-amber-700 dark:text-amber-400">
                          v{insights.patrol.policyEffect.currentVersion} 自动覆盖率{' '}
                          {insights.patrol.policyEffect.currentAdoptionRate}%，低于 v
                          {insights.patrol.policyEffect.baselineVersion} 的{' '}
                          {insights.patrol.policyEffect.baselineAdoptionRate ?? 0}%（
                          {Math.abs(insights.patrol.policyEffect.delta ?? 0)} 个百分点）。
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                        {insights.patrol.policyEffect.metrics.slice(0, 4).map((entry) => (
                          <span
                            key={entry.version}
                            className="rounded border border-border/70 px-1.5 py-0.5"
                          >
                            v{entry.version} · {entry.runs} 次 · 自动 {entry.autoApplied}
                            {' '}/ 手动 {entry.manualApplied} / 待处理 {entry.waiting}
                            {' '}· 覆盖率 {entry.adoptionRate}%
                            {entry.failed > 0 ? ` · 失败 ${entry.failed}` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {insights && insights.patrol.runs > 0 && patrolRecommendation && patrolPolicyPatch && (
                    <div className="space-y-1 rounded-md border border-emerald-500/20 bg-emerald-500/5 p-2">
                      <div className="flex flex-wrap items-center gap-2 text-[10px]">
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          数据建议
                        </span>
                        <span className="text-muted-foreground">
                          {PATROL_RECOMMENDATION_LABEL[patrolRecommendation.reasonCode]
                            || patrolRecommendation.reasonCode}
                          {' '}（最高置信度 {patrolRecommendationConfidence}%）
                        </span>
                        {patrolAdoptionConfidence >= 45 && !activePatrolExperiment && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 text-[10px]"
                            onClick={() => void savePatrolPolicy({ ...patrolPolicy, ...patrolPolicyPatch })}
                            disabled={patrolPolicyBusy}
                          >
                            采用完整策略
                          </Button>
                        )}
                        {patrolPolicy.enabled
                          && patrolAdoptionConfidence >= 55
                          && !activePatrolExperiment
                          && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 text-[10px]"
                            onClick={() => void managePatrolExperiment('start')}
                            disabled={patrolPolicyBusy}
                          >
                            启动多候选实验
                          </Button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          全局 {PATROL_PRIORITY_LABEL[patrolRecommendation.minPriority]}
                          {' '}· 置信度 {patrolRecommendation.confidence}%
                        </Badge>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          归档 采用 {insights.patrol.byAction.archive.adoptionRate}%
                          {' '}· 应用 {insights.patrol.byAction.archive.applied}
                          {' '}· 待处理 {insights.patrol.byAction.archive.waiting}
                        </Badge>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          转任务 采用 {insights.patrol.byAction.task.adoptionRate}%
                          {' '}· 应用 {insights.patrol.byAction.task.applied}
                          {' '}· 待处理 {insights.patrol.byAction.task.waiting}
                        </Badge>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          归档门槛 {PATROL_PRIORITY_LABEL[patrolRecommendation.archive.minPriority]}
                          {patrolRecommendation.archive.minPriority !== patrolRecommendation.archive.currentMinPriority
                            ? ` ← ${PATROL_PRIORITY_LABEL[patrolRecommendation.archive.currentMinPriority]}`
                            : ''}
                        </Badge>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          转任务门槛 {PATROL_PRIORITY_LABEL[patrolRecommendation.task.minPriority]}
                          {patrolRecommendation.task.minPriority !== patrolRecommendation.task.currentMinPriority
                            ? ` ← ${PATROL_PRIORITY_LABEL[patrolRecommendation.task.currentMinPriority]}`
                            : ''}
                        </Badge>
                        {insights.patrol.bySource.slice(0, 4).map((entry) => (
                          <span key={entry.source}>
                            {INBOX_SOURCE_LABEL[entry.source as InboxItem['source']] || entry.source}
                            {' '}{entry.applied}/{entry.applied + entry.waiting}
                            {' '}· 采用 {entry.adoptionRate}%
                          </span>
                        ))}
                      </div>
                      {patrolRecommendation.sources.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                          {patrolRecommendation.sources.slice(0, 4).map((entry) => (
                            <span key={entry.source} className="rounded border border-border/70 px-1.5 py-0.5">
                              {INBOX_SOURCE_LABEL[entry.source as InboxItem['source']] || entry.source}
                              {' '}建议{PATROL_PRIORITY_LABEL[entry.minPriority]}
                              {entry.minPriority !== entry.currentMinPriority
                                ? `（当前${PATROL_PRIORITY_LABEL[entry.currentMinPriority]}，置信度 ${entry.confidence}%）`
                                : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="space-y-2 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">批量分诊</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={runInboxBatchTriage} disabled={batchBusy}>
                      <Sparkles className="mr-1 h-3 w-3" />生成建议
                    </Button>
                    <Button size="sm" onClick={applyInboxBatchTriage} disabled={batchBusy || batchSuggestions.length === 0}>
                      <CheckCircle2 className="mr-1 h-3 w-3" />确认应用
                    </Button>
                  </div>
                </div>
                {batchSuggestions.length > 0 && (
                  <div className="space-y-1.5">
                    {batchSuggestions.map((suggestion) => (
                      <div key={suggestion.itemId} className="flex flex-wrap items-center gap-2 text-[11px]">
                        <Badge variant="secondary" className="h-4 px-1.5 text-[9px]">
                          {INBOX_TRIAGE_ACTION_LABEL[suggestion.actionType]}
                        </Badge>
                        <span>{suggestion.title}</span>
                        <span className="text-muted-foreground">
                          {INBOX_SOURCE_LABEL[suggestion.source]} · {PRIORITY_LABEL[suggestion.priority]}
                        </span>
                        {suggestion.reasons.length > 0 && (
                          <span className="truncate text-muted-foreground">· {suggestion.reasons.join('；')}</span>
                        )}
                      </div>
                    ))}
                    <p className="text-[10px] text-muted-foreground">
                      将应用归档、静音 24 小时和转任务；回复草稿与疑似重复不会自动处理。
                    </p>
                  </div>
                )}
                {batchSuggestions.length === 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    生成建议后可先确认，再批量应用低风险动作。
                  </p>
                )}
              </div>
              <div className="space-y-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">分诊规则</p>
                    <p className="text-[10px] text-muted-foreground">
                      自动只执行归档或静音；不会自动回复、转任务、合并或发送。
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant={triageRules.enabled ? 'secondary' : 'outline'}
                      onClick={() => saveTriageRules({ ...triageRules, enabled: !triageRules.enabled })}
                      disabled={triageRulesBusy}
                    >
                      {triageRules.enabled ? '规则已开启' : '规则已关闭'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={applyTriageRulesNow}
                      disabled={triageRulesBusy || !triageRules.enabled}
                    >
                      <Play className="mr-1 h-3 w-3" />立即应用
                    </Button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  <select
                    value={triageRuleForm.source}
                    onChange={(event) => setTriageRuleForm((form) => ({
                      ...form,
                      source: event.target.value as TriageRule['source'],
                    }))}
                    className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value="">任意来源</option>
                    {Object.entries(INBOX_SOURCE_LABEL).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                  <select
                    value={triageRuleForm.priority}
                    onChange={(event) => setTriageRuleForm((form) => ({
                      ...form,
                      priority: event.target.value as TriageRule['priority'],
                    }))}
                    className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value="">任意优先级</option>
                    {Object.entries(PRIORITY_LABEL).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                  <select
                    value={triageRuleForm.action}
                    onChange={(event) => setTriageRuleForm((form) => ({
                      ...form,
                      action: event.target.value as TriageRule['action'],
                    }))}
                    className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value="archive">自动归档</option>
                    <option value="snooze">自动静音</option>
                  </select>
                  <div className="flex gap-2">
                    {triageRuleForm.action === 'snooze' && (
                      <select
                        value={String(triageRuleForm.snoozeHours)}
                        onChange={(event) => setTriageRuleForm((form) => ({
                          ...form,
                          snoozeHours: Number(event.target.value),
                        }))}
                        className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                      >
                        {[4, 12, 24, 72].map((hours) => (
                          <option key={hours} value={String(hours)}>{hours} 小时</option>
                        ))}
                      </select>
                    )}
                    <Button size="sm" className="h-8" onClick={addTriageRule} disabled={triageRulesBusy}>
                      <Plus className="mr-1 h-3 w-3" />添加
                    </Button>
                  </div>
                </div>
                {triageRules.rules.length > 0 && (
                  <div className="space-y-1">
                    {triageRules.rules.map((rule) => (
                      <div key={rule.id} className="flex flex-wrap items-center gap-2 rounded-md bg-background/60 px-2 py-1.5 text-[11px]">
                        <span className={cn(!rule.enabled && 'text-muted-foreground line-through')}>
                          {rule.source ? INBOX_SOURCE_LABEL[rule.source] : '任意来源'}
                          {' · '}
                          {rule.priority ? `${PRIORITY_LABEL[rule.priority]}优先级` : '任意优先级'}
                          {' · '}
                          {rule.action === 'archive' ? '自动归档' : `自动静音 ${rule.snoozeHours} 小时`}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="ml-auto h-5 text-[10px]"
                          onClick={() => toggleTriageRule(rule)}
                          disabled={triageRulesBusy}
                        >
                          {rule.enabled ? '停用' : '启用'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-5 text-[10px] text-red-500"
                          onClick={() => deleteTriageRule(rule)}
                          disabled={triageRulesBusy}
                        >
                          删除
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex gap-1">
                {[
                  { key: 'pending' as const, label: '待处理' },
                  { key: 'done' as const, label: '已完成' },
                  { key: 'archived' as const, label: '已归档' },
                ].map((tab) => (
                  <Button
                    key={tab.key}
                    variant={inboxFilter === tab.key ? 'secondary' : 'ghost'}
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setInboxFilter(tab.key)}
                  >
                    {tab.label}
                  </Button>
                ))}
              </div>
              <div className="space-y-2">
                {inboxItems
                  .filter((item) => inboxFilter === 'pending'
                    ? ['unread', 'reading', 'snoozed'].includes(item.status)
                    : item.status === inboxFilter)
                  .map((item) => {
                    const triaged = parseInboxTriage(item)
                    const linkedGoal = triaged?.linkedGoalId
                      ? goals.find((goal) => goal.id === triaged.linkedGoalId)
                      : null
                    const dupeItem = triaged?.duplicateOf
                      ? inboxItems.find((other) => other.id === triaged.duplicateOf)
                      : null
                    return (
                    <div key={item.id} className="rounded-lg border border-border/60 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{item.title}</span>
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          {INBOX_SOURCE_LABEL[item.source]}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className={cn(
                            'h-4 px-1.5 text-[9px]',
                            item.priority === 'urgent' && 'bg-red-500/10 text-red-600 dark:text-red-400',
                            item.priority === 'high' && 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                          )}
                        >
                          {PRIORITY_LABEL[item.priority]}
                        </Badge>
                        {item.status === 'snoozed' && (
                          <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                            静音至 {formatTime(item.snoozedUntil)}
                          </Badge>
                        )}
                      </div>
                      {(item.sender || item.summary) && (
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {[item.sender, item.summary].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {triaged && (
                        <div className="mt-2 rounded-md border border-violet-500/20 bg-violet-500/5 p-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="secondary" className="h-4 px-1.5 text-[9px]">
                              {INBOX_TRIAGE_ACTION_LABEL[triaged.actionType]}
                            </Badge>
                            <span className="text-muted-foreground">
                              建议优先级：{PRIORITY_LABEL[triaged.priority]}
                            </span>
                            {linkedGoal && (
                              <span className="text-muted-foreground">
                                关联目标：{linkedGoal.title}
                              </span>
                            )}
                          </div>
                          {triaged.summary && (
                            <p className="mt-1 text-foreground">{triaged.summary}</p>
                          )}
                          {dupeItem && (
                            <div className="mt-1 flex items-center justify-between gap-2">
                              <span className="text-amber-600 dark:text-amber-400">
                                疑似与“{dupeItem.title}”重复
                              </span>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-5 shrink-0 text-[10px]"
                                onClick={() => mergeInboxItem(item, dupeItem)}
                                disabled={busy === `merge-${item.id}`}
                              >
                                合并到这条
                              </Button>
                            </div>
                          )}
                          {triaged.replyDraft && (
                            <p className="mt-1 whitespace-pre-wrap rounded bg-background/70 p-1.5 text-muted-foreground">
                              草稿：{triaged.replyDraft}
                            </p>
                          )}
                          {triaged.reasons.length > 0 && (
                            <p className="mt-1 text-muted-foreground">
                              {triaged.reasons.join(' · ')}
                            </p>
                          )}
                          <p className="mt-1 text-[10px] text-muted-foreground">
                            仅为建议，不会自动发送、归档或执行。
                          </p>
                        </div>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        <span className="mr-auto text-[10px] text-muted-foreground">
                          <CalendarClock className="mr-0.5 inline h-3 w-3" />
                          {formatTime(item.dueAt || item.occurredAt)}
                        </span>
                        {item.url && (
                          <Button size="sm" variant="ghost" className="h-6 text-[10px]" asChild>
                            <a href={item.url} target="_blank" rel="noreferrer">
                              <ExternalLink className="mr-1 h-3 w-3" />打开
                            </a>
                          </Button>
                        )}
                        {item.status === 'unread' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 text-[10px]"
                            onClick={() => inboxAction(item, 'reading')}
                            disabled={busy === `inbox-${item.id}`}
                          >
                            处理中
                          </Button>
                        )}
                        {inboxFilter === 'pending' && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 text-[10px]"
                              onClick={() => triageInbox(item)}
                              disabled={busy === `triage-${item.id}`}
                            >
                              <Sparkles className="mr-1 h-3 w-3" />智能分诊
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 text-[10px]"
                              onClick={() => convertInboxToTask(item)}
                              disabled={busy === `inbox-${item.id}`}
                            >
                              <Play className="mr-1 h-3 w-3" />转为任务
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 text-[10px]"
                              onClick={() => inboxAction(item, 'snooze')}
                              disabled={busy === `inbox-${item.id}`}
                            >
                              <Moon className="mr-1 h-3 w-3" />静音
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 text-[10px]"
                              onClick={() => inboxAction(item, 'done')}
                              disabled={busy === `inbox-${item.id}`}
                            >
                              <CheckCircle2 className="mr-1 h-3 w-3" />完成
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 text-[10px]"
                              onClick={() => inboxAction(item, 'archive')}
                              disabled={busy === `inbox-${item.id}`}
                            >
                              归档
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    )
                  })}
                {inboxItems.filter((item) => inboxFilter === 'pending'
                  ? ['unread', 'reading', 'snoozed'].includes(item.status)
                  : item.status === inboxFilter).length === 0 && (
                  <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                    {inboxFilter === 'pending' ? '收件箱已清空，可以专注重要事项。' : '这里还没有记录。'}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="h-4 w-4 text-cyan-500" />
                  未来 {schedule?.windowDays ?? 5} 天时间块
                </CardTitle>
                <CardDescription>
                  按优先级与截止时间，把目标步骤排入避让日历和免打扰时段后的空闲时间
                </CardDescription>
              </div>
              <div className="flex gap-2">
                {agentId && (
                  <Button size="sm" variant="outline" asChild>
                    <a href={`/api/agents/${agentId}/personal/schedule/ical?days=5&focusMinutes=50`} download>
                      <Download className="mr-1 h-3 w-3" />导出 .ics
                    </a>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => agentId && void loadData(agentId)}
                >
                  <RefreshCw className="mr-1 h-3 w-3" />重新规划
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {schedule ? (
                <>
                  <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                    <span>
                      工作时间 {String(schedule.workHours.start).padStart(2, '0')}:00–
                      {String(schedule.workHours.end).padStart(2, '0')}:00
                    </span>
                    <span>· 专注块 {schedule.focusMinutes} 分钟</span>
                    <span>· 已排期 {schedule.totals.scheduledItems} 项</span>
                    <span>· 未排期 {schedule.totals.unscheduledItems} 项</span>
                  </div>
                  {schedule.blocks.length > 0 && (
                    <div className="space-y-1.5">
                      {schedule.blocks.map((block) => (
                        <div
                          key={block.id}
                          className={cn(
                            'flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5 text-xs',
                            block.kind === 'busy'
                              ? 'bg-muted/50'
                              : 'border border-cyan-500/20 bg-cyan-500/5'
                          )}
                        >
                          <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                            {block.kind === 'busy' ? '已占用' : '建议专注'}
                          </Badge>
                          <span className="font-medium">{block.title}</span>
                          <span className="text-muted-foreground">
                            {formatTime(block.startAt)}–{formatTime(block.endAt)}
                          </span>
                          {block.detail && (
                            <span className="truncate text-muted-foreground">· {block.detail}</span>
                          )}
                          {block.kind === 'focus' && (
                            <div className="ml-auto flex shrink-0 gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-6 text-[10px]"
                                onClick={() => acceptScheduleBlock(block)}
                                disabled={busy === `schedule-${block.id}`}
                              >
                                接受
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 text-[10px]"
                                onClick={() => void muteScheduleStep(block)}
                                disabled={busy === `mute-${block.id}`}
                              >
                                静音 24h
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {schedule.blocks.length === 0 && (
                    <div className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">
                      未来窗口内没有可安排的日历或目标步骤。
                    </div>
                  )}
                  {schedule.unscheduled.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-medium text-muted-foreground">暂未排期</p>
                      {schedule.unscheduled.map((item) => (
                        <p key={item.stepId} className="text-[11px] text-muted-foreground">
                          · {item.title}：{item.reason}
                        </p>
                      ))}
                    </div>
                  )}
                  {scheduleMutes.length > 0 && (
                    <div className="space-y-1 rounded-md border border-border/60 bg-muted/20 p-2">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        已静音步骤（{scheduleMutes.length}）
                      </p>
                      {scheduleMutes.map((mute) => (
                        <div key={`${mute.goalId}-${mute.stepId}`} className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="font-medium">{mute.stepTitle || mute.stepId}</span>
                          {mute.goalTitle && (
                            <span className="truncate text-muted-foreground">· {mute.goalTitle}</span>
                          )}
                          <span className="text-muted-foreground">至 {formatTime(mute.until)}</span>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="ml-auto h-6 text-[10px]"
                            onClick={() => void restoreScheduleMute(mute)}
                            disabled={busy === `unmute-${mute.goalId}-${mute.stepId}`}
                          >
                            恢复
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[10px] text-muted-foreground">
                    {schedule.notes.join('；')}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">正在生成时间块建议…</p>
              )}
              <div className="space-y-2 rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium">时间块自动规则</p>
                    <p className="text-[10px] text-muted-foreground">
                      自动接受达标的建议专注块，并把低优先级块静音一段时间；自动执行跳过免打扰时段，同一目标步骤只保留一个未完成任务。
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={scheduleRules.enabled ? 'secondary' : 'outline'}
                    onClick={() => saveScheduleRules({ ...scheduleRules, enabled: !scheduleRules.enabled })}
                    disabled={scheduleRulesBusy}
                  >
                    {scheduleRules.enabled ? '已开启' : '已关闭'}
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={scheduleRules.autoAccept}
                      onChange={(event) => setScheduleRules((config) => ({
                        ...config, autoAccept: event.target.checked,
                      }))}
                    />
                    自动接受
                  </label>
                  <select
                    value={scheduleRules.minPriority}
                    onChange={(event) => setScheduleRules((config) => ({
                      ...config,
                      minPriority: event.target.value as ScheduleRulesConfig['minPriority'],
                    }))}
                    className="h-7 rounded border border-border bg-background px-1 text-[11px]"
                  >
                    <option value="urgent">紧急及以上</option>
                    <option value="high">高及以上</option>
                    <option value="medium">中及以上</option>
                    <option value="low">全部优先级</option>
                  </select>
                  <span className="text-muted-foreground">单次最多</span>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={scheduleRules.maxPerRun}
                    onChange={(event) => setScheduleRules((config) => ({
                      ...config,
                      maxPerRun: Number(event.target.value) || config.maxPerRun,
                    }))}
                    className="h-7 w-16 text-[11px]"
                  />
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={scheduleRules.snoozeLowPriority}
                      onChange={(event) => setScheduleRules((config) => ({
                        ...config, snoozeLowPriority: event.target.checked,
                      }))}
                    />
                    低优先级静音
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={720}
                    value={scheduleRules.snoozeHours}
                    onChange={(event) => setScheduleRules((config) => ({
                      ...config,
                      snoozeHours: Number(event.target.value) || config.snoozeHours,
                    }))}
                    className="h-7 w-16 text-[11px]"
                  />
                  <span className="text-muted-foreground">小时</span>
                  <Button
                    size="sm"
                    className="h-7 text-[11px]"
                    onClick={() => saveScheduleRules(scheduleRules)}
                    disabled={scheduleRulesBusy}
                  >
                    <Save className="mr-1 h-3 w-3" />保存规则
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    onClick={() => void applyScheduleRulesNow()}
                    disabled={scheduleRulesBusy}
                  >
                    立即应用
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Cable className="h-4 w-4 text-teal-500" />
                  连接器
                </CardTitle>
                <CardDescription>定时同步 iCal 日历或邮件源，事件自动进入统一收件箱</CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => setShowConnectorForm((value) => !value)}>
                <Plus className="mr-1 h-3 w-3" />添加
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {showConnectorForm && (
                <div className="space-y-2 rounded-lg border border-teal-500/20 bg-teal-500/5 p-3">
                  <div className="flex gap-1">
                    {[
                      { key: 'ical', label: 'iCal 日历' },
                      { key: 'email', label: 'Email 邮件源' },
                      { key: 'mcp', label: 'MCP 邮件工具' },
                    ].map((option) => (
                      <Button
                        key={option.key}
                        type="button"
                        size="sm"
                        variant={connectorForm.type === option.key ? 'secondary' : 'ghost'}
                        className="h-6 text-[10px]"
                        onClick={() => setConnectorForm((form) => ({ ...form, type: option.key }))}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                  <Input
                    placeholder="连接器名称，例如 工作日历"
                    value={connectorForm.name}
                    onChange={(event) => setConnectorForm((form) => ({ ...form, name: event.target.value }))}
                  />
                  <Input
                    placeholder={connectorForm.type === 'email'
                      ? 'https://mail-gateway.example.com/messages'
                      : connectorForm.type === 'mcp'
                        ? 'https://mcp.example.com/mcp'
                        : 'https://example.com/calendar.ics'}
                    value={connectorForm.url}
                    onChange={(event) => setConnectorForm((form) => ({ ...form, url: event.target.value }))}
                  />
                  {connectorForm.type === 'mcp' && (
                    <>
                      <Input
                        placeholder="MCP 工具名，默认 list_messages"
                        value={connectorForm.mcpTool}
                        onChange={(event) => setConnectorForm((form) => ({ ...form, mcpTool: event.target.value }))}
                      />
                      <p className="text-[10px] text-muted-foreground">
                        通过 Streamable HTTP 连接 MCP 服务器，工具返回的邮件 JSON 会在每轮同步进入统一收件箱。
                      </p>
                      <Input
                        placeholder="MCP 访问令牌（可选，Bearer Token）"
                        value={connectorForm.token}
                        onChange={(event) => setConnectorForm((form) => ({ ...form, token: event.target.value }))}
                      />
                    </>
                  )}
                  {connectorForm.type === 'email' && (
                    <>
                      <Input
                        placeholder="邮件源访问令牌（可选，Bearer Token）"
                        value={connectorForm.token}
                        onChange={(event) => setConnectorForm((form) => ({ ...form, token: event.target.value }))}
                      />
                      <p className="text-[10px] text-muted-foreground">
                        OAuth2 自动续期（可选）：填写 refresh_token 与 token endpoint，同步时自动刷新 access token。
                      </p>
                      <Input
                        placeholder="refresh_token（可选）"
                        value={connectorForm.refreshToken}
                        onChange={(event) => setConnectorForm((form) => ({ ...form, refreshToken: event.target.value }))}
                      />
                      <Input
                        placeholder="token endpoint，例如 https://oauth.example.com/token"
                        value={connectorForm.tokenEndpoint}
                        onChange={(event) => setConnectorForm((form) => ({ ...form, tokenEndpoint: event.target.value }))}
                      />
                      <div className="flex gap-2">
                        <Input
                          placeholder="client_id（可选）"
                          value={connectorForm.clientId}
                          onChange={(event) => setConnectorForm((form) => ({ ...form, clientId: event.target.value }))}
                        />
                        <Input
                          placeholder="client_secret（可选）"
                          value={connectorForm.clientSecret}
                          onChange={(event) => setConnectorForm((form) => ({ ...form, clientSecret: event.target.value }))}
                        />
                      </div>
                    </>
                  )}
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setShowConnectorForm(false)}>取消</Button>
                    <Button size="sm" onClick={addConnector} disabled={busy === 'add-connector'}>
                      <Plus className="mr-1 h-3 w-3" />保存连接器
                    </Button>
                  </div>
                </div>
              )}
              {connectors.map((connector) => (
                <div key={connector.id} className="rounded-lg border border-border/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{connector.name}</span>
                    <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                      {connector.type === 'email' ? 'Email' : connector.type === 'mcp' ? 'MCP' : 'iCal'}
                    </Badge>
                    <Badge
                      variant="secondary"
                      className={cn(
                        'h-4 px-1.5 text-[9px]',
                        connector.status === 'error' && 'bg-red-500/10 text-red-600 dark:text-red-400',
                        connector.status === 'syncing' && 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                      )}
                    >
                      {connector.status === 'error' ? '同步失败' : connector.status === 'syncing' ? '同步中' : '正常'}
                    </Badge>
                    {connector.authMode === 'oauth_refresh' && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[9px] text-emerald-600 dark:text-emerald-400">
                        OAuth 自动续期
                      </Badge>
                    )}
                    {connector.tokenExpiresAt && (
                      <span className="text-[10px] text-muted-foreground">
                        token 到期 {formatTime(connector.tokenExpiresAt)}
                      </span>
                    )}
                    <span className="ml-auto text-[10px] text-muted-foreground">
                      上次同步 {formatTime(connector.lastSyncAt)}
                    </span>
                  </div>
                  {connector.lastError && <p className="mt-1 text-[10px] text-red-500">{connector.lastError}</p>}
                  {connector.status === 'error' && connector.nextRetryAt && (
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      下次自动重试 {formatTime(connector.nextRetryAt)}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 text-[10px]"
                      onClick={() => connectorAction(connector, 'sync')}
                      disabled={busy === `connector-${connector.id}`}
                    >
                      <RefreshCw className="mr-1 h-3 w-3" />立即同步
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[10px]"
                      onClick={() => connectorAction(connector, 'toggle')}
                      disabled={busy === `connector-${connector.id}`}
                    >
                      {connector.enabled ? '暂停' : '启用'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[10px] text-red-500"
                      onClick={() => connectorAction(connector, 'delete')}
                      disabled={busy === `connector-${connector.id}`}
                    >
                      删除
                    </Button>
                  </div>
                </div>
              ))}
              {connectors.length === 0 && !showConnectorForm && (
                <p className="text-sm text-muted-foreground">还没有连接器。添加 iCal 地址或邮件源后可自动同步。</p>
              )}
              {(connectorHistory.length > 0 || connectorHistoryArchived) && (
                <div className="space-y-1 rounded-md border border-border/60 bg-muted/20 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-muted-foreground">
                      {connectorHistoryArchived ? '归档同步记录（按连接器保留最近 30 条）' : '最近同步记录'}
                    </p>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-5 px-1.5 text-[10px]"
                      onClick={toggleConnectorHistoryArchive}
                      disabled={busy === 'connector-history'}
                    >
                      {connectorHistoryArchived ? '返回最近记录' : '查看归档'}
                    </Button>
                  </div>
                  {connectorHistory.length === 0 && (
                    <p className="text-[10px] text-muted-foreground">暂无可显示的归档记录。</p>
                  )}
                  {connectorHistory.map((entry, index) => (
                    <div
                      key={`${entry.connectorId}-${entry.at}-${index}`}
                      className="flex flex-wrap items-center gap-2 text-[10px]"
                    >
                      <span className="text-muted-foreground">{formatTime(entry.at)}</span>
                      <span className="font-medium">{entry.connectorName || entry.connectorId}</span>
                      <Badge
                        variant="outline"
                        className={cn(
                          'h-4 px-1.5 text-[9px]',
                          entry.status === 'error' && 'border-red-500/40 text-red-600 dark:text-red-400'
                        )}
                      >
                        {entry.status === 'ok' ? `成功 · 导入 ${entry.imported}` : '失败'}
                      </Badge>
                      {entry.error && (
                        <span className="truncate text-red-500">{entry.error}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Cable className="h-4 w-4 text-amber-500" />
                  Webhook 收件
                </CardTitle>
                <CardDescription>外部系统签名推送，事件自动进入统一收件箱</CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => setShowWebhookForm((value) => !value)}>
                <Plus className="mr-1 h-3 w-3" />新建密钥
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {showWebhookForm && (
                <div className="space-y-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                  <Input
                    placeholder="密钥备注，例如 邮件网关"
                    value={webhookLabel}
                    onChange={(event) => setWebhookLabel(event.target.value)}
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setShowWebhookForm(false)}>取消</Button>
                    <Button size="sm" onClick={createWebhook} disabled={webhookBusy === 'create'}>
                      <Plus className="mr-1 h-3 w-3" />生成密钥
                    </Button>
                  </div>
                </div>
              )}
              {webhookSecretCreated && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="text-xs font-medium">请立即保存该密钥（只显示一次）</div>
                  <code className="mt-1 block break-all rounded bg-background/60 p-2 text-[10px]">
                    {webhookSecretCreated}
                  </code>
                  <div className="mt-1 text-[10px] text-muted-foreground">
                    接收地址：POST {typeof window !== 'undefined' ? window.location.origin : ''}/api/agents/{agentId}/personal/webhooks/receive
                  </div>
                </div>
              )}
              {webhookSecrets.map((secret) => (
                <div key={secret.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 p-3">
                  <span className="text-sm font-medium">{secret.label}</span>
                  <code className="text-[10px] text-muted-foreground">{secret.prefix}…</code>
                  <span className="ml-auto text-[10px] text-muted-foreground">
                    {secret.lastUsedAt ? `上次使用 ${formatTime(secret.lastUsedAt)}` : '尚未使用'}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 text-[10px] text-red-500"
                    onClick={() => revokeWebhook(secret.id)}
                    disabled={webhookBusy === secret.id}
                  >
                    撤销
                  </Button>
                </div>
              ))}
              {webhookSecrets.length === 0 && !showWebhookForm && (
                <p className="text-sm text-muted-foreground">还没有 Webhook 密钥。创建后外部系统即可签名推送事件。</p>
              )}
              {webhookBatches.length > 0 && (
                <div className="pt-1">
                  <div className="mb-1 text-xs font-medium">最近批次</div>
                  <div className="space-y-1">
                    {webhookBatches.slice(0, 5).map((batch) => (
                      <div key={batch.id} className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                        <span className="font-mono">{batch.externalId}</span>
                        <Badge variant="secondary" className="h-4 px-1.5 text-[9px]">导入 {batch.imported}</Badge>
                        {batch.skipped > 0 && (
                          <Badge variant="outline" className="h-4 px-1.5 text-[9px]">跳过 {batch.skipped}</Badge>
                        )}
                        <span className="ml-auto">{formatTime(batch.receivedAt)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Send className="h-4 w-4 text-violet-500" />
                  主动推送
                </CardTitle>
                <CardDescription>把每日计划、简报、周复盘、提醒、高优收件、分诊结果与巡检摘要推送到你的外部服务</CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => setShowPushForm((value) => !value)}>
                <Plus className="mr-1 h-3 w-3" />添加通道
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {showPushForm && (
                <div className="space-y-2 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3">
                  <Input
                    placeholder="通道名称，例如 我的机器人"
                    value={pushName}
                    onChange={(event) => setPushName(event.target.value)}
                  />
                  <Input
                    placeholder="https://hooks.example.com/tagent"
                    value={pushUrl}
                    onChange={(event) => setPushUrl(event.target.value)}
                  />
                  <div className="flex flex-wrap gap-1">
                    {PUSH_EVENT_LABELS.map((option) => (
                      <Button
                        key={option.key}
                        type="button"
                        size="sm"
                        variant={pushEvents.includes(option.key) ? 'secondary' : 'ghost'}
                        className="h-6 text-[10px]"
                        onClick={() => togglePushEvent(option.key)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setShowPushForm(false)}>取消</Button>
                    <Button size="sm" onClick={createPushChannel} disabled={pushBusy === 'create'}>
                      <Plus className="mr-1 h-3 w-3" />保存通道
                    </Button>
                  </div>
                </div>
              )}
              {pushSecretCreated && (
                <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-3">
                  <div className="text-xs font-medium">请立即保存该签名密钥（只显示一次）</div>
                  <code className="mt-1 block break-all rounded bg-background/60 p-2 text-[10px]">
                    {pushSecretCreated}
                  </code>
                  <div className="mt-1 text-[10px] text-muted-foreground">
                    请求头携带 X-Tagent-Signature: sha256=HMAC_SHA256(secret, body)、X-Tagent-Event 与 X-Tagent-Delivery。
                  </div>
                </div>
              )}
              {pushChannels.map((channel) => (
                <div key={channel.id} className="rounded-lg border border-border/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{channel.name}</span>
                    <Badge variant={channel.enabled ? 'secondary' : 'outline'} className="h-4 px-1.5 text-[9px]">
                      {channel.enabled ? '启用中' : '已暂停'}
                    </Badge>
                    {(channel.pendingCount ?? 0) > 0 && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[9px] border-amber-500/40 text-amber-600 dark:text-amber-400">
                        待重试 {channel.pendingCount}
                      </Badge>
                    )}
                    {PUSH_EVENT_LABELS.map((option) => {
                      const active = channel.events.includes(option.key)
                      return (
                        <button
                          key={option.key}
                          type="button"
                          disabled={pushBusy === `events-${channel.id}`}
                          onClick={() => void toggleChannelEvent(channel, option.key)}
                          title={active ? '点击取消订阅' : '点击订阅'}
                          className={`h-4 rounded px-1.5 text-[9px] transition-colors ${
                            active
                              ? 'bg-secondary text-secondary-foreground'
                              : 'border border-dashed border-border text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {option.label}
                        </button>
                      )
                    })}
                    <span className="ml-auto text-[10px] text-muted-foreground">
                      {channel.lastDeliveryAt ? `上次推送 ${formatTime(channel.lastDeliveryAt)}` : '尚未推送'}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[10px] text-muted-foreground">{channel.url}</p>
                  {channel.lastError && <p className="mt-1 text-[10px] text-red-500">{channel.lastError}</p>}
                  {(channel.deliveries ?? []).length > 0 && (
                    <div className="mt-1.5 space-y-0.5">
                      {(channel.deliveries ?? []).slice(0, 3).map((entry) => (
                        <div key={entry.id} className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                          <Badge
                            variant={entry.status === 'delivered' ? 'secondary' : 'outline'}
                            className="h-4 px-1.5 text-[9px]"
                          >
                            {entry.status === 'delivered' ? `成功·第${entry.attempts}次` : '失败'}
                          </Badge>
                          <span>
                            {PUSH_EVENT_LABELS.find((item) => item.key === entry.event)?.label || '测试推送'}
                          </span>
                          {entry.error && <span className="truncate text-red-500">{entry.error}</span>}
                          <span className="ml-auto">{formatTime(entry.at)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 text-[10px]"
                      onClick={() => pushChannelAction(channel, 'test')}
                      disabled={pushBusy === `test-${channel.id}`}
                    >
                      测试推送
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[10px]"
                      onClick={() => togglePushHistory(channel.id)}
                    >
                      {pushHistoryChannelId === channel.id ? '收起历史' : '投递历史'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[10px]"
                      onClick={() => pushChannelAction(channel, 'toggle')}
                      disabled={pushBusy === `toggle-${channel.id}`}
                    >
                      {channel.enabled ? '暂停' : '启用'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[10px] text-red-500"
                      onClick={() => pushChannelAction(channel, 'delete')}
                      disabled={pushBusy === `delete-${channel.id}`}
                    >
                      删除
                    </Button>
                  </div>
                  {pushHistoryChannelId === channel.id && (
                    <div className="mt-2 space-y-1 rounded-md border border-border/60 bg-muted/20 p-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {[{ key: '', label: '全部' }, ...PUSH_EVENT_LABELS].map((option) => (
                          <Button
                            key={option.key}
                            type="button"
                            size="sm"
                            variant={pushHistoryEvent === option.key ? 'secondary' : 'ghost'}
                            className="h-5 px-1.5 text-[10px]"
                            onClick={() => selectPushHistoryEvent(option.key)}
                          >
                            {option.label}
                          </Button>
                        ))}
                      </div>
                      {pushHistoryItems.length === 0 && (
                        <p className="text-[10px] text-muted-foreground">暂无该类型的投递记录。</p>
                      )}
                      {pushHistoryItems.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground"
                        >
                          <Badge
                            variant={entry.status === 'delivered' ? 'secondary' : 'outline'}
                            className="h-4 px-1.5 text-[9px]"
                          >
                            {entry.status === 'delivered' ? `成功·第${entry.attempts}次` : '失败'}
                          </Badge>
                          <span>
                            {PUSH_EVENT_LABELS.find((item) => item.key === entry.event)?.label
                              || (entry.event === 'test' ? '测试推送' : entry.event)}
                          </span>
                          {entry.error && <span className="truncate text-red-500">{entry.error}</span>}
                          <span className="ml-auto flex items-center gap-1">
                            {formatTime(entry.at)}
                            {entry.retryable && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-5 px-1.5 text-[10px]"
                                onClick={() => retryPushDelivery(channel.id, entry.id)}
                                disabled={pushHistoryBusy === entry.id}
                              >
                                重发
                              </Button>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {pushChannels.length === 0 && !showPushForm && (
                <p className="text-sm text-muted-foreground">
                  还没有推送通道。添加后每日计划、简报、周复盘、提醒、高优收件、分诊结果与巡检摘要会主动推送到你的服务。
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <RefreshCw className="h-4 w-4 text-cyan-500" />
                近 {review?.windowDays || 7} 天复盘
              </CardTitle>
              <CardDescription>从目标、任务和反馈中提炼成果、风险与下周重点</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: '完成目标', value: review?.metrics.completedGoals || 0 },
                  { label: '完成任务', value: review?.metrics.completedTasks || 0 },
                  { label: '正向反馈', value: review?.metrics.positiveFeedback || 0 },
                  { label: '需复盘', value: (review?.metrics.failedTasks || 0) + (review?.metrics.negativeFeedback || 0) },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg bg-muted/40 p-2.5">
                    <div className="text-lg font-semibold">{item.value}</div>
                    <div className="text-[10px] text-muted-foreground">{item.label}</div>
                  </div>
                ))}
              </div>
              <div>
                <div className="mb-1.5 text-xs font-medium">本周成果</div>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {(review?.highlights || []).map((item) => <li key={item}>• {item}</li>)}
                </ul>
              </div>
              {review && review.risks.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">需要关注</div>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {review.risks.map((item) => <li key={item}>• {item}</li>)}
                  </ul>
                </div>
              )}
              <div className="rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-3">
                <div className="mb-1.5 text-xs font-medium text-cyan-700 dark:text-cyan-300">下周重点</div>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {(review?.nextWeekFocus || []).map((item) => <li key={item}>• {item}</li>)}
                </ul>
              </div>
              {review && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">这份复盘有用吗？</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reviewFeedbackBusy}
                    onClick={() => submitReviewFeedback(true)}
                  >
                    <CheckCircle2 className="mr-1 h-3 w-3" />有用
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reviewFeedbackBusy}
                    onClick={() => submitReviewFeedback(false)}
                  >
                    <X className="mr-1 h-3 w-3" />不太有用
                  </Button>
                  {review.recentFeedback?.some((item) => item.reviewDateKey === review.generatedAt.slice(0, 10)) && (
                    <Badge variant="secondary" className="text-[10px]">
                      已反馈：{review.recentFeedback.find((item) => item.reviewDateKey === review.generatedAt.slice(0, 10))?.helpfull ? '有用' : '不太有用'}
                    </Badge>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="text-base">用户画像与偏好</CardTitle>
                <CardDescription>来自常驻记忆块，可随时记住、纠正或忘记</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={discoverProfileSuggestions} disabled={profileBusy}>
                  <Wand2 className={cn('mr-1 h-3 w-3', profileBusy && 'animate-spin')} />提炼
                </Button>
                <Button size="sm" variant="outline" onClick={discoverCurationSuggestions} disabled={curationBusy}>
                  <Sparkles className={cn('mr-1 h-3 w-3', curationBusy && 'animate-spin')} />整理
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowBlockForm((value) => !value)}>
                  <Plus className="mr-1 h-3 w-3" />新增
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {(curationNote || curationSuggestions.length > 0) && (
                <div className="space-y-2 rounded-lg border border-sky-500/20 bg-sky-500/5 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">记忆整理建议</span>
                    <span className="text-[10px] text-muted-foreground">{curationNote}</span>
                  </div>
                  {curationSuggestions.map((suggestion) => (
                    <div key={suggestion.id} className="rounded-md bg-background/60 p-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                          {suggestion.action === 'merge' ? '合并' : suggestion.action === 'trim' ? '压缩' : '删除'}
                        </Badge>
                        {suggestion.labels.map((label) => (
                          <Badge key={label} variant="secondary" className="h-4 px-1.5 text-[9px]">{label}</Badge>
                        ))}
                      </div>
                      {suggestion.content && (
                        <p className="mt-1 line-clamp-3 text-xs">{suggestion.content}</p>
                      )}
                      {suggestion.reason && (
                        <p className="mt-0.5 text-[10px] text-muted-foreground">{suggestion.reason}</p>
                      )}
                      <div className="mt-1.5 flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-[10px]"
                          onClick={() => setCurationSuggestions((items) => items.filter((item) => item.id !== suggestion.id))}
                        >
                          忽略
                        </Button>
                        <Button
                          size="sm"
                          className="h-6 text-[10px]"
                          onClick={() => applyCurationSuggestion(suggestion)}
                          disabled={curationBusy}
                        >
                          <Save className="mr-1 h-3 w-3" />应用
                        </Button>
                      </div>
                    </div>
                  ))}
                  {curationSuggestions.length === 0 && (
                    <p className="text-[11px] text-muted-foreground">当前没有需要整理的记忆块。</p>
                  )}
                </div>
              )}
              {(profileSuggestionNote || profileSuggestions.length > 0) && (
                <div className="space-y-2 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">画像建议</span>
                    <span className="text-[10px] text-muted-foreground">{profileSuggestionNote}</span>
                  </div>
                  {profileSuggestions.map((suggestion) => (
                    <div key={`${suggestion.label}-${suggestion.content}`} className="rounded-md bg-background/60 p-2">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px]">{suggestion.label}</Badge>
                        <span className="text-[10px] text-muted-foreground">
                          置信度 {Math.round(suggestion.confidence * 100)}%
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          证据 {suggestion.evidenceCount} 条
                        </span>
                      </div>
                      <p className="mt-1 text-xs">{suggestion.content}</p>
                      {suggestion.reason && <p className="mt-0.5 text-[10px] text-muted-foreground">{suggestion.reason}</p>}
                      {suggestion.evidence?.length > 0 && (
                        <details className="mt-1.5 rounded bg-muted/40 p-1.5">
                          <summary className="cursor-pointer text-[10px] text-muted-foreground">
                            查看来源纠正（{suggestion.evidence.length} 条）
                          </summary>
                          <div className="mt-1 space-y-1">
                            {suggestion.evidence.map((item) => (
                              <div key={item.traceId} className="text-[10px] leading-relaxed text-muted-foreground">
                                <div className="text-foreground/80">纠正：{item.correction}</div>
                                {item.userInput && <div>原始请求：{item.userInput}</div>}
                                {item.assistantReply && <div>原回复：{item.assistantReply}</div>}
                                <div>{formatTime(item.createdAt)}</div>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                      <div className="mt-1.5 flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-[10px]"
                          onClick={() => setProfileSuggestions((items) => items.filter((item) => item !== suggestion))}
                        >
                          忽略
                        </Button>
                        <Button
                          size="sm"
                          className="h-6 text-[10px]"
                          onClick={() => applyProfileSuggestion(suggestion)}
                          disabled={busy === `memory-${suggestion.label}`}
                        >
                          <Save className="mr-1 h-3 w-3" />记住
                        </Button>
                      </div>
                    </div>
                  ))}
                  {profileSuggestions.length === 0 && (
                    <p className="text-[11px] text-muted-foreground">暂无可应用的稳定偏好建议。</p>
                  )}
                </div>
              )}
              {showBlockForm && (
                <div className="space-y-2 rounded-lg border border-blue-500/20 bg-blue-500/5 p-3">
                  <Input
                    placeholder="记忆名称，例如 communication_style"
                    value={blockForm.label}
                    onChange={(event) => setBlockForm((form) => ({ ...form, label: event.target.value }))}
                  />
                  <Textarea
                    placeholder="写下希望助理长期记住的事实、偏好或边界"
                    value={blockForm.content}
                    onChange={(event) => setBlockForm((form) => ({ ...form, content: event.target.value }))}
                    rows={3}
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setShowBlockForm(false)}>取消</Button>
                    <Button
                      size="sm"
                      onClick={() => saveMemoryBlock(blockForm.label, blockForm.content)}
                      disabled={busy === `memory-${blockForm.label}`}
                    >
                      <Save className="mr-1 h-3 w-3" />保存
                    </Button>
                  </div>
                </div>
              )}
              {(brief?.profile || []).map((block) => (
                <div key={block.label} className="rounded-lg border border-border/60 p-3">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-xs font-medium">{block.label}</span>
                    <div className="flex items-center gap-1">
                      <Badge variant="secondary" className="h-4 px-1.5 text-[9px]">v{block.version}</Badge>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        aria-label={`编辑 ${block.label}`}
                        onClick={() => {
                          setEditingBlock(block.label)
                          setBlockDraft(block.content)
                        }}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 text-red-500"
                        aria-label={`忘记 ${block.label}`}
                        onClick={() => deleteMemoryBlock(block.label)}
                        disabled={busy === `memory-${block.label}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                  {patrolPolicyHistory.length > 0 && (
                    <div className="space-y-1 rounded-md border border-border/60 p-2">
                      <p className="text-[10px] text-muted-foreground">策略修订历史</p>
                      {patrolPolicyHistory.slice(0, 3).map((revision) => (
                        <div
                          key={`${revision.version}-${revision.capturedAt}`}
                          className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground"
                        >
                          <Badge variant="outline" className="h-4 px-1.5 text-[9px]">
                            v{revision.version}
                          </Badge>
                          <span>{formatTime(revision.capturedAt)}</span>
                          <span>
                            {revision.actor === 'personal_action'
                              ? '行动中心'
                              : revision.actor === 'rollback'
                                ? '回滚'
                                : revision.actor === 'recommendation'
                                  ? '推荐'
                                  : '手动'}
                          </span>
                          {revision.rollbackFromVersion && (
                            <span>来自 v{revision.rollbackFromVersion}</span>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-5 px-1 text-[9px]"
                            onClick={() => void rollbackPatrolPolicy(revision.version)}
                            disabled={patrolPolicyBusy}
                          >
                            回滚到此版本
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                  {editingBlock === block.label ? (
                    <div className="mt-2 space-y-2">
                      <Textarea
                        value={blockDraft}
                        onChange={(event) => setBlockDraft(event.target.value)}
                        rows={3}
                        aria-label={`编辑 ${block.label} 内容`}
                      />
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setEditingBlock(null)}>取消</Button>
                        <Button
                          size="sm"
                          onClick={() => saveMemoryBlock(block.label, blockDraft)}
                          disabled={busy === `memory-${block.label}`}
                        >
                          <Save className="mr-1 h-3 w-3" />保存
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap text-xs text-muted-foreground">{block.content || '暂无内容'}</p>
                  )}
                </div>
              ))}
              {brief?.profile.length === 0 && <p className="text-sm text-muted-foreground">还没有固定偏好，可在对话中明确告诉助理。</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <History className="h-4 w-4 text-slate-500" />
                  隐私与记忆审计
                </CardTitle>
                <CardDescription>查看每条画像的变更来源，并导出助理掌握的个人数据</CardDescription>
              </div>
              <Button size="sm" variant="outline" asChild disabled={!agentId}>
                <a href={`/api/agents/${agentId}/personal/export`} download>
                  <Download className="mr-1 h-3 w-3" />导出数据
                </a>
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {revisions.slice(0, 8).map((revision) => (
                <div key={revision.id} className="flex items-start gap-2 rounded-lg border border-border/60 p-2.5">
                  <Badge
                    variant="outline"
                    className={cn(
                      'mt-0.5 h-4 shrink-0 px-1.5 text-[9px]',
                      revision.action === 'delete' && 'border-red-500/30 text-red-600 dark:text-red-400',
                      revision.action === 'create' && 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                    )}
                  >
                    {revision.action === 'create' ? '新增' : revision.action === 'delete' ? '忘记' : '纠正'}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium">{revision.label}</span>
                      <span className="text-[10px] text-muted-foreground">v{revision.version}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                      {revision.action === 'delete'
                        ? revision.contentBefore
                        : revision.contentAfter}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{formatTime(revision.createdAt)}</p>
                  </div>
                  {revision.action !== 'create' && revision.contentBefore && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 shrink-0 text-[10px]"
                      onClick={() => restoreMemoryRevision(revision)}
                      disabled={busy === `restore-${revision.id}`}
                    >
                      恢复到此版本前
                    </Button>
                  )}
                </div>
              ))}
              {revisions.length === 0 && (
                <p className="text-sm text-muted-foreground">还没有记忆变更记录。新增或纠正偏好后会显示在这里。</p>
              )}
              <p className="text-[10px] text-muted-foreground">
                导出包含画像、记忆、目标、收件箱、任务、提醒和最近对话，不包含密钥、令牌或内部执行轨迹。
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Download className="h-4 w-4 text-slate-500" />
                  偏好同步
                </CardTitle>
                <CardDescription>导出/导入免打扰、分诊规则、每日计划、时间块规则与静音步骤</CardDescription>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void exportPersonalPreferences()}
                  disabled={busy === 'export-preferences'}
                >
                  <Download className="mr-1 h-3 w-3" />导出偏好
                </Button>
                <Button size="sm" variant="outline" asChild disabled={busy === 'import-preferences'}>
                  <label className="cursor-pointer">
                    <Plus className="mr-1 h-3 w-3" />导入偏好
                    <input
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={(event) => void importPersonalPreferences(event)}
                    />
                  </label>
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-[10px] text-muted-foreground">
                导出的 JSON 只包含上述偏好键，不含令牌、密钥或收件箱内容；导入会覆盖同名偏好，并跳过不属于你的智能体的静音条目。
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Moon className="h-4 w-4 text-indigo-500" />
                  免打扰时段
                </CardTitle>
                <CardDescription>该时段内暂停主动推送，结束后恢复投递</CardDescription>
              </div>
              <Button
                size="sm"
                variant={quietHours.enabled ? 'secondary' : 'outline'}
                onClick={() => saveQuietHours({ ...quietHours, enabled: !quietHours.enabled })}
                disabled={quietHoursBusy}
              >
                {quietHours.enabled ? '已开启' : '已关闭'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="time"
                  value={quietHours.start}
                  onChange={(event) => setQuietHours((config) => ({ ...config, start: event.target.value }))}
                  className="h-8 w-28 text-xs"
                />
                <span className="text-xs text-muted-foreground">至</span>
                <Input
                  type="time"
                  value={quietHours.end}
                  onChange={(event) => setQuietHours((config) => ({ ...config, end: event.target.value }))}
                  className="h-8 w-28 text-xs"
                />
                <Button
                  size="sm"
                  className="h-8"
                  onClick={() => saveQuietHours(quietHours)}
                  disabled={quietHoursBusy}
                >
                  <Save className="mr-1 h-3 w-3" />保存时段
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                支持跨夜区间，例如 22:00 至 07:00；周复盘等主动投递会跳过该时段。
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Clock3 className="h-4 w-4 text-blue-500" />
                  每日计划投递
                </CardTitle>
                <CardDescription>按你的时间窗口把今日简报与专注块合并成一条收件箱事件</CardDescription>
              </div>
              <Button
                size="sm"
                variant={dailyPlanConfig.enabled ? 'secondary' : 'outline'}
                onClick={() => saveDailyPlanConfig({ ...dailyPlanConfig, enabled: !dailyPlanConfig.enabled })}
                disabled={dailyPlanConfigBusy}
              >
                {dailyPlanConfig.enabled ? '已开启' : '已关闭'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="time"
                  value={dailyPlanConfig.start}
                  onChange={(event) => setDailyPlanConfig((config) => ({ ...config, start: event.target.value }))}
                  className="h-8 w-28 text-xs"
                />
                <span className="text-xs text-muted-foreground">至</span>
                <Input
                  type="time"
                  value={dailyPlanConfig.end}
                  onChange={(event) => setDailyPlanConfig((config) => ({ ...config, end: event.target.value }))}
                  className="h-8 w-28 text-xs"
                />
                <span className="text-xs text-muted-foreground">专注</span>
                <Input
                  type="number"
                  min={20}
                  max={90}
                  value={dailyPlanConfig.focusMinutes}
                  onChange={(event) => setDailyPlanConfig((config) => ({
                    ...config,
                    focusMinutes: Number(event.target.value) || config.focusMinutes,
                  }))}
                  className="h-8 w-20 text-xs"
                />
                <span className="text-xs text-muted-foreground">分钟</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {([
                  { value: 'concise', label: '精简' },
                  { value: 'standard', label: '标准' },
                  { value: 'detailed', label: '详细' },
                ] as const).map((option) => (
                  <Button
                    key={option.value}
                    size="sm"
                    className="h-7 text-[11px]"
                    variant={dailyPlanConfig.density === option.value ? 'secondary' : 'outline'}
                    onClick={() => setDailyPlanConfig((config) => ({ ...config, density: option.value }))}
                  >
                    {option.label}
                  </Button>
                ))}
                <Button
                  size="sm"
                  className="h-8"
                  onClick={() => saveDailyPlanConfig(dailyPlanConfig)}
                  disabled={dailyPlanConfigBusy}
                >
                  <Save className="mr-1 h-3 w-3" />保存设置
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8"
                  onClick={() => void pushPersonalBriefing()}
                  disabled={briefingBusy}
                >
                  {briefingBusy
                    ? <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                    : <Inbox className="mr-1 h-3 w-3" />}
                  立即投递简报
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                自动投递只在窗口内进行，并跳过免打扰时段；同一天重复投递会复用同一条事件；会根据近期完成/跳过反馈自适应调整密度与专注时长。
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Target className="h-4 w-4 text-cyan-500" />
                长期目标
              </CardTitle>
              <CardDescription>目标会在后台逐步推进，失败、完成或需要授权时回来找你</CardDescription>
            </div>
            <Button size="sm" onClick={() => setShowGoalForm((value) => !value)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              新目标
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {showGoalForm && (
              <div className="space-y-3 rounded-xl border border-blue-500/20 bg-blue-500/5 p-4">
                <Input
                  placeholder="目标标题，例如：三个月内建立个人知识管理系统"
                  value={goalForm.title}
                  onChange={(event) => setGoalForm((form) => ({ ...form, title: event.target.value }))}
                />
                <Textarea
                  placeholder="补充背景、约束和已有资源"
                  value={goalForm.description}
                  onChange={(event) => setGoalForm((form) => ({ ...form, description: event.target.value }))}
                  rows={3}
                />
                <Textarea
                  placeholder="怎样算完成？写下可验证的成功标准"
                  value={goalForm.successCriteria}
                  onChange={(event) => setGoalForm((form) => ({ ...form, successCriteria: event.target.value }))}
                  rows={2}
                />
                <div className="grid gap-2 sm:grid-cols-3">
                  <select
                    value={goalForm.priority}
                    onChange={(event) => setGoalForm((form) => ({ ...form, priority: event.target.value }))}
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value="low">低优先级</option>
                    <option value="medium">中优先级</option>
                    <option value="high">高优先级</option>
                    <option value="urgent">紧急</option>
                  </select>
                  <select
                    value={goalForm.autonomyLevel}
                    onChange={(event) => setGoalForm((form) => ({ ...form, autonomyLevel: event.target.value }))}
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value="suggest">只建议</option>
                    <option value="confirm">确认后推进</option>
                    <option value="autonomous">后台自主推进</option>
                  </select>
                  <Input
                    type="datetime-local"
                    value={goalForm.deadline}
                    onChange={(event) => setGoalForm((form) => ({ ...form, deadline: event.target.value }))}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowGoalForm(false)}>取消</Button>
                  <Button size="sm" onClick={createGoal} disabled={busy === 'create-goal'}>
                    {busy === 'create-goal' && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                    创建并规划步骤
                  </Button>
                </div>
              </div>
            )}

            {goals.map((goal) => {
              const status = GOAL_STATUS[goal.status]
              const failedStep = goal.steps.find((step) => step.status === 'failed')
              const goalReplay = insights?.goalReplay?.replays.find(
                (entry) => entry.goalId === goal.id
              )
              return (
                <div key={goal.id} className="rounded-xl border border-border/70 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium">{goal.title}</h3>
                        <Badge className={cn('border-0 text-[10px]', status.className)}>{status.label}</Badge>
                        <Badge variant="outline" className="text-[10px]">{PRIORITY_LABEL[goal.priority]}</Badge>
                        {goalReplay?.suppressed && (
                          <Badge
                            variant="outline"
                            className="border-amber-500/40 text-[10px] text-amber-600 dark:text-amber-400"
                            title={goalReplay.statement}
                          >
                            自动推进暂缓
                          </Badge>
                        )}
                      </div>
                      {goal.description && <p className="mt-1 text-xs text-muted-foreground">{goal.description}</p>}
                    </div>
                    <span className="text-sm font-semibold">{goal.progress}%</span>
                  </div>
                  <Progress value={goal.progress} className="mt-3 h-1.5" />
                  <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                    {goal.steps.map((step) => (
                      <div
                        key={step.id}
                        className="flex items-center gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-xs"
                        title={step.verificationNote || step.title}
                      >
                        {step.status === 'completed' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        ) : step.status === 'running' ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-500" />
                        ) : step.status === 'failed' ? (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                        ) : (
                          <Clock3 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <span className={cn('truncate', step.status === 'completed' && 'text-muted-foreground line-through')}>{step.title}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="mr-auto text-[11px] text-muted-foreground">
                      {AUTONOMY_LABEL[goal.autonomyLevel]} · {formatTime(goal.deadline)}
                      {goal.replanCount ? ` · 已调整 ${goal.replanCount} 次计划` : ''}
                    </span>
                    {goal.status === 'active' && (
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => goalAction(goal, 'advance')} disabled={busy === `advance-${goal.id}`}>
                        <Play className="mr-1 h-3 w-3" />推进
                      </Button>
                    )}
                    {goal.status === 'waiting_user' && (
                      <Button size="sm" className="h-7 text-xs" onClick={() => goalAction(goal, 'resume')} disabled={busy === `resume-${goal.id}`}>
                        <Play className="mr-1 h-3 w-3" />确认并启动
                      </Button>
                    )}
                    {failedStep && goal.status !== 'completed' && goal.status !== 'cancelled' && (
                      <>
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => retryGoalStep(goal, failedStep.id)} disabled={busy === `retry-${goal.id}`}>
                          <RotateCcw className="mr-1 h-3 w-3" />重试失败步骤
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => replanGoal(goal)} disabled={busy === `replan-${goal.id}`}>
                          <RefreshCw className="mr-1 h-3 w-3" />调整剩余计划
                        </Button>
                      </>
                    )}
                    {(goal.status === 'active' || goal.status === 'waiting_user') && (
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => goalAction(goal, 'pause')} disabled={busy === `pause-${goal.id}`}>
                        <Pause className="mr-1 h-3 w-3" />暂停
                      </Button>
                    )}
                    {goal.status === 'paused' && (
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => goalAction(goal, 'resume')} disabled={busy === `resume-${goal.id}`}>
                        <Play className="mr-1 h-3 w-3" />恢复
                      </Button>
                    )}
                    {goal.status !== 'completed' && goal.status !== 'cancelled' && (
                      <Button size="sm" variant="ghost" className="h-7 text-xs text-red-500" onClick={() => goalAction(goal, 'cancel')} disabled={busy === `cancel-${goal.id}`}>
                        <X className="mr-1 h-3 w-3" />取消
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-red-500"
                      onClick={() => void deleteGoal(goal)}
                      disabled={busy === `delete-${goal.id}`}
                      title="永久删除该目标及其步骤"
                    >
                      <Trash2 className="mr-1 h-3 w-3" />删除
                    </Button>
                  </div>
                  {goal.lastSummary && <p className="mt-2 text-[11px] text-muted-foreground">最近进展：{goal.lastSummary}</p>}
                </div>
              )
            })}
            {goals.length === 0 && !showGoalForm && (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <Target className="mx-auto h-8 w-8 text-muted-foreground/50" />
                <p className="mt-2 text-sm font-medium">还没有长期目标</p>
                <p className="mt-1 text-xs text-muted-foreground">告诉助理你想完成什么，它会拆成步骤并持续推进。</p>
                <Button size="sm" className="mt-3" onClick={() => setShowGoalForm(true)}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />创建第一个目标
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
