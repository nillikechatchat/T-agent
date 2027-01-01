'use client'

// 任务编排视图：看板风格，支持新建/编辑/删除任务，按智能体与优先级筛选

import { useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { makeTaskFilename, renderTaskMarkdown } from '@/lib/task-export'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/feedback'
import {
  Plus,
  Download,
  CheckSquare,
  Bot,
  Clock,
  Trash2,
  Pencil,
  MoreHorizontal,
  Filter,
  Calendar,
  Flag,
  Loader2,
  CheckCircle2,
  XCircle,
  PlayCircle,
  Timer,
  Repeat,
  Play,
} from 'lucide-react'

interface Agent {
  id: string
  name: string
  type: string
}

interface Task {
  id: string
  agentId: string
  title: string
  description: string
  status: string
  priority: string
  progress: number
  result: string
  dueDate: string | null
  createdAt: string
  updatedAt: string
  agent?: { id: string; name: string; type: string }
  // 定时任务字段
  scheduleType: string
  cronExpression: string
  intervalMinutes: number
  scheduleEnabled: boolean
  lastRunAt: string | null
  nextRunAt: string | null
  runCount: number
  prompt: string
}

// 调度类型配置
const SCHEDULE_TYPE_CONFIG: Record<string, { label: string; icon: typeof Clock; hint: string }> = {
  cron: { label: 'Cron 表达式', icon: Clock, hint: '按 cron 表达式定时执行' },
  interval: { label: '间隔执行', icon: Timer, hint: '按固定分钟间隔循环执行' },
  daily: { label: '每天', icon: Repeat, hint: '按当前时间每天执行一次' },
  weekly: { label: '每周', icon: Repeat, hint: '按当前时间每周执行一次' },
}

// 客户端预览下次执行时间（interval/daily/weekly 简单计算，cron 仅显示表达式）
function previewNextRun(scheduleType: string, cronExpression: string, intervalMinutes: number): string {
  const now = new Date()
  if (scheduleType === 'interval') {
    if (!intervalMinutes || intervalMinutes <= 0) return '请输入间隔分钟数'
    const next = new Date(now.getTime() + intervalMinutes * 60 * 1000)
    return next.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }
  if (scheduleType === 'daily') {
    const next = new Date(now.getTime() + 24 * 60 * 60 * 1000)
    return `明天 ${next.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
  }
  if (scheduleType === 'weekly') {
    const next = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
    return `下周 ${next.toLocaleString('zh-CN', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
  }
  if (scheduleType === 'cron') {
    return cronExpression ? `表达式：${cronExpression}（保存后由服务端计算）` : '请输入 cron 表达式'
  }
  return ''
}

// 看板列定义
const COLUMNS = [
  { key: 'pending', label: '待处理', icon: Clock, dot: 'bg-amber-500', accent: 'text-amber-600 dark:text-amber-400', headerBg: 'bg-amber-500/10' },
  { key: 'in_progress', label: '进行中', icon: PlayCircle, dot: 'bg-cyan-500', accent: 'text-cyan-600 dark:text-cyan-400', headerBg: 'bg-cyan-500/10' },
  { key: 'completed', label: '已完成', icon: CheckCircle2, dot: 'bg-emerald-500', accent: 'text-emerald-600 dark:text-emerald-400', headerBg: 'bg-emerald-500/10' },
  { key: 'failed', label: '失败', icon: XCircle, dot: 'bg-rose-500', accent: 'text-rose-600 dark:text-rose-400', headerBg: 'bg-rose-500/10' },
] as const

// 优先级配置
const PRIORITY_CONFIG: Record<string, { label: string; className: string }> = {
  low: { label: '低', className: 'bg-muted text-muted-foreground border-0' },
  medium: { label: '中', className: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-0' },
  high: { label: '高', className: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-0' },
  urgent: { label: '紧急', className: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-0' },
}

// 状态展示
const STATUS_LABEL: Record<string, string> = {
  pending: '待处理',
  in_progress: '进行中',
  completed: '已完成',
  failed: '失败',
}

function PriorityBadge({ priority }: { priority: string }) {
  const cfg = PRIORITY_CONFIG[priority] || PRIORITY_CONFIG.medium
  return <Badge variant="outline" className={cn('h-5 text-[10px] px-1.5 font-medium', cfg.className)}>{cfg.label}</Badge>
}

// 任务卡片
function TaskCard({
  task,
  onEdit,
  onDelete,
  onStatusChange,
  onRun,
  onExport,
  running,
}: {
  task: Task
  onEdit: (t: Task) => void
  onDelete: (id: string) => void
  onStatusChange: (id: string, status: string) => void
  onRun: (id: string) => void
  onExport: (t: Task) => void
  running: boolean
}) {
  const info = getAgentTypeInfo(task.agent?.type || 'assistant')
  const dueDate = task.dueDate ? new Date(task.dueDate) : null
  const overdue = dueDate && dueDate.getTime() < Date.now() && task.status !== 'completed'
  const nextRun = task.nextRunAt ? new Date(task.nextRunAt) : null
  const isRunning = running

  return (
    <Card
      className="group relative cursor-pointer overflow-hidden border-border/60 transition-all hover:border-emerald-500/40 hover:shadow-md outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
      onClick={() => onEdit(task)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onEdit(task)
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`编辑任务 ${task.title}（${STATUS_LABEL[task.status] ?? task.status}）`}
    >
      <div className={cn('absolute left-0 top-0 h-full w-1', info.gradient.replace('from-', 'bg-').split(' ')[0])} />
      <CardContent className="p-3 pl-4 space-y-2">
        {/* 标题 + 优先级 */}
        <div className="flex items-start justify-between gap-2">
          <h4 className="text-sm font-medium leading-snug line-clamp-2">{task.title}</h4>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                onClick={(e) => e.stopPropagation()}
                className="text-muted-foreground/60 hover:text-foreground -mr-1 shrink-0 rounded p-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                aria-label={`任务 ${task.title} 的更多操作`}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem onClick={() => onEdit(task)} {...{} as any}>
                <Pencil className="h-3.5 w-3.5" /> 编辑
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onRun(task.id)} {...{} as any}>
                <Play className="h-3.5 w-3.5 text-emerald-500" /> 立即执行
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onExport(task)} {...{} as any}>
                <Download className="h-3.5 w-3.5 text-cyan-500" /> 导出报告
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onStatusChange(task.id, 'in_progress')} {...{} as any}>
                <PlayCircle className="h-3.5 w-3.5 text-cyan-500" /> 标记进行中
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onStatusChange(task.id, 'completed')} {...{} as any}>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> 标记已完成
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onStatusChange(task.id, 'failed')} {...{} as any}>
                <XCircle className="h-3.5 w-3.5 text-rose-500" /> 标记失败
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => onDelete(task.id)} {...{} as any}>
                <Trash2 className="h-3.5 w-3.5" /> 删除
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* 智能体 */}
        {task.agent && (
          <div className="flex items-center gap-1.5">
            <div className={cn('flex h-4 w-4 items-center justify-center rounded bg-gradient-to-br', info.gradient)}>
              <Bot className="h-2.5 w-2.5 text-white" />
            </div>
            <span className="text-[11px] text-muted-foreground truncate">{task.agent.name}</span>
            <Badge variant="outline" className="h-3.5 text-[9px] px-1 font-normal">{info.label}</Badge>
          </div>
        )}

        {/* 优先级 + 截止时间 */}
        <div className="flex items-center gap-2 flex-wrap">
          <PriorityBadge priority={task.priority} />
          {dueDate && (
            <div className={cn(
              'flex items-center gap-1 text-[10px]',
              overdue ? 'text-rose-500 font-medium' : 'text-muted-foreground'
            )}>
              <Calendar className="h-3 w-3" />
              {dueDate.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
              {overdue && '· 逾期'}
            </div>
          )}
        </div>

        {/* 定时任务标识 */}
        {task.scheduleEnabled && (
          <div className="flex items-center justify-between gap-2 rounded-md bg-violet-500/10 px-2 py-1">
            <div className="flex items-center gap-1.5 text-[10px] text-violet-600 dark:text-violet-400 min-w-0">
              <Clock className="h-3 w-3 shrink-0" />
              <span className="font-medium shrink-0">{SCHEDULE_TYPE_CONFIG[task.scheduleType]?.label || task.scheduleType}</span>
              {nextRun && (
                <span className="truncate text-violet-500/80 dark:text-violet-300/70">
                  · 下次 {nextRun.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>
            <button
              onClick={(e) => { e.stopPropagation(); onRun(task.id) }}
              disabled={isRunning}
              className="shrink-0 rounded p-1 text-violet-600 hover:bg-violet-500/20 disabled:opacity-50 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40"
              aria-label="立即执行定时任务"
              title="立即执行"
            >
              {isRunning ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
            </button>
          </div>
        )}

        {/* 进度条 */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span>进度</span>
            <span className="tabular-nums font-medium">{task.progress}%</span>
          </div>
          <Progress
            value={task.progress}
            className={cn(
              'h-1.5',
              task.status === 'completed' && '[&>[data-slot=progress-indicator]]:bg-emerald-500',
              task.status === 'failed' && '[&>[data-slot=progress-indicator]]:bg-rose-500',
              task.status === 'in_progress' && '[&>[data-slot=progress-indicator]]:bg-cyan-500',
            )}
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-7 w-full text-xs"
          onClick={(e) => { e.stopPropagation(); onRun(task.id) }}
          disabled={isRunning}
        >
          {isRunning ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Play className="h-3.5 w-3.5 mr-1.5" />}
          {isRunning ? '执行中' : '启动任务'}
        </Button>
      </CardContent>
    </Card>
  )
}

// 新建/编辑任务对话框
function TaskFormDialog({
  open,
  onOpenChange,
  agents,
  editingTask,
  onSubmit,
  submitting,
}: {
  open: boolean
  onOpenChange: (b: boolean) => void
  agents: Agent[]
  editingTask: Task | null
  onSubmit: (data: Record<string, unknown>) => void
  submitting: boolean
}) {
  const isEdit = !!editingTask
  // 使用 lazy initializer 读取 editingTask 初始值；父组件通过 key 切换实现每次打开都重置表单
  const [title, setTitle] = useState(editingTask?.title ?? '')
  const [agentId, setAgentId] = useState(editingTask?.agentId ?? agents[0]?.id ?? '')
  const [description, setDescription] = useState(editingTask?.description ?? '')
  const [priority, setPriority] = useState(editingTask?.priority ?? 'medium')
  const [dueDate, setDueDate] = useState(editingTask?.dueDate ? editingTask.dueDate.slice(0, 10) : '')

  // 编辑相关字段
  const [status, setStatus] = useState(editingTask?.status ?? 'pending')
  const [progress, setProgress] = useState(editingTask?.progress ?? 0)
  const [result, setResult] = useState(editingTask?.result ?? '')

  // 定时任务配置
  const [scheduleEnabled, setScheduleEnabled] = useState(editingTask?.scheduleEnabled ?? false)
  const [scheduleType, setScheduleType] = useState(editingTask?.scheduleType ?? 'interval')
  const [cronExpression, setCronExpression] = useState(editingTask?.cronExpression ?? '')
  const [intervalMinutes, setIntervalMinutes] = useState(editingTask?.intervalMinutes ?? 30)
  const [prompt, setPrompt] = useState(editingTask?.prompt ?? '')

  const handleSubmit = () => {
    if (!title.trim()) {
      toast.error('请输入任务标题')
      return
    }
    if (!agentId) {
      toast.error('请选择负责智能体')
      return
    }
    if (scheduleEnabled && scheduleType === 'cron' && !cronExpression.trim()) {
      toast.error('请输入 cron 表达式')
      return
    }
    if (scheduleEnabled && scheduleType === 'interval' && (!intervalMinutes || intervalMinutes <= 0)) {
      toast.error('请输入有效的间隔分钟数')
      return
    }
    const data: Record<string, unknown> = {
      title: title.trim(),
      agentId,
      description: description.trim(),
      priority,
      dueDate: dueDate || null,
    }
    if (isEdit) {
      data.status = status
      data.progress = progress
      data.result = result
    }
    // 定时任务字段（始终传递，确保编辑时能更新）
    data.scheduleEnabled = scheduleEnabled
    data.scheduleType = scheduleEnabled ? scheduleType : 'none'
    data.cronExpression = scheduleEnabled ? cronExpression.trim() : ''
    data.intervalMinutes = scheduleEnabled ? Number(intervalMinutes) || 0 : 0
    data.prompt = scheduleEnabled ? prompt.trim() : ''
    onSubmit(data)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEdit ? <Pencil className="h-4 w-4 text-emerald-500" /> : <Plus className="h-4 w-4 text-emerald-500" />}
            {isEdit ? '编辑任务' : '新建任务'}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? '修改任务详情、状态、进度与结果' : '创建一个新任务并分配给智能体'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
          {/* 标题 */}
          <div className="space-y-1.5">
            <Label htmlFor="task-title" className="text-xs">任务标题 <span className="text-rose-500">*</span></Label>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：生成本周技术周报"
              className="h-9"
            />
          </div>

          {/* 智能体 */}
          <div className="space-y-1.5">
            <Label className="text-xs">负责智能体 <span className="text-rose-500">*</span></Label>
            <Select value={agentId} onValueChange={setAgentId}>
              <SelectTrigger className="w-full h-9">
                <SelectValue placeholder="选择智能体" />
              </SelectTrigger>
              <SelectContent>
                {agents.map((a) => {
                  const info = getAgentTypeInfo(a.type)
                  return (
                    <SelectItem key={a.id} value={a.id}>
                      <Bot className="h-3.5 w-3.5" />
                      <span>{a.name}</span>
                      <Badge variant="outline" className="h-3.5 text-[9px] px-1 ml-1 font-normal">{info.label}</Badge>
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>

          {/* 描述 */}
          <div className="space-y-1.5">
            <Label htmlFor="task-desc" className="text-xs">任务描述</Label>
            <Textarea
              id="task-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="详细描述任务目标、约束与预期产出..."
              rows={3}
              className="resize-none text-sm"
            />
          </div>

          {/* 优先级 + 截止 */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">优先级</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger className="w-full h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">低</SelectItem>
                  <SelectItem value="medium">中</SelectItem>
                  <SelectItem value="high">高</SelectItem>
                  <SelectItem value="urgent">紧急</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-due" className="text-xs">截止日期</Label>
              <Input
                id="task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-9"
              />
            </div>
          </div>

          {/* 定时任务配置 */}
          <Separator />
          <div className="space-y-3 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-violet-500" />
                <Label className="text-xs font-medium cursor-pointer">启用定时任务</Label>
              </div>
              <Switch checked={scheduleEnabled} onCheckedChange={setScheduleEnabled} />
            </div>

            {scheduleEnabled && (
              <>
                <div className="space-y-1.5">
                  <Label className="text-xs">调度类型</Label>
                  <Select value={scheduleType} onValueChange={setScheduleType}>
                    <SelectTrigger className="w-full h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cron">Cron 表达式</SelectItem>
                      <SelectItem value="interval">间隔执行</SelectItem>
                      <SelectItem value="daily">每天</SelectItem>
                      <SelectItem value="weekly">每周</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[10px] text-muted-foreground">{SCHEDULE_TYPE_CONFIG[scheduleType]?.hint}</p>
                </div>

                {/* cron 表达式输入 */}
                {scheduleType === 'cron' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="task-cron" className="text-xs">Cron 表达式 <span className="text-rose-500">*</span></Label>
                    <Input
                      id="task-cron"
                      value={cronExpression}
                      onChange={(e) => setCronExpression(e.target.value)}
                      placeholder="分 时 日 月 周，例如：0 9 * * 1-5（工作日 9 点）"
                      className="h-9 font-mono text-xs"
                    />
                    <p className="text-[10px] text-muted-foreground">
                      格式：分(0-59) 时(0-23) 日(1-31) 月(1-12) 周(0-6，0=周日)，支持 * / 数字 / a-b / */n / a,b,c
                    </p>
                  </div>
                )}

                {/* 间隔分钟数输入 */}
                {scheduleType === 'interval' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="task-interval" className="text-xs">间隔分钟数 <span className="text-rose-500">*</span></Label>
                    <Input
                      id="task-interval"
                      type="number"
                      min={1}
                      value={intervalMinutes}
                      onChange={(e) => setIntervalMinutes(Number(e.target.value))}
                      placeholder="例如：30 表示每 30 分钟"
                      className="h-9"
                    />
                  </div>
                )}

                {/* daily / weekly 提示 */}
                {(scheduleType === 'daily' || scheduleType === 'weekly') && (
                  <div className="flex items-start gap-1.5 rounded-md bg-violet-500/10 px-2 py-1.5 text-[10px] text-violet-600 dark:text-violet-400">
                    <Calendar className="h-3 w-3 mt-0.5 shrink-0" />
                    <span>将按保存时刻的{scheduleType === 'daily' ? '每天' : '每周'}同一时间自动执行</span>
                  </div>
                )}

                {/* 下次执行预览 */}
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <Timer className="h-3 w-3 shrink-0" />
                  <span>预计下次执行：{previewNextRun(scheduleType, cronExpression, intervalMinutes) || '—'}</span>
                </div>

                {/* 定时执行 prompt */}
                <div className="space-y-1.5">
                  <Label htmlFor="task-prompt" className="text-xs">定时执行提示词</Label>
                  <Textarea
                    id="task-prompt"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="定时触发时发送给智能体的指令，例如：生成本周技术周报并总结要点"
                    rows={2}
                    className="resize-none text-sm"
                  />
                  <p className="text-[10px] text-muted-foreground">留空则使用任务标题作为提示词</p>
                </div>
              </>
            )}
          </div>

          {/* 编辑模式扩展字段 */}
          {isEdit && (
            <>
              <Separator />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">状态</Label>
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger className="w-full h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">待处理</SelectItem>
                      <SelectItem value="in_progress">进行中</SelectItem>
                      <SelectItem value="completed">已完成</SelectItem>
                      <SelectItem value="failed">失败</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">进度: {progress}%</Label>
                  <div className="h-9 flex items-center">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={progress}
                      onChange={(e) => setProgress(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="task-result" className="text-xs">执行结果</Label>
                <Textarea
                  id="task-result"
                  value={result}
                  onChange={(e) => setResult(e.target.value)}
                  placeholder="任务产出或执行说明..."
                  rows={2}
                  className="resize-none text-sm"
                />
              </div>
            </>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
          <Button
            onClick={handleSubmit}
            disabled={submitting}
            className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
            {isEdit ? '保存修改' : '创建任务'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function TasksView() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  // 正在手动执行的任务 ID
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null)

  // 筛选
  const [agentFilter, setAgentFilter] = useState<string>('all')
  const [priorityFilter, setPriorityFilter] = useState<string>('all')

  // 弹窗
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  // 每次打开弹窗时递增，作为表单 key，确保子组件重新挂载并使用最新的 editingTask 初始化
  const [formKey, setFormKey] = useState(0)

  const load = () => {
    setLoading(true)
    Promise.all([
      api<{ tasks: Task[] }>('/api/tasks'),
      api<{ agents: Agent[] }>('/api/agents'),
    ])
      .then(([t, a]) => {
        setTasks(t.tasks || [])
        setAgents(a.agents || [])
      })
      .catch((e) => toast.error('加载失败：' + e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  // 筛选后的任务
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (agentFilter !== 'all' && t.agentId !== agentFilter) return false
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false
      return true
    })
  }, [tasks, agentFilter, priorityFilter])

  // 按列分组
  const tasksByColumn = useMemo(() => {
    const map: Record<string, Task[]> = { pending: [], in_progress: [], completed: [], failed: [] }
    filteredTasks.forEach((t) => {
      if (map[t.status]) map[t.status].push(t)
    })
    return map
  }, [filteredTasks])

  // 新建
  const handleNew = () => {
    setEditingTask(null)
    setFormKey((k) => k + 1)
    setDialogOpen(true)
  }

  // 编辑
  const handleEdit = (t: Task) => {
    setEditingTask(t)
    setFormKey((k) => k + 1)
    setDialogOpen(true)
  }

  // 提交表单
  const handleSubmit = async (data: Record<string, unknown>) => {
    setSubmitting(true)
    try {
      if (editingTask) {
        await api(`/api/tasks/${editingTask.id}`, {
          method: 'PATCH',
          body: JSON.stringify(data),
        })
        toast.success('任务已更新')
      } else {
        await api('/api/tasks', {
          method: 'POST',
          body: JSON.stringify(data),
        })
        toast.success('任务已创建')
      }
      setDialogOpen(false)
      load()
    } catch (e) {
      toast.error('操作失败：' + (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  // 快速改状态
  const handleStatusChange = async (id: string, status: string) => {
    const patch: Record<string, unknown> = { status }
    // 自动调整进度
    if (status === 'completed') patch.progress = 100
    if (status === 'pending') patch.progress = 0
    try {
      await api(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })
      toast.success(`已标记为「${STATUS_LABEL[status]}」`)
      setTasks((prev) => prev.map((t) => t.id === id ? { ...t, status, progress: patch.progress as number ?? t.progress } : t))
    } catch (e) {
      toast.error('更新失败：' + (e as Error).message)
    }
  }

  // 删除
  const handleDelete = async (id: string) => {
    try {
      await api(`/api/tasks/${id}`, { method: 'DELETE' })
      toast.success('任务已删除')
      setTasks((prev) => prev.filter((t) => t.id !== id))
    } catch (e) {
      toast.error('删除失败：' + (e as Error).message)
    }
  }

  const handleExportTask = (task: Task) => {
    const content = renderTaskMarkdown(task)
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = makeTaskFilename(task.title)
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    toast.success('任务报告已导出')
  }

  // 立即执行任务
  const handleRun = async (id: string) => {
    setRunningTaskId(id)
    const tid = toast.loading('正在执行任务，请稍候...')
    try {
      const res = await api<{ ok: boolean; reply: string; error?: string }>(`/api/tasks/${id}/run`, {
        method: 'POST',
      })
      if (res.ok) {
        toast.success('任务执行完成', { id: tid })
      } else {
        toast.error('执行失败：' + (res.error || '未知错误'), { id: tid })
      }
      load() // 刷新列表以反映最新结果与状态
    } catch (e) {
      toast.error('执行失败：' + (e as Error).message, { id: tid })
    } finally {
      setRunningTaskId(null)
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-20 rounded-xl bg-muted/40 shimmer" />
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-64 rounded-xl bg-muted/40 shimmer" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* 顶部标题 + 操作 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
              <CheckSquare className="h-4 w-4" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight">任务编排</h2>
            <Badge variant="outline" className="font-mono text-[10px]">{tasks.length}</Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1 ml-10">看板式管理智能体任务，追踪进度与状态</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 智能体筛选 */}
          <Select value={agentFilter} onValueChange={setAgentFilter}>
            <SelectTrigger size="sm" className="w-[140px] h-8">
              <Filter className="h-3 w-3 mr-1" />
              <SelectValue placeholder="智能体" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部智能体</SelectItem>
              {agents.map((a) => (
                <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* 优先级筛选 */}
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger size="sm" className="w-[110px] h-8">
              <Flag className="h-3 w-3 mr-1" />
              <SelectValue placeholder="优先级" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部优先级</SelectItem>
              <SelectItem value="low">低</SelectItem>
              <SelectItem value="medium">中</SelectItem>
              <SelectItem value="high">高</SelectItem>
              <SelectItem value="urgent">紧急</SelectItem>
            </SelectContent>
          </Select>

          <Button
            onClick={handleNew}
            size="sm"
            className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
          >
            <Plus className="h-4 w-4 mr-1" />
            新建任务
          </Button>
        </div>
      </div>

      {/* 看板 */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {COLUMNS.map((col) => {
          const colTasks = tasksByColumn[col.key] || []
          const Icon = col.icon
          return (
            <Card key={col.key} className="flex flex-col overflow-hidden border-border/60">
              {/* 列头 */}
              <CardHeader className={cn('flex flex-row items-center justify-between space-y-0 pb-3', col.headerBg)}>
                <div className="flex items-center gap-2">
                  <Icon className={cn('h-4 w-4', col.accent)} />
                  <CardTitle className="text-sm font-semibold">{col.label}</CardTitle>
                  <span className={cn('h-1.5 w-1.5 rounded-full', col.dot)} />
                </div>
                <Badge variant="secondary" className="h-5 text-[10px] tabular-nums">{colTasks.length}</Badge>
              </CardHeader>

              {/* 列内容 */}
              <CardContent className="flex-1 p-2">
                {colTasks.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<CheckSquare className="h-6 w-6" />}
                    title={`暂无${col.label}任务`}
                    description={
                      col.key === 'pending'
                        ? '点击右上角「新建任务」创建一个'
                        : '将其他列任务移动到这里'
                    }
                  />
                ) : (
                  <ScrollArea className="h-[calc(100vh-340px)] min-h-[240px] pr-1">
                    <div className="space-y-2 p-1">
                      {colTasks.map((t) => (
                        <TaskCard
                          key={t.id}
                          task={t}
                          onEdit={handleEdit}
                          onDelete={handleDelete}
                          onStatusChange={handleStatusChange}
                          onRun={handleRun}
                          onExport={handleExportTask}
                          running={runningTaskId === t.id}
                        />
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* 新建/编辑对话框 */}
      <TaskFormDialog
        key={formKey}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        agents={agents}
        editingTask={editingTask}
        onSubmit={handleSubmit}
        submitting={submitting}
      />
    </div>
  )
}
