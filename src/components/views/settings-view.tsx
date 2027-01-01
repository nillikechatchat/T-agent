'use client'

// 设置视图：通用配置、厂商 API 配置、智能体默认配置、数据与检索、通知、关于
// 所有配置通过 /api/settings 加载/保存，敏感字段（API Key）脱敏处理

import { useState, useEffect, useMemo, useCallback } from 'react'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useCurrentUser } from '@/lib/use-current-user-role'
import { toast } from 'sonner'
import { PLATFORM_VERSION, PLATFORM_INFO } from '@/lib/version'
import { RuntimesSection } from '@/components/views/runtimes-section'
import { MatrixSection } from '@/components/views/matrix-section'
import { SystemUpdateSection } from '@/components/settings/system-update-section'
import { BackupSection } from '@/components/settings/backup-section'
import { PluginMarketSection } from '@/components/settings/plugin-market-section'
import { CircuitBreakerSection } from '@/components/settings/circuit-breaker-section'
import { AuditLogSection } from '@/components/settings/audit-log-section'
import { BillingSection } from '@/components/settings/billing-section'
import { PaymentSetupSection } from '@/components/settings/payment-setup-section'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Slider } from '@/components/ui/slider'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AgentPlatformView } from './agent-platform-view'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from '@/components/ui/input-otp'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Settings as SettingsIcon,
  Sun,
  Moon,
  Monitor,
  Bot,
  Database,
  Bell,
  Info,
  Save,
  Github,
  Sparkles,
  Languages,
  Cpu,
  Clock,
  ScrollText,
  Key,
  ExternalLink,
  RotateCcw,
  Trash2,
  Loader2,
  Eye,
  EyeOff,
  Plug,
  Zap,
  Server,
  CheckCircle2,
  AlertCircle,
  Plus,
  Pencil,
  Power,
  X,
  Shield,
  ShieldCheck,
  Lock,
  Copy,
  Check,
  AlertTriangle,
  User,
  DollarSign,
  RefreshCw,
  Route,
  Download,
  Activity,
} from 'lucide-react'
import {
  PROVIDER_PRESETS,
  type CustomProviderModelItem,
} from '@/lib/provider-discovery'

// ============ 类型 ============
type SettingEntry = {
  value: string
  configured?: boolean
  secret: boolean
  category: string
}
type SettingsResponse = { settings: Record<string, SettingEntry> }

// ============ 通用设置行：标题 + 描述 + 右侧控件 ============
function SettingRow({
  title,
  desc,
  children,
  icon: Icon,
  iconClass,
}: {
  title: string
  desc?: string
  children: React.ReactNode
  icon?: typeof Bot
  iconClass?: string
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="flex items-start gap-3 min-w-0">
        {Icon && (
          <div
            className={cn(
              'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md',
              iconClass || 'bg-muted text-muted-foreground'
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </div>
        )}
        <div className="min-w-0">
          <div className="text-sm font-medium">{title}</div>
          {desc && <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>}
        </div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

// ============ 加载骨架 ============
function SettingsSkeleton() {
  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center gap-3">
        <Skeleton className="h-8 w-8 rounded-lg" />
        <Skeleton className="h-6 w-32" />
      </div>
      {[1, 2, 3, 4, 5, 6].map((i) => (
        <Card key={i}>
          <CardHeader className="pb-3">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56 mt-1" />
          </CardHeader>
          <CardContent className="space-y-3">
            {[1, 2, 3].map((j) => (
              <div key={j} className="flex items-center justify-between">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-8 w-32" />
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}


// ============ 自定义 OpenAI 兼容服务商管理 ============
interface CustomProvider {
  id: string
  createdBy?: string
  name: string
  baseUrl: string
  apiKeyMasked: string
  apiKeyConfigured: boolean
  models: Array<{ id: string; name: string; inputPrice?: number; outputPrice?: number }>
  enabled: boolean
  createdAt: string
}

function CustomProvidersSection() {
  const currentUser = useCurrentUser()
  const role = currentUser?.role ?? null
  const canManage = (provider: CustomProvider) =>
    role === 'admin' || (!!currentUser && provider.createdBy !== '' && provider.createdBy === currentUser.id)
  const [providers, setProviders] = useState<CustomProvider[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<CustomProvider | null>(null)
  // 表单
  const [formName, setFormName] = useState('')
  const [formBaseUrl, setFormBaseUrl] = useState('')
  const [formApiKey, setFormApiKey] = useState('')
  const [formModels, setFormModels] = useState('') // 逗号或换行分隔的模型 id
  const [saving, setSaving] = useState(false)
  // 远程模型拉取状态
  const [fetchingRemote, setFetchingRemote] = useState(false)
  const [remoteModels, setRemoteModels] = useState<CustomProviderModelItem[]>([])
  const [remoteSearch, setRemoteSearch] = useState('')
  const [remoteLatency, setRemoteLatency] = useState<number | null>(null)
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [providerPing, setProviderPing] = useState<Record<string, { ok: boolean; latencyMs: number; count?: number }>>({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api<{ providers: CustomProvider[] }>('/api/providers/custom')
      setProviders(data.providers.map((provider) => ({ ...provider, createdBy: provider.createdBy || '' })))
    } catch (e) {
      toast.error('加载自定义服务商失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setFormName('')
    setFormBaseUrl('https://')
    setFormApiKey('')
    setFormModels('')
    setRemoteModels([])
    setRemoteSearch('')
    setRemoteLatency(null)
    setDialogOpen(true)
  }

  const openEdit = (p: CustomProvider) => {
    setEditing(p)
    setFormName(p.name)
    setFormBaseUrl(p.baseUrl)
    setFormApiKey('') // 留空=不修改
    // 保留价格信息：model-id=展示名=输入价格=输出价格
    setFormModels(p.models.map((m) => {
      let line = `${m.id}=${m.name}`
      if (m.inputPrice !== undefined || m.outputPrice !== undefined) {
        line += `=${m.inputPrice ?? ''}=${m.outputPrice ?? ''}`
      }
      return line
    }).join('\n'))
    setRemoteModels([])
    setRemoteSearch('')
    setRemoteLatency(null)
    setDialogOpen(true)
  }

  const formatModelLine = (m: CustomProviderModelItem) => {
    let line = `${m.id}=${m.name || m.id}`
    if (m.inputPrice !== undefined || m.outputPrice !== undefined) {
      line += `=${m.inputPrice ?? ''}=${m.outputPrice ?? ''}`
    }
    return line
  }

  const applyPreset = (presetKey: string) => {
    const preset = PROVIDER_PRESETS.find((item) => item.key === presetKey)
    if (!preset) return
    setFormName(preset.name)
    setFormBaseUrl(preset.baseUrl)
    setFormModels(preset.defaultModels.map(formatModelLine).join('\n'))
    toast.success(`已填入「${preset.name}」预设配置，填写 API Key 后可拉取完整模型列表`)
  }

  const handleFetchModelsInDialog = async () => {
    if (!formBaseUrl.trim() || formBaseUrl.trim() === 'https://') {
      toast.error('请先填写有效的服务商 Base URL')
      return
    }
    setFetchingRemote(true)
    try {
      const res = await api<{
        ok: boolean
        latencyMs: number
        models: CustomProviderModelItem[]
        error?: string
      }>('/api/providers/custom/fetch-models', {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: formBaseUrl.trim(),
          apiKey: formApiKey.trim(),
          providerId: editing?.id,
        }),
      })
      setRemoteLatency(res.latencyMs)
      if (!res.ok) {
        toast.error('远程模型拉取失败', { description: res.error || '请检查 Base URL 与 API Key' })
        return
      }
      setRemoteModels(res.models || [])
      if (res.models.length === 0) {
        toast.info('服务端连接成功，但未返回模型列表')
      } else {
        toast.success(`成功拉取到 ${res.models.length} 个模型（响应 ${res.latencyMs}ms）`)
      }
    } catch (e) {
      toast.error('拉取模型失败', { description: (e as Error).message })
    } finally {
      setFetchingRemote(false)
    }
  }

  const appendDiscoveredModel = (model: CustomProviderModelItem) => {
    const current = parseModels(formModels)
    if (current.some((m) => m.id === model.id)) {
      toast.info(`模型 ${model.id} 已在列表中`)
      return
    }
    const nextLine = formatModelLine(model)
    setFormModels((prev) => (prev.trim() ? `${prev.trim()}\n${nextLine}` : nextLine))
  }

  const appendAllFilteredModels = (modelsToImport: CustomProviderModelItem[]) => {
    const current = parseModels(formModels)
    const existingIds = new Set(current.map((m) => m.id))
    const newLines = modelsToImport
      .filter((m) => !existingIds.has(m.id))
      .map(formatModelLine)
    if (newLines.length === 0) {
      toast.info('当前筛选的模型已全部在列表中')
      return
    }
    setFormModels((prev) =>
      prev.trim() ? `${prev.trim()}\n${newLines.join('\n')}` : newLines.join('\n')
    )
    toast.success(`已导入 ${newLines.length} 个模型`)
  }

  const handleSyncProviderModels = async (p: CustomProvider) => {
    setSyncingId(p.id)
    try {
      const res = await api<{
        ok: boolean
        latencyMs: number
        discoveredCount: number
        addedCount: number
        totalModels: number
        error?: string
      }>(`/api/providers/custom/${p.id}/sync-models`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      if (!res.ok) {
        setProviderPing((prev) => ({
          ...prev,
          [p.id]: { ok: false, latencyMs: res.latencyMs },
        }))
        toast.error(`「${p.name}」模型拉取失败`, { description: res.error })
        return
      }
      setProviderPing((prev) => ({
        ...prev,
        [p.id]: { ok: true, latencyMs: res.latencyMs, count: res.discoveredCount },
      }))
      toast.success(
        `「${p.name}」同步完成：发现 ${res.discoveredCount} 个模型，新增 ${res.addedCount} 个（${res.latencyMs}ms）`
      )
      load()
    } catch (e) {
      toast.error('同步模型失败', { description: (e as Error).message })
    } finally {
      setSyncingId(null)
    }
  }

  const parseModels = (text: string): Array<{ id: string; name: string; inputPrice?: number; outputPrice?: number }> => {
    return text
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((line) => {
        // 支持格式：
        //   "model-id"                          → { id, name: id }
        //   "model-id=展示名"                    → { id, name }
        //   "model-id=展示名=输入价格=输出价格"    → { id, name, inputPrice, outputPrice }
        const parts = line.split('=').map((s) => s.trim())
        const id = parts[0]
        const name = parts[1] || id
        const item: { id: string; name: string; inputPrice?: number; outputPrice?: number } = { id, name }
        if (parts[2] !== undefined && parts[2] !== '') {
          const ip = parseFloat(parts[2])
          if (!Number.isNaN(ip)) item.inputPrice = ip
        }
        if (parts[3] !== undefined && parts[3] !== '') {
          const op = parseFloat(parts[3])
          if (!Number.isNaN(op)) item.outputPrice = op
        }
        return item
      })
  }

  const handleSave = async () => {
    if (!formName.trim() || !formBaseUrl.trim()) {
      toast.error('名称和 Base URL 必填')
      return
    }
    setSaving(true)
    try {
      const models = parseModels(formModels)
      const payload: Record<string, unknown> = {
        name: formName.trim(),
        baseUrl: formBaseUrl.trim(),
        models,
      }
      // apiKey: 空字符串=不修改（编辑时），新建时空=不填
      if (formApiKey) {
        payload.apiKey = formApiKey
      } else if (!editing) {
        payload.apiKey = ''
      } else {
        payload.apiKey = '' // 不修改
      }

      if (editing) {
        await api(`/api/providers/custom/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        toast.success(`服务商「${formName}」已更新`)
      } else {
        await api('/api/providers/custom', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        toast.success(`服务商「${formName}」已创建`)
      }
      setDialogOpen(false)
      load()
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (p: CustomProvider) => {
    if (!confirm(`确认删除自定义服务商「${p.name}」？关联的模型将不可用。`)) return
    try {
      await api(`/api/providers/custom/${p.id}`, { method: 'DELETE' })
      toast.success(`已删除「${p.name}」`)
      load()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  const handleToggle = async (p: CustomProvider) => {
    try {
      await api(`/api/providers/custom/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !p.enabled }),
      })
      toast.success(`「${p.name}」已${p.enabled ? '禁用' : '启用'}`)
      load()
    } catch (e) {
      toast.error('操作失败', { description: (e as Error).message })
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-violet-500/15 text-violet-600 dark:text-violet-400">
                <Server className="h-3.5 w-3.5" />
              </div>
              自定义 OpenAI 兼容服务商
              <Badge variant="outline" className="h-5 text-[10px] font-normal">
                {providers.length} 个
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              接入任意 OpenAI 兼容 API：OneAPI / LiteLLM / Ollama / OpenRouter / vLLM / 私有部署等
            </CardDescription>
          </div>
          {role === 'admin' && (
            <Button size="sm" onClick={openCreate} className="h-8 gap-1.5 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white">
              <Plus className="h-3.5 w-3.5" />
              添加服务商
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2">
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-20 w-full rounded-lg" />
            ))}
          </div>
        ) : providers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-8 text-center">
            <Server className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
            <p className="text-sm text-muted-foreground">尚未添加自定义服务商</p>
            <p className="text-xs text-muted-foreground/70 mt-1">
              支持 OneAPI、LiteLLM、Ollama、OpenRouter 等任何兼容 OpenAI 接口格式的服务
            </p>
            {role === 'admin' && (
              <Button size="sm" variant="outline" onClick={openCreate} className="mt-3 h-8 gap-1.5">
                <Plus className="h-3.5 w-3.5" />
                添加第一个服务商
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {providers.map((p) => (
              <div
                key={p.id}
                className={cn(
                  'rounded-lg border p-3 transition-colors',
                  p.enabled
                    ? 'border-border bg-card/50 hover:border-violet-500/40'
                    : 'border-dashed border-border bg-muted/30 opacity-60'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{p.name}</span>
                      {p.enabled ? (
                        <Badge className="h-4 text-[9px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                          已启用
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="h-4 text-[9px] px-1.5 font-normal text-amber-600 dark:text-amber-400 border-amber-500/30">
                          已禁用
                        </Badge>
                      )}
                      {p.apiKeyConfigured ? (
                        <Badge className="h-4 text-[9px] px-1.5 bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-0">
                          Key 已配置
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="h-4 text-[9px] px-1.5 font-normal text-rose-600 dark:text-rose-400 border-rose-500/30">
                          未配置 Key
                        </Badge>
                      )}
                      <Badge variant="outline" className="h-4 text-[9px] px-1.5 font-mono">
                        {p.models.length} 模型
                      </Badge>
                      {providerPing[p.id] && (
                        <Badge
                          className={cn(
                            'h-4 text-[9px] px-1.5 border-0 font-mono',
                            providerPing[p.id].ok
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          )}
                        >
                          {providerPing[p.id].ok
                            ? `${providerPing[p.id].latencyMs}ms`
                            : '连接异常'}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground">
                      <span className="font-mono truncate">{p.baseUrl}</span>
                      {p.apiKeyConfigured && (
                        <span className="font-mono shrink-0">{p.apiKeyMasked}</span>
                      )}
                    </div>
                    {p.models.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {p.models.slice(0, 6).map((m) => (
                          <span key={m.id} className="text-[9px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 font-mono">
                            {m.name}
                          </span>
                        ))}
                        {p.models.length > 6 && (
                          <span className="text-[9px] text-muted-foreground">+{p.models.length - 6}</span>
                        )}
                      </div>
                    )}
                  </div>
                  {canManage(p) && (
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px] gap-1"
                        disabled={syncingId === p.id}
                        onClick={() => handleSyncProviderModels(p)}
                        title="从服务商 /models 接口一键拉取并同步最新模型"
                      >
                        {syncingId === p.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Download className="h-3 w-3 text-violet-500" />
                        )}
                        拉取模型
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => handleToggle(p)} title={p.enabled ? '禁用' : '启用'}>
                        <Power className={cn('h-3.5 w-3.5', p.enabled ? 'text-emerald-500' : 'text-muted-foreground')} />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => openEdit(p)} title="编辑">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive hover:bg-destructive hover:text-destructive-foreground" onClick={() => handleDelete(p)} title="删除">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-start gap-2 text-[11px] text-muted-foreground mt-3">
          <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-violet-500" />
          <div className="space-y-1">
            <div>自定义服务商的模型 ID 格式为 <span className="font-mono text-violet-600 dark:text-violet-400">custom:&#123;服务商ID&#125;:&#123;模型ID&#125;</span>，可在智能体编辑中选择。</div>
            <div>模型列表每行一个，格式 <span className="font-mono">model-id=展示名</span> 或直接填 <span className="font-mono">model-id</span>。</div>
            <div>常见 Base URL 示例：OneAPI <span className="font-mono">https://oneapi.example.com/v1</span>、Ollama <span className="font-mono">http://localhost:11434/v1</span>、OpenRouter <span className="font-mono">https://openrouter.ai/api/v1</span></div>
          </div>
        </div>
      </CardContent>

      {/* 新建/编辑 Dialog */}
      <Dialog open={role === 'admin' && dialogOpen} onOpenChange={(open) => { if (role === 'admin') setDialogOpen(open) }}>
        <DialogContent className="sm:max-w-xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑自定义服务商' : '添加自定义服务商'}</DialogTitle>
            <DialogDescription className="text-xs">
              接入任意 OpenAI 兼容 API 端点，支持一键预设与从服务端实时拉取模型列表
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {!editing && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">主流服务商快捷预设</Label>
                <div className="flex flex-wrap gap-1.5">
                  {PROVIDER_PRESETS.map((preset) => (
                    <Button
                      key={preset.key}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => applyPreset(preset.key)}
                      className="h-6 px-2 text-[11px] hover:border-violet-500/50 hover:text-violet-600 dark:hover:text-violet-400"
                    >
                      <Zap className="h-2.5 w-2.5 mr-1 text-violet-500" />
                      {preset.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs">服务商名称</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="如：我的 OneAPI 中转"
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Base URL</Label>
              <Input
                value={formBaseUrl}
                onChange={(e) => setFormBaseUrl(e.target.value)}
                placeholder="https://oneapi.example.com/v1"
                className="h-9 font-mono text-xs"
              />
              <p className="text-[10px] text-muted-foreground">兼容 OpenAI 的 /chat/completions 端点地址（不含 /chat/completions）</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1.5">
                <Key className="h-3 w-3" />
                API Key
                {editing && editing.apiKeyConfigured ? '（留空不修改）' : ''}
              </Label>
              <Input
                type="password"
                value={formApiKey}
                onChange={(e) => setFormApiKey(e.target.value)}
                placeholder={editing && editing.apiKeyConfigured ? `已配置 ${editing.apiKeyMasked}，留空不修改` : 'sk-...'}
                className="h-9 font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">模型列表</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={fetchingRemote}
                  onClick={handleFetchModelsInDialog}
                  className="h-7 px-2.5 text-xs gap-1.5 border-violet-500/30 text-violet-600 dark:text-violet-400 hover:bg-violet-500/10"
                >
                  {fetchingRemote ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Download className="h-3 w-3" />
                  )}
                  从服务端拉取模型
                  {remoteLatency !== null && (
                    <span className="font-mono text-[10px] opacity-80">({remoteLatency}ms)</span>
                  )}
                </Button>
              </div>
              {remoteModels.length > 0 && (() => {
                const filtered = remoteModels.filter(
                  (m) =>
                    !remoteSearch.trim() ||
                    m.id.toLowerCase().includes(remoteSearch.toLowerCase()) ||
                    m.name.toLowerCase().includes(remoteSearch.toLowerCase())
                )
                return (
                  <div className="rounded-lg border border-violet-500/30 bg-violet-500/5 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-violet-700 dark:text-violet-300">
                        远端发现 {remoteModels.length} 个模型（点击单个添加或批量导入）
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={remoteSearch}
                          onChange={(e) => setRemoteSearch(e.target.value)}
                          placeholder="搜索模型..."
                          className="h-6 w-32 text-[11px] px-2"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => appendAllFilteredModels(filtered)}
                          className="h-6 px-2 text-[10px]"
                        >
                          全部导入 ({filtered.length})
                        </Button>
                      </div>
                    </div>
                    <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1 pt-0.5">
                      {filtered.slice(0, 80).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => appendDiscoveredModel(m)}
                          className="inline-flex items-center gap-1 rounded border border-violet-500/20 bg-background/80 px-1.5 py-0.5 text-[10px] font-mono hover:border-violet-500 hover:bg-violet-500/10 transition-colors"
                          title={m.id}
                        >
                          <Plus className="h-2.5 w-2.5 text-violet-500" />
                          <span>{m.id}</span>
                          {(m.inputPrice !== undefined || m.outputPrice !== undefined) && (
                            <span className="text-[9px] text-muted-foreground">
                              ¥{m.inputPrice ?? 0}/{m.outputPrice ?? 0}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })()}
              <Textarea
                value={formModels}
                onChange={(e) => setFormModels(e.target.value)}
                placeholder={'gpt-4o=GPT-4o\ngpt-4o-mini=GPT-4o Mini=10=30\nclaude-3-5-sonnet=Claude 3.5 Sonnet=21.6=105.84'}
                className="min-h-[100px] font-mono text-xs"
              />
              <p className="text-[10px] text-muted-foreground">
                每行一个，格式 <span className="font-mono">model-id=展示名</span> 或 <span className="font-mono">model-id=展示名=输入价格=输出价格</span>（价格单位：元/百万 tokens）
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="h-9">
              取消
            </Button>
            <Button onClick={handleSave} disabled={saving} className="h-9 gap-1.5 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editing ? '保存修改' : '创建服务商'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ============ MoonBit 智能路由与负载均衡 Section ============
interface ModelRouteItem {
  id: string
  name: string
  taskType: 'general' | 'code' | 'research' | 'creative' | 'analysis'
  providerId: string
  modelName: string
  priority: number
  maxTokens: number
  temperature: number
  enabled: boolean
}

interface RoutingAnalyticsSummary {
  strategy: 'weighted_score' | 'latency_first' | 'cost_first' | 'round_robin'
  totalCalls: number
  activeRouteRules: number
  nodes: Array<{
    providerId: string
    providerName: string
    modelName: string
    calls: number
    successRate: number
    loadShare: number
    avgLatencyMs: number
    p95LatencyMs: number
    totalTokens: number
    cost: number
    healthy: boolean
  }>
}

const TASK_TYPE_LABELS: Record<string, string> = {
  general: '通用对话 (general)',
  code: '代码研发 (code)',
  research: '深度调研 (research)',
  analysis: '推理分析 (analysis)',
  creative: '创意写作 (creative)',
}

const STRATEGY_OPTIONS: Array<{
  value: 'weighted_score' | 'latency_first' | 'cost_first' | 'round_robin'
  label: string
  desc: string
}> = [
  {
    value: 'weighted_score',
    label: 'MoonBit 综合智能评分',
    desc: '综合成功率(35%) + 优先级(25%) + 响应延迟(20%) + 负载均衡(15%) + 成本(10%) + 连续失败熔断',
  },
  {
    value: 'latency_first',
    label: '最低延迟优先 (Latency First)',
    desc: '优先路由至近期平均响应最快且健康的服务商节点',
  },
  {
    value: 'cost_first',
    label: '最低成本优先 (Cost First)',
    desc: '在健康可用节点中优先选择 Token 单价最低的模型',
  },
  {
    value: 'round_robin',
    label: '加权负载均衡 (Load Balance)',
    desc: '动态平衡各服务商调用占比，避免单一通道限流 (429)',
  },
]

function SmartModelRoutingSection() {
  const [routes, setRoutes] = useState<ModelRouteItem[]>([])
  const [strategy, setStrategy] = useState<
    'weighted_score' | 'latency_first' | 'cost_first' | 'round_robin'
  >('weighted_score')
  const [analytics, setAnalytics] = useState<RoutingAnalyticsSummary | null>(null)
  const [providers, setProviders] = useState<CustomProvider[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formName, setFormName] = useState('')
  const [formTaskType, setFormTaskType] = useState<
    'general' | 'code' | 'research' | 'creative' | 'analysis'
  >('general')
  const [formProviderId, setFormProviderId] = useState('')
  const [formModelName, setFormModelName] = useState('')
  const [formPriority, setFormPriority] = useState('80')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [routeData, providerData] = await Promise.all([
        api<{
          routes: ModelRouteItem[]
          strategy: RoutingAnalyticsSummary['strategy']
          analytics: RoutingAnalyticsSummary
        }>('/api/model-routes'),
        api<{ providers: CustomProvider[] }>('/api/providers/custom'),
      ])
      setRoutes(routeData.routes || [])
      if (routeData.strategy) setStrategy(routeData.strategy)
      setAnalytics(routeData.analytics || null)
      setProviders(providerData.providers || [])
    } catch {
      // ignore initial error
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleStrategyChange = async (
    nextStrategy: 'weighted_score' | 'latency_first' | 'cost_first' | 'round_robin'
  ) => {
    setStrategy(nextStrategy)
    try {
      await api('/api/model-routes', {
        method: 'PUT',
        body: JSON.stringify({ strategy: nextStrategy }),
      })
      toast.success('已切换智能路由负载策略')
      load()
    } catch (e) {
      toast.error('切换策略失败', { description: (e as Error).message })
    }
  }

  const openCreateRoute = () => {
    const firstProvider = providers.find((p) => p.enabled && p.models.length > 0) || providers[0]
    setFormName('')
    setFormTaskType('general')
    setFormProviderId(firstProvider?.id || '')
    setFormModelName(firstProvider?.models[0]?.id || '')
    setFormPriority('80')
    setDialogOpen(true)
  }

  const handleCreateRoute = async () => {
    if (!formName.trim() || !formProviderId || !formModelName.trim()) {
      toast.error('请填写路由名称、服务商与模型')
      return
    }
    setSaving(true)
    try {
      await api('/api/model-routes', {
        method: 'POST',
        body: JSON.stringify({
          name: formName.trim(),
          taskType: formTaskType,
          providerId: formProviderId,
          modelName: formModelName.trim(),
          priority: Math.min(100, Math.max(1, Number(formPriority) || 80)),
          maxTokens: 4096,
          temperature: 0.7,
        }),
      })
      toast.success(`路由规则「${formName}」已添加`)
      setDialogOpen(false)
      load()
    } catch (e) {
      toast.error('创建路由失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteRoute = async (id: string, name: string) => {
    try {
      await api(`/api/model-routes?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
      toast.success(`已删除路由规则「${name}」`)
      load()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  const selectedProvider = providers.find((p) => p.id === formProviderId)

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
                <Route className="h-3.5 w-3.5" />
              </div>
              MoonBit 智能路由与负载均衡
              <Badge variant="outline" className="h-5 text-[10px] font-normal">
                自动容灾 & 权重分发
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              基于实时延迟、成功率、成本与连续失败熔断的确定性多服务商负载均衡引擎
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={load} className="h-8 text-xs">
              <RefreshCw className="h-3 w-3 mr-1" />
              刷新状态
            </Button>
            <Button size="sm" onClick={openCreateRoute} className="h-8 text-xs gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              新增路由规则
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 策略选择 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {STRATEGY_OPTIONS.map((opt) => {
            const active = strategy === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleStrategyChange(opt.value)}
                className={cn(
                  'flex flex-col items-start rounded-lg border p-2.5 text-left transition-all',
                  active
                    ? 'border-cyan-500/60 bg-cyan-500/5 shadow-xs'
                    : 'border-border hover:border-cyan-500/30'
                )}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-medium">{opt.label}</span>
                  {active && (
                    <Badge className="h-4 text-[9px] px-1.5 bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-0">
                      当前生效
                    </Badge>
                  )}
                </div>
                <span className="text-[10px] text-muted-foreground mt-1 leading-relaxed">
                  {opt.desc}
                </span>
              </button>
            )
          })}
        </div>

        {/* 路由规则列表 */}
        {routes.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground">
              场景路由权重规则（{routes.length} 条）
            </div>
            <div className="space-y-1.5">
              {routes.map((r) => {
                const pName =
                  providers.find((p) => p.id === r.providerId)?.name || r.providerId
                return (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/70 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="font-medium">{r.name}</span>
                      <Badge variant="secondary" className="h-4 text-[10px] px-1.5">
                        {TASK_TYPE_LABELS[r.taskType] || r.taskType}
                      </Badge>
                      <span className="text-muted-foreground font-mono">
                        {pName} / {r.modelName}
                      </span>
                      <Badge variant="outline" className="h-4 text-[10px] font-mono">
                        权重 {r.priority}
                      </Badge>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 text-destructive"
                      onClick={() => handleDeleteRoute(r.id, r.name)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* 实时节点负载与健康监控 */}
        {!loading && analytics && analytics.nodes.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-emerald-500" />
                实时节点负载与健康度（近 14 天共 {analytics.totalCalls} 次调度）
              </span>
            </div>
            <div className="space-y-1.5">
              {analytics.nodes.slice(0, 8).map((n) => (
                <div
                  key={`${n.providerId}-${n.modelName}`}
                  className="rounded-md border border-border/60 bg-muted/20 p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={cn(
                          'h-2 w-2 rounded-full shrink-0',
                          n.healthy ? 'bg-emerald-500' : 'bg-rose-500'
                        )}
                      />
                      <span className="font-medium truncate">{n.providerName}</span>
                      <span className="font-mono text-muted-foreground truncate">
                        {n.modelName}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-muted-foreground shrink-0 font-mono">
                      <span>负载 {n.loadShare}%</span>
                      <span>{n.calls} 次</span>
                      <span>成功率 {n.successRate}%</span>
                      <span>{n.avgLatencyMs > 0 ? `${n.avgLatencyMs}ms` : '—'}</span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-all"
                      style={{ width: `${Math.max(n.calls > 0 ? 4 : 0, n.loadShare)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>新增智能路由权重规则</DialogTitle>
            <DialogDescription className="text-xs">
              为特定任务场景绑定服务商与模型权重，支持多服务商自动负载均衡与故障转移
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">规则名称</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="如：代码研发主路由"
                className="h-8 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">任务场景</Label>
                <Select
                  value={formTaskType}
                  onValueChange={(v) => setFormTaskType(v as ModelRouteItem['taskType'])}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(TASK_TYPE_LABELS).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">优先级权重 (1-100)</Label>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={formPriority}
                  onChange={(e) => setFormPriority(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">目标服务商</Label>
              <Select
                value={formProviderId}
                onValueChange={(v) => {
                  setFormProviderId(v)
                  const target = providers.find((p) => p.id === v)
                  if (target?.models[0]) setFormModelName(target.models[0].id)
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="选择服务商" />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">目标模型 ID</Label>
              {selectedProvider && selectedProvider.models.length > 0 ? (
                <Select value={formModelName} onValueChange={setFormModelName}>
                  <SelectTrigger className="h-8 text-xs font-mono">
                    <SelectValue placeholder="选择模型" />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedProvider.models.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} ({m.id})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={formModelName}
                  onChange={(e) => setFormModelName(e.target.value)}
                  placeholder="如 deepseek-chat"
                  className="h-8 text-xs font-mono"
                />
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="h-8 text-xs">
              取消
            </Button>
            <Button onClick={handleCreateRoute} disabled={saving} className="h-8 text-xs">
              {saving && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
              保存路由规则
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ============ 账号安全 Section ============

// 当前用户信息类型（与 /api/auth/me 返回结构对齐）
type MeUser = {
  id: string
  username: string
  role: string
  otpEnabled: boolean
  otpEnabledAt: string | null
  lastPasswordChangeAt: string | null
  matrixUserId: string
  matrixHomeserver: string
  createdAt: string
}

// 相对时间格式化（"3 天前"）
function relativeTime(iso: string | null): string {
  if (!iso) return '从未'
  const date = new Date(iso)
  if (isNaN(date.getTime())) return '从未'
  const diff = Date.now() - date.getTime()
  const sec = Math.floor(diff / 1000)
  if (sec < 60) return '刚刚'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day} 天前`
  const month = Math.floor(day / 30)
  if (month < 12) return `${month} 个月前`
  return `${Math.floor(month / 12)} 年前`
}

// 绝对时间格式化
function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// 密码强度校验（与后端一致：≥8位 + 含字母+数字）
function passwordStrength(pw: string): { ok: boolean; msg: string } {
  if (!pw) return { ok: false, msg: '请输入新密码' }
  if (pw.length < 8) return { ok: false, msg: '密码至少 8 位' }
  const hasLetter = /[a-zA-Z]/.test(pw)
  const hasDigit = /[0-9]/.test(pw)
  if (!hasLetter || !hasDigit) return { ok: false, msg: '需同时包含字母和数字' }
  return { ok: true, msg: '强度合格' }
}

function AccountSecuritySection() {
  // ===== 用户信息 =====
  const [me, setMe] = useState<MeUser | null>(null)
  const [meLoading, setMeLoading] = useState(true)
  const [meError, setMeError] = useState<string | null>(null)

  // ===== 修改密码表单 =====
  const [curPw, setCurPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [showCurPw, setShowCurPw] = useState(false)
  const [showNewPw, setShowNewPw] = useState(false)
  const [showConfirmPw, setShowConfirmPw] = useState(false)
  const [changingPw, setChangingPw] = useState(false)

  // ===== OTP 启用流程 Dialog =====
  const [enableOpen, setEnableOpen] = useState(false)
  const [enableStep, setEnableStep] = useState<1 | 2 | 3>(1)
  const [setupData, setSetupData] = useState<{
    secret: string
    uri: string
    qrSvg: string
  } | null>(null)
  const [setupLoading, setSetupLoading] = useState(false)
  const [otpToken, setOtpToken] = useState('')
  const [enabling, setEnabling] = useState(false)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [codesCopied, setCodesCopied] = useState(false)
  const [secretCopied, setSecretCopied] = useState(false)

  // ===== OTP 禁用 Dialog =====
  const [disableOpen, setDisableOpen] = useState(false)
  const [disablePw, setDisablePw] = useState('')
  const [showDisablePw, setShowDisablePw] = useState(false)
  const [disabling, setDisabling] = useState(false)

  // ===== 数据导出与账号删除 =====
  const [exporting, setExporting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deletingAccount, setDeletingAccount] = useState(false)

  // ===== API 访问令牌 =====
  const [apiTokens, setApiTokens] = useState<Array<{
    id: string
    name: string
    prefix: string
    scopes: string[]
    createdAt: string
    lastUsedAt: string | null
    expiresAt: string | null
    expired: boolean
  }>>([])
  const [apiTokensLoading, setApiTokensLoading] = useState(false)
  const [creatingApiToken, setCreatingApiToken] = useState(false)
  const [newTokenName, setNewTokenName] = useState('')
  const [newTokenScope, setNewTokenScope] = useState<'read' | 'write'>('write')
  const [newTokenExpiry, setNewTokenExpiry] = useState<'30' | '90' | '365' | 'never'>('90')
  const [createdToken, setCreatedToken] = useState<string | null>(null)
  const [createdTokenCopied, setCreatedTokenCopied] = useState(false)

  // 加载用户信息
  const loadMe = useCallback(async () => {
    setMeLoading(true)
    setMeError(null)
    try {
      const data = await api<{ ok: true; user: MeUser } | { error: string }>(
        '/api/auth/me'
      )
      if ('ok' in data && data.ok) {
        setMe(data.user)
      } else if ('error' in data) {
        setMeError(data.error)
      }
    } catch (e) {
      setMeError(e instanceof Error ? e.message : '获取用户信息失败')
    } finally {
      setMeLoading(false)
    }
  }, [])

  useEffect(() => {
    loadMe()
  }, [loadMe])

  const loadApiTokens = useCallback(async () => {
    setApiTokensLoading(true)
    try {
      const data = await api<{ tokens: typeof apiTokens }>('/api/account/api-tokens')
      setApiTokens(data.tokens || [])
    } catch {
      setApiTokens([])
    } finally {
      setApiTokensLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadApiTokens()
  }, [loadApiTokens])

  const handleCreateApiToken = async () => {
    setCreatingApiToken(true)
    try {
      const data = await api<{ ok: true; token: string }>('/api/account/api-tokens', {
        method: 'POST',
        body: JSON.stringify({
          name: newTokenName.trim() || '自动化脚本',
          scopes: newTokenScope === 'write' ? ['read', 'write'] : ['read'],
          expiresInDays: newTokenExpiry === 'never' ? null : Number(newTokenExpiry),
        }),
      })
      setCreatedToken(data.token)
      setCreatedTokenCopied(false)
      setNewTokenName('')
      toast.success('API Token 已创建', { description: '明文只显示这一次，请立即复制保存。' })
      await loadApiTokens()
    } catch (error) {
      toast.error('创建 API Token 失败', { description: (error as Error).message })
    } finally {
      setCreatingApiToken(false)
    }
  }

  const handleRevokeApiToken = async (id: string, name: string) => {
    try {
      await api(`/api/account/api-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' })
      toast.success(`已吊销「${name}」`)
      if (createdToken) setCreatedToken(null)
      await loadApiTokens()
    } catch (error) {
      toast.error('吊销失败', { description: (error as Error).message })
    }
  }

  const copyCreatedToken = () => {
    if (!createdToken) return
    navigator.clipboard.writeText(createdToken)
    setCreatedTokenCopied(true)
    setTimeout(() => setCreatedTokenCopied(false), 2000)
    toast.success('Token 已复制')
  }

  // ===== 修改密码 =====
  const handleChangePw = async () => {
    if (!me) return
    const strength = passwordStrength(newPw)
    if (!strength.ok) {
      toast.error(strength.msg)
      return
    }
    if (newPw !== confirmPw) {
      toast.error('两次输入的新密码不一致')
      return
    }
    if (newPw === me.username) {
      toast.error('新密码不能与用户名相同')
      return
    }
    setChangingPw(true)
    try {
      const res = await api<{ ok: true } | { error: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: curPw,
            newPassword: newPw,
          }),
        }
      )
      if ('ok' in res && res.ok) {
        toast.success('密码修改成功', {
          description: '其他设备的登录会话已失效',
        })
        setCurPw('')
        setNewPw('')
        setConfirmPw('')
        await loadMe()
      } else if ('error' in res) {
        toast.error('密码修改失败', { description: res.error })
      }
    } catch (e) {
      toast.error('密码修改失败', {
        description: e instanceof Error ? e.message : '未知错误',
      })
    } finally {
      setChangingPw(false)
    }
  }

  // ===== OTP 启用：打开 Dialog 并请求 setup =====
  const startEnable = async () => {
    setEnableOpen(true)
    setEnableStep(1)
    setSetupData(null)
    setOtpToken('')
    setRecoveryCodes([])
    setSetupLoading(true)
    try {
      const data = await api<
        { ok: true; secret: string; uri: string; qrSvg: string } | { error: string }
      >('/api/auth/otp/setup', { method: 'POST' })
      if ('ok' in data && data.ok) {
        setSetupData({
          secret: data.secret,
          uri: data.uri,
          qrSvg: data.qrSvg,
        })
      } else if ('error' in data) {
        toast.error('生成二维码失败', { description: data.error })
        setEnableOpen(false)
      }
    } catch (e) {
      toast.error('生成二维码失败', {
        description: e instanceof Error ? e.message : '未知错误',
      })
      setEnableOpen(false)
    } finally {
      setSetupLoading(false)
    }
  }

  // ===== OTP 启用：验证 token =====
  const confirmEnable = async () => {
    if (!setupData) return
    if (otpToken.length !== 6) {
      toast.error('请输入 6 位验证码')
      return
    }
    setEnabling(true)
    try {
      const res = await api<
        { ok: true; recoveryCodes: string[] } | { error: string }
      >('/api/auth/otp/enable', {
        method: 'POST',
        body: JSON.stringify({
          secret: setupData.secret,
          token: otpToken,
        }),
      })
      if ('ok' in res && res.ok) {
        setRecoveryCodes(res.recoveryCodes)
        setEnableStep(3)
        toast.success('OTP 启用成功', {
          description: '请立即保存恢复码',
        })
      } else if ('error' in res) {
        toast.error('启用失败', { description: res.error })
      }
    } catch (e) {
      toast.error('启用失败', {
        description: e instanceof Error ? e.message : '未知错误',
      })
    } finally {
      setEnabling(false)
    }
  }

  // ===== OTP 启用：完成 =====
  const finishEnable = async () => {
    setEnableOpen(false)
    setOtpToken('')
    setRecoveryCodes([])
    setSetupData(null)
    setEnableStep(1)
    await loadMe()
  }

  // ===== 复制恢复码 =====
  const copyRecoveryCodes = () => {
    if (recoveryCodes.length === 0) return
    navigator.clipboard.writeText(recoveryCodes.join('\n'))
    setCodesCopied(true)
    setTimeout(() => setCodesCopied(false), 2000)
    toast.success('恢复码已复制到剪贴板')
  }

  // ===== 下载恢复码 =====
  const downloadRecoveryCodes = () => {
    if (recoveryCodes.length === 0) return
    const text = `AgentForge 恢复码\n生成时间: ${new Date().toLocaleString('zh-CN')}\n\n${recoveryCodes
      .map((c, i) => `${i + 1}. ${c}`)
      .join('\n')}\n\n请妥善保存，每个恢复码只能使用一次。`
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'agentforge-recovery-codes.txt'
    a.click()
    URL.revokeObjectURL(url)
    toast.success('恢复码已下载')
  }

  // ===== OTP 禁用 =====
  const handleDisable = async () => {
    if (!disablePw) {
      toast.error('请输入登录密码')
      return
    }
    setDisabling(true)
    try {
      const res = await api<{ ok: true } | { error: string }>(
        '/api/auth/otp/disable',
        {
          method: 'POST',
          body: JSON.stringify({ password: disablePw }),
        }
      )
      if ('ok' in res && res.ok) {
        toast.success('OTP 已禁用', {
          description: '需要重新登录',
        })
        // 后端吊销了所有 session（含当前），跳转登录页
        setTimeout(() => {
          window.location.href = '/login'
        }, 1200)
      } else if ('error' in res) {
        toast.error('禁用失败', { description: res.error })
      }
    } catch (e) {
      toast.error('禁用失败', {
        description: e instanceof Error ? e.message : '未知错误',
      })
    } finally {
      setDisabling(false)
    }
  }

  const handleExportAccount = async () => {
    setExporting(true)
    try {
      const data = await api<{ url: string }>('/api/account/export', { method: 'POST' })
      const link = document.createElement('a')
      link.href = data.url
      link.download = ''
      document.body.appendChild(link)
      link.click()
      link.remove()
      toast.success('已开始下载账号数据', { description: '链接 5 分钟内有效，包含你的会话、任务与偏好设置。' })
    } catch (error) {
      toast.error('导出失败', { description: (error as Error).message })
    } finally {
      setExporting(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') {
      toast.error('请输入 DELETE 以确认')
      return
    }
    setDeletingAccount(true)
    try {
      await api('/api/account', { method: 'DELETE' })
      toast.success('账号已永久删除')
      window.location.href = '/login'
    } catch (error) {
      toast.error('删除账号失败', { description: (error as Error).message })
    } finally {
      setDeletingAccount(false)
    }
  }

  const strength = passwordStrength(newPw)
  const pwMatch = !!newPw && !!confirmPw && newPw === confirmPw
  const pwMismatch = !!confirmPw && newPw !== confirmPw

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <Shield className="h-3.5 w-3.5" />
          </div>
          账号安全
        </CardTitle>
        <CardDescription className="text-xs">
          管理登录密码与二次验证
        </CardDescription>
      </CardHeader>
      <CardContent className="divide-y divide-border/60">
        {/* ===== Section 1: 基本信息 ===== */}
        <div className="py-4 space-y-2.5">
          {meLoading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-4 w-48" />
            </div>
          ) : meError ? (
            <div className="flex items-center gap-2 text-sm text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{meError}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={loadMe}
                className="h-7 text-xs ml-1"
              >
                重试
              </Button>
            </div>
          ) : me ? (
            <>
              <div className="flex items-center gap-2 text-sm flex-wrap">
                <User className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="text-muted-foreground">用户名</span>
                <span className="font-medium font-mono">{me.username}</span>
                <Badge variant="outline" className="text-[9px] font-normal">
                  {me.role}
                </Badge>
              </div>
              <div className="flex items-center gap-2 text-sm flex-wrap">
                <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="text-muted-foreground">密码最后修改</span>
                <span className="font-medium">
                  {relativeTime(me.lastPasswordChangeAt)}
                </span>
                {me.lastPasswordChangeAt && (
                  <span className="text-xs text-muted-foreground">
                    （{formatDateTime(me.lastPasswordChangeAt)}）
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-sm flex-wrap">
                {me.otpEnabled ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <Shield className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                )}
                <span className="text-muted-foreground">二次验证 (OTP)</span>
                {me.otpEnabled ? (
                  <Badge className="h-5 text-[10px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                    <ShieldCheck className="h-2.5 w-2.5 mr-0.5" />
                    已启用
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="h-5 text-[10px] px-1.5 font-normal text-amber-600 dark:text-amber-400 border-amber-500/30"
                  >
                    <AlertTriangle className="h-2.5 w-2.5 mr-0.5" />
                    未启用
                  </Badge>
                )}
                {me.otpEnabled && me.otpEnabledAt && (
                  <span className="text-xs text-muted-foreground">
                    （{relativeTime(me.otpEnabledAt)}启用）
                  </span>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* ===== Section 2: 修改密码 ===== */}
        <div className="py-4 space-y-3">
          <div className="flex items-center gap-2">
            <Key className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">修改密码</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* 当前密码 */}
            <div className="space-y-1.5">
              <Label className="text-xs">当前密码</Label>
              <div className="relative">
                <Input
                  type={showCurPw ? 'text' : 'password'}
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                  placeholder="输入当前密码"
                  className="pr-9 h-9 text-sm"
                  autoComplete="current-password"
                  disabled={changingPw}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowCurPw((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showCurPw ? '隐藏' : '显示'}
                >
                  {showCurPw ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
            {/* 新密码 */}
            <div className="space-y-1.5">
              <Label className="text-xs">新密码</Label>
              <div className="relative">
                <Input
                  type={showNewPw ? 'text' : 'password'}
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="≥8位，含字母+数字"
                  className="pr-9 h-9 text-sm"
                  autoComplete="new-password"
                  disabled={changingPw}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowNewPw((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showNewPw ? '隐藏' : '显示'}
                >
                  {showNewPw ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              {newPw && (
                <div
                  className={cn(
                    'text-[11px] flex items-center gap-1',
                    strength.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  )}
                >
                  {strength.ok ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  {strength.msg}
                </div>
              )}
            </div>
            {/* 确认新密码 */}
            <div className="space-y-1.5">
              <Label className="text-xs">确认新密码</Label>
              <div className="relative">
                <Input
                  type={showConfirmPw ? 'text' : 'password'}
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  placeholder="再次输入新密码"
                  className="pr-9 h-9 text-sm"
                  autoComplete="new-password"
                  disabled={changingPw}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowConfirmPw((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showConfirmPw ? '隐藏' : '显示'}
                >
                  {showConfirmPw ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              {pwMatch && (
                <div className="text-[11px] flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3 w-3" />
                  两次密码一致
                </div>
              )}
              {pwMismatch && (
                <div className="text-[11px] flex items-center gap-1 text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="h-3 w-3" />
                  两次密码不一致
                </div>
              )}
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={handleChangePw}
              disabled={
                changingPw ||
                !curPw ||
                !newPw ||
                !confirmPw ||
                !strength.ok ||
                pwMismatch
              }
              className="h-8"
            >
              {changingPw ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  提交中...
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5 mr-1.5" />
                  修改密码
                </>
              )}
            </Button>
          </div>
        </div>

        {/* ===== Section 3: OTP 二次验证 ===== */}
        <div className="py-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">二次验证 (OTP)</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {me?.otpEnabled ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled
                    className="h-8 text-xs"
                    title="恢复码只在启用时显示一次，请妥善保管"
                  >
                    <Key className="h-3.5 w-3.5 mr-1" />
                    查看恢复码
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDisableOpen(true)
                      setDisablePw('')
                      setShowDisablePw(false)
                    }}
                    className="h-8 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border-rose-500/30"
                  >
                    <Power className="h-3.5 w-3.5 mr-1" />
                    禁用二次验证
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  onClick={startEnable}
                  disabled={meLoading}
                  className="h-8"
                >
                  <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
                  启用二次验证
                </Button>
              )}
            </div>
          </div>
          {me?.otpEnabled ? (
            <div className="rounded-md bg-emerald-500/[0.06] border border-emerald-500/20 p-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-medium">二次验证已启用</div>
                {me.otpEnabledAt && (
                  <div className="text-[11px] mt-0.5 opacity-80">
                    启用时间：{formatDateTime(me.otpEnabledAt)}
                  </div>
                )}
                <div className="text-[11px] mt-1 opacity-80">
                  登录时除密码外需输入 6 位动态验证码。若验证器丢失，可使用恢复码登录。
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-md bg-amber-500/[0.06] border border-amber-500/20 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-medium">二次验证未启用</div>
                <div className="text-[11px] mt-1 opacity-80">
                  启用后登录时需额外输入动态验证码，可显著提升账号安全性。建议尽快启用。
                </div>
              </div>
            </div>
          )}
        </div>
      </CardContent>

      {/* ===== OTP 启用 Dialog（3 步） ===== */}
      <Dialog
        open={enableOpen}
        onOpenChange={(v) => {
          // 启用中或恢复码已展示时阻止意外关闭
          if (!v && (enabling || setupLoading)) return
          setEnableOpen(v)
        }}
      >
        <DialogContent className="sm:max-w-md" showCloseButton={!enabling && !setupLoading}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              启用二次验证
              <Badge
                variant="outline"
                className="text-[10px] font-normal ml-1"
              >
                {enableStep} / 3
              </Badge>
            </DialogTitle>
            <DialogDescription className="text-xs">
              {enableStep === 1 &&
                '使用 Google Authenticator / 微软身份验证器等扫码绑定'}
              {enableStep === 2 && '输入验证器显示的 6 位动态码完成绑定'}
              {enableStep === 3 && '请妥善保存恢复码，丢失验证器时可用于登录'}
            </DialogDescription>
          </DialogHeader>

          {/* Step 1: QR 码 */}
          {enableStep === 1 && (
            <div className="space-y-3">
              {setupLoading ? (
                <div className="flex flex-col items-center justify-center py-8 gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  <p className="text-xs text-muted-foreground">正在生成二维码...</p>
                </div>
              ) : setupData ? (
                <>
                  <div className="flex justify-center bg-white p-3 rounded-md border">
                    <div
                      dangerouslySetInnerHTML={{ __html: setupData.qrSvg }}
                      className="w-[220px] h-[220px] [&>svg]:w-full [&>svg]:h-full"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">
                      无法扫码？手动输入密钥
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={setupData.secret}
                        className="font-mono text-xs h-8"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          navigator.clipboard.writeText(setupData.secret)
                          setSecretCopied(true)
                          setTimeout(() => setSecretCopied(false), 2000)
                          toast.success('密钥已复制')
                        }}
                        className="h-8 px-2"
                      >
                        {secretCopied ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </Button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-center text-sm text-muted-foreground py-8">
                  生成二维码失败，请关闭后重试
                </div>
              )}
            </div>
          )}

          {/* Step 2: 输入验证码 */}
          {enableStep === 2 && (
            <div className="space-y-3">
              <div className="flex flex-col items-center gap-3 py-2">
                <InputOTP
                  maxLength={6}
                  value={otpToken}
                  onChange={(v) => setOtpToken(v)}
                  disabled={enabling}
                >
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>
                <p className="text-xs text-muted-foreground text-center">
                  打开验证器 App，输入显示的 6 位数字
                </p>
              </div>
            </div>
          )}

          {/* Step 3: 恢复码 */}
          {enableStep === 3 && (
            <div className="space-y-3">
              <div className="rounded-md bg-amber-500/[0.06] border border-amber-500/30 p-3 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-700 dark:text-amber-300 min-w-0">
                  <div className="font-medium">恢复码只显示一次</div>
                  <div className="mt-0.5 opacity-90">
                    每个恢复码仅可使用一次，丢失验证器时用于登录。请立即复制或下载保存。
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 p-3 rounded-md bg-muted/40 border font-mono text-xs">
                {recoveryCodes.map((c, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <span className="text-muted-foreground text-[10px] w-4 text-right shrink-0">
                      {i + 1}.
                    </span>
                    <span className="font-medium truncate">{c}</span>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={copyRecoveryCodes}
                  className="h-8 flex-1"
                >
                  {codesCopied ? (
                    <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  {codesCopied ? '已复制' : '复制全部'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={downloadRecoveryCodes}
                  className="h-8 flex-1"
                >
                  <Key className="h-3.5 w-3.5 mr-1.5" />
                  下载 .txt
                </Button>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            {enableStep === 1 && (
              <>
                <Button
                  variant="outline"
                  onClick={() => setEnableOpen(false)}
                  className="h-9"
                  disabled={setupLoading}
                >
                  取消
                </Button>
                <Button
                  onClick={() => setEnableStep(2)}
                  disabled={!setupData || setupLoading}
                  className="h-9"
                >
                  下一步
                </Button>
              </>
            )}
            {enableStep === 2 && (
              <>
                <Button
                  variant="outline"
                  onClick={() => setEnableStep(1)}
                  className="h-9"
                  disabled={enabling}
                >
                  上一步
                </Button>
                <Button
                  onClick={confirmEnable}
                  disabled={enabling || otpToken.length !== 6}
                  className="h-9"
                >
                  {enabling ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                      验证中...
                    </>
                  ) : (
                    '确认启用'
                  )}
                </Button>
              </>
            )}
            {enableStep === 3 && (
              <Button onClick={finishEnable} className="h-9 w-full">
                <Check className="h-3.5 w-3.5 mr-1.5" />
                我已保存恢复码
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== OTP 禁用 Dialog ===== */}
      <Dialog open={disableOpen} onOpenChange={(v) => {
        if (!v && disabling) return
        setDisableOpen(v)
      }}>
        <DialogContent className="sm:max-w-md" showCloseButton={!disabling}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-4 w-4" />
              禁用二次验证
            </DialogTitle>
            <DialogDescription className="text-xs">
              禁用后登录将不再需要动态验证码。此操作会吊销所有设备的登录状态，需要重新登录。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">请输入登录密码以确认</Label>
            <div className="relative">
              <Input
                type={showDisablePw ? 'text' : 'password'}
                value={disablePw}
                onChange={(e) => setDisablePw(e.target.value)}
                placeholder="登录密码"
                className="pr-9 h-9"
                autoComplete="current-password"
                disabled={disabling}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !disabling && disablePw) {
                    handleDisable()
                  }
                }}
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowDisablePw((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                aria-label={showDisablePw ? '隐藏' : '显示'}
              >
                {showDisablePw ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setDisableOpen(false)}
              disabled={disabling}
              className="h-9"
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={handleDisable}
              disabled={disabling || !disablePw}
              className="h-9"
            >
              {disabling ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  禁用中...
                </>
              ) : (
                <>
                  <Power className="h-3.5 w-3.5 mr-1.5" />
                  确认禁用
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== API 访问令牌 ===== */}
      <div className="py-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Key className="h-4 w-4 text-muted-foreground" />
            API 访问令牌
          </div>
          <Badge variant="outline" className="text-[10px]">
            Bearer 鉴权
          </Badge>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          为外部脚本或自动化创建令牌，请求时携带
          <code className="mx-1 rounded bg-muted px-1 py-0.5 text-[10px]">Authorization: Bearer &lt;token&gt;</code>
          即可调用平台 API。令牌只保存摘要，明文仅创建时显示一次；写操作需「读写」权限。
        </p>
        <a
          href="/api/api-docs"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
        >
          查看 API 文档与接入示例
          <ExternalLink className="h-3 w-3" />
        </a>

        {createdToken && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
            <div className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
              新令牌已生成，请立即复制保存（关闭后无法再次查看）
            </div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-background/80 px-2 py-1.5 font-mono text-[11px]">
                {createdToken}
              </code>
              <Button size="sm" variant="outline" className="h-8 shrink-0 text-xs" onClick={copyCreatedToken}>
                {createdTokenCopied ? <Check className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
                {createdTokenCopied ? '已复制' : '复制'}
              </Button>
              <Button size="sm" variant="ghost" className="h-8 shrink-0 text-xs" onClick={() => setCreatedToken(null)}>
                收起
              </Button>
            </div>
            <div className="text-[10px] text-muted-foreground">
              示例：curl -H &quot;Authorization: Bearer $TOKEN&quot; {typeof window !== 'undefined' ? window.location.origin : ''}/api/agents
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/20 p-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-1">
            <Label className="text-[11px]">令牌名称</Label>
            <Input
              value={newTokenName}
              onChange={(event) => setNewTokenName(event.target.value)}
              placeholder="例如：同步脚本 / CI"
              maxLength={60}
              className="h-8 text-xs"
            />
          </div>
          <div className="w-full space-y-1 sm:w-28">
            <Label className="text-[11px]">权限</Label>
            <Select value={newTokenScope} onValueChange={(value) => setNewTokenScope(value as 'read' | 'write')}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="read">只读</SelectItem>
                <SelectItem value="write">读写</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="w-full space-y-1 sm:w-28">
            <Label className="text-[11px]">有效期</Label>
            <Select value={newTokenExpiry} onValueChange={(value) => setNewTokenExpiry(value as '30' | '90' | '365' | 'never')}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="30">30 天</SelectItem>
                <SelectItem value="90">90 天</SelectItem>
                <SelectItem value="365">365 天</SelectItem>
                <SelectItem value="never">长期有效</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            size="sm"
            className="h-8 shrink-0 text-xs"
            disabled={creatingApiToken}
            onClick={() => void handleCreateApiToken()}
          >
            {creatingApiToken ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />}
            创建令牌
          </Button>
        </div>

        {apiTokensLoading && apiTokens.length === 0 ? (
          <Skeleton className="h-14 rounded-xl" />
        ) : apiTokens.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">尚未创建任何 API 令牌。</p>
        ) : (
          <div className="space-y-1.5">
            {apiTokens.map((token) => (
              <div
                key={token.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 px-3 py-2 text-xs"
              >
                <span className="font-medium">{token.name}</span>
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {token.prefix}…
                </code>
                <Badge variant="outline" className="text-[10px]">
                  {token.scopes.includes('write') ? '读写' : '只读'}
                </Badge>
                {token.expired && (
                  <Badge variant="outline" className="border-rose-500/30 text-[10px] text-rose-600 dark:text-rose-400">
                    已过期
                  </Badge>
                )}
                <span className="text-[10px] text-muted-foreground">
                  最近使用 {relativeTime(token.lastUsedAt)}
                  {token.expiresAt ? ` · 到期 ${new Date(token.expiresAt).toLocaleDateString()}` : ' · 长期有效'}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                  onClick={() => void handleRevokeApiToken(token.id, token.name)}
                >
                  <Trash2 className="mr-1 h-3 w-3" />
                  吊销
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ===== 数据主权：导出与删除 ===== */}
      <div className="py-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Download className="h-4 w-4 text-muted-foreground" />
          数据与账号主权
        </div>
        <p className="text-xs text-muted-foreground">
          你可以随时导出自己的业务数据（会话、任务、偏好与 Personal 数据），不包含密码、验证器密钥或模型 API Key；也可以永久删除账号。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            disabled={exporting}
            onClick={() => void handleExportAccount()}
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1.5" />}
            导出我的数据
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs text-rose-600 border-rose-500/30 hover:bg-rose-500/10"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            删除账号
          </Button>
        </div>
      </div>

      <Dialog open={deleteOpen} onOpenChange={(v) => { if (!deletingAccount) setDeleteOpen(v) }}>
        <DialogContent className="sm:max-w-md" showCloseButton={!deletingAccount}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-4 w-4" />
              永久删除账号
            </DialogTitle>
            <DialogDescription className="text-xs">
              此操作不可撤销：将删除登录会话、用户偏好与账号信息。管理员账号在仅剩一位时不可删除。建议先导出数据备份。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">输入 DELETE 确认</Label>
            <Input
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE"
              className="h-9 font-mono"
              disabled={deletingAccount}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteOpen(false)} disabled={deletingAccount} className="h-9">
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleDeleteAccount()}
              disabled={deletingAccount || deleteConfirmText !== 'DELETE'}
              className="h-9"
            >
              {deletingAccount ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
              永久删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

// ============ 模型价格配置 ============
interface ModelPricing {
  id: string
  modelKey: string
  displayName?: string | null
  inputPrice: number
  outputPrice: number
  currency: string
  enabled: boolean
  createdAt: string
  updatedAt: string
}

function ModelPricingSection() {
  const [pricings, setPricings] = useState<ModelPricing[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [initializing, setInitializing] = useState(false)
  // 新增表单
  const [formModelKey, setFormModelKey] = useState('')
  const [formDisplayName, setFormDisplayName] = useState('')
  const [formInputPrice, setFormInputPrice] = useState('')
  const [formOutputPrice, setFormOutputPrice] = useState('')
  const [saving, setSaving] = useState(false)
  // 行内编辑
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editInput, setEditInput] = useState('')
  const [editOutput, setEditOutput] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api<{ pricings: ModelPricing[] }>('/api/settings/model-pricing')
      setPricings(data.pricings)
    } catch (e) {
      toast.error('加载模型价格失败', { description: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleInitialize = async () => {
    if (!confirm('从已启用的自定义服务商同步模型价格到价格表？\n\n仅会写入尚未存在的模型，已有价格不会被覆盖。')) return
    setInitializing(true)
    try {
      const data = await api<{ ok: boolean; initialized: number; skipped: number }>('/api/settings/model-pricing/initialize', {
        method: 'POST',
      })
      if (data.initialized === 0) {
        toast.info('没有可同步的新价格', {
          description: data.skipped > 0
            ? `${data.skipped} 个模型已存在价格或服务商未填写价格`
            : '请先在自定义服务商中为模型填写输入/输出价格',
        })
      } else {
        toast.success(`已同步 ${data.initialized} 个模型价格`, {
          description: data.skipped > 0 ? `跳过 ${data.skipped} 个（已存在或无价格）` : undefined,
        })
      }
      load()
    } catch (e) {
      toast.error('初始化失败', { description: (e as Error).message })
    } finally {
      setInitializing(false)
    }
  }

  const handleAdd = async () => {
    if (!formModelKey.trim()) {
      toast.error('模型 Key 必填')
      return
    }
    const inputPrice = parseFloat(formInputPrice) || 0
    const outputPrice = parseFloat(formOutputPrice) || 0
    setSaving(true)
    try {
      await api('/api/settings/model-pricing', {
        method: 'POST',
        body: JSON.stringify({
          modelKey: formModelKey.trim(),
          displayName: formDisplayName.trim() || undefined,
          inputPrice,
          outputPrice,
          currency: 'CNY',
        }),
      })
      toast.success(`模型「${formModelKey}」价格已添加`)
      setDialogOpen(false)
      setFormModelKey('')
      setFormDisplayName('')
      setFormInputPrice('')
      setFormOutputPrice('')
      load()
    } catch (e) {
      toast.error('添加失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (p: ModelPricing) => {
    if (!confirm(`确认删除模型「${p.modelKey}」的自定义价格？删除后将回退到内置价格。`)) return
    try {
      await api(`/api/settings/model-pricing/${p.id}`, { method: 'DELETE' })
      toast.success(`已删除「${p.modelKey}」价格`)
      load()
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  const handleToggle = async (p: ModelPricing) => {
    try {
      await api(`/api/settings/model-pricing/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !p.enabled }),
      })
      toast.success(`「${p.modelKey}」已${p.enabled ? '禁用' : '启用'}`)
      load()
    } catch (e) {
      toast.error('操作失败', { description: (e as Error).message })
    }
  }

  const startEdit = (p: ModelPricing) => {
    setEditingId(p.id)
    setEditInput(String(p.inputPrice))
    setEditOutput(String(p.outputPrice))
  }

  const saveEdit = async (p: ModelPricing) => {
    const inputPrice = parseFloat(editInput) || 0
    const outputPrice = parseFloat(editOutput) || 0
    try {
      await api(`/api/settings/model-pricing/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ inputPrice, outputPrice }),
      })
      toast.success(`「${p.modelKey}」价格已更新`)
      setEditingId(null)
      load()
    } catch (e) {
      toast.error('更新失败', { description: (e as Error).message })
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <DollarSign className="h-3.5 w-3.5" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold">模型价格配置</CardTitle>
              <CardDescription className="text-xs">
                自定义模型价格（元 / 百万 tokens），用于 Token 成本核算；可从已配置服务商同步
              </CardDescription>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleInitialize}
              disabled={initializing}
              className="h-7 text-[11px]"
            >
              {initializing ? (
                <Loader2 className="h-3 w-3 mr-1 animate-spin" />
              ) : (
                <RotateCcw className="h-3 w-3 mr-1" />
              )}
              从服务商同步价格
            </Button>
            <Button
              size="sm"
              onClick={() => setDialogOpen(true)}
              className="h-7 text-[11px]"
            >
              <Plus className="h-3 w-3 mr-1" />
              添加自定义价格
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : pricings.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <DollarSign className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm">暂无自定义价格配置</p>
            <p className="text-xs mt-1">点击"从服务商同步价格"导入已配置服务商的价格，或手动添加</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[180px]">模型 Key</TableHead>
                <TableHead>显示名</TableHead>
                <TableHead className="text-right">输入价格</TableHead>
                <TableHead className="text-right">输出价格</TableHead>
                <TableHead className="text-right">货币</TableHead>
                <TableHead className="text-center">状态</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pricings.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono text-xs">{p.modelKey}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {p.displayName || '—'}
                  </TableCell>
                  {editingId === p.id ? (
                    <>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          step="0.001"
                          value={editInput}
                          onChange={(e) => setEditInput(e.target.value)}
                          className="h-7 w-24 text-xs text-right"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          step="0.001"
                          value={editOutput}
                          onChange={(e) => setEditOutput(e.target.value)}
                          className="h-7 w-24 text-xs text-right"
                        />
                      </TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell className="text-right tabular-nums text-xs">
                        {p.inputPrice}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs">
                        {p.outputPrice}
                      </TableCell>
                    </>
                  )}
                  <TableCell className="text-right text-xs text-muted-foreground">
                    {p.currency}
                  </TableCell>
                  <TableCell className="text-center">
                    <Switch
                      checked={p.enabled}
                      onCheckedChange={() => handleToggle(p)}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    {editingId === p.id ? (
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => saveEdit(p)}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Check className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                          className="h-7 px-2 text-[11px]"
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => startEdit(p)}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDelete(p)}
                          className="h-7 px-2 text-[11px] text-rose-500 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {/* 添加自定义价格对话框 */}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>添加自定义模型价格</DialogTitle>
              <DialogDescription className="text-xs">
                为模型配置自定义价格（元 / 百万 tokens）。modelKey 需与代码中使用的模型 ID 一致。
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs">模型 Key *</Label>
                <Input
                  value={formModelKey}
                  onChange={(e) => setFormModelKey(e.target.value)}
                  placeholder={`例如：custom:your-provider:gpt-4o 或 custom:xxx:model-id`}
                  className="font-mono text-xs h-8"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">显示名（可选）</Label>
                <Input
                  value={formDisplayName}
                  onChange={(e) => setFormDisplayName(e.target.value)}
                  placeholder="例如：GLM-4.6 长文本版"
                  className="text-xs h-8"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">输入价格（元/百万）</Label>
                  <Input
                    type="number"
                    step="0.001"
                    value={formInputPrice}
                    onChange={(e) => setFormInputPrice(e.target.value)}
                    placeholder="0"
                    className="text-xs h-8"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">输出价格（元/百万）</Label>
                  <Input
                    type="number"
                    step="0.001"
                    value={formOutputPrice}
                    onChange={(e) => setFormOutputPrice(e.target.value)}
                    placeholder="0"
                    className="text-xs h-8"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)} className="h-8 text-xs">
                取消
              </Button>
              <Button onClick={handleAdd} disabled={saving} className="h-8 text-xs">
                {saving && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
                保存
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}

// ============ 主组件 ============
const SETTINGS_TABS = [
  'system',
  'plugins',
  'platform',
  'circuit-breaker',
  'audit',
  'billing',
  'payment-setup',
] as const

type SettingsTab = (typeof SETTINGS_TABS)[number]

function isSettingsTab(value: string | null): value is SettingsTab {
  return value !== null && (SETTINGS_TABS as readonly string[]).includes(value)
}

function readInitialSettingsTab(): SettingsTab {
  if (typeof window === 'undefined') return 'system'
  try {
    const tab = new URLSearchParams(window.location.search).get('tab')
    return isSettingsTab(tab) ? tab : 'system'
  } catch {
    return 'system'
  }
}

export function SettingsView() {
  const { theme, setTheme } = useTheme()
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(readInitialSettingsTab)

  // 支持 /?view=settings&tab=audit 这类深链直达具体设置分区
  useEffect(() => {
    const syncTabFromLocation = () => {
      try {
        const tab = new URLSearchParams(window.location.search).get('tab')
        if (isSettingsTab(tab)) setSettingsTab(tab)
      } catch {
        // 忽略地址栏解析失败
      }
    }
    window.addEventListener('popstate', syncTabFromLocation)
    return () => window.removeEventListener('popstate', syncTabFromLocation)
  }, [])

  const handleSettingsTabChange = (next: string) => {
    if (!isSettingsTab(next)) return
    setSettingsTab(next)
    if (typeof window === 'undefined') return
    try {
      const url = new URL(window.location.href)
      if (next === 'system') url.searchParams.delete('tab')
      else url.searchParams.set('tab', next)
      window.history.replaceState(null, '', url.toString())
    } catch {
      // 地址栏不可写时仅切换本地状态
    }
  }

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  // 所有非敏感字段的当前值（key -> value），baseUrl 也存在这里
  const [values, setValues] = useState<Record<string, string>>({})
  // mount 时从服务器加载的快照（用于 dirty 检查 + 重置）
  const [snapshot, setSnapshot] = useState<{
    values: Record<string, string>
  }>({ values: {} })

  // 自定义服务商模型
  const [customProviderModels, setCustomProviderModels] = useState<Array<{ id: string; name: string; providerName: string }>>([])

  // 加载自定义服务商模型
  useEffect(() => {
    api<{ models: Array<{ id: string; name: string; providerName: string }> }>('/api/providers/custom/models')
      .then((d) => setCustomProviderModels(d.models || []))
      .catch(() => {})
  }, [])

  // ============ 加载配置 ============
  useEffect(() => {
    let cancelled = false
    api<SettingsResponse>('/api/settings')
      .then((s) => {
        if (cancelled) return
        const vals: Record<string, string> = {}
        for (const [k, v] of Object.entries(s.settings || {})) {
          if (!v.secret) vals[k] = v.value
        }
        setValues(vals)
        setSnapshot({ values: { ...vals } })
        setLoading(false)
      })
      .catch((e) => {
        if (cancelled) return
        toast.error('加载设置失败', { description: e.message })
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  // ============ 同步主题到 next-themes（仅初次加载完成后） ============
  useEffect(() => {
    if (!loading && values['general.theme']) {
      const t = values['general.theme'] as 'light' | 'dark' | 'system'
      // 仅在 next-themes 实际 theme 与配置不一致时同步一次
      if (theme !== t) {
        setTheme(t)
      }
    }
  }, [loading]) // 仅依赖 loading，避免 theme 变化时反复触发

  // ============ 工具函数 ============
  const setValue = (k: string, v: string) => {
    setValues((prev) => ({ ...prev, [k]: v }))
  }

  const getValue = (k: string, def = '') => values[k] ?? def
  const getBool = (k: string) => values[k] === 'true'
  const getNumber = (k: string, def = 0) => {
    const n = parseFloat(values[k] ?? '')
    return isNaN(n) ? def : n
  }

  // ============ 计算脏字段 ============
  const dirty = useMemo(() => {
    const changed: Record<string, string> = {}
    for (const k of Object.keys(values)) {
      if (values[k] !== snapshot.values[k]) {
        changed[k] = values[k]
      }
    }
    return changed
  }, [values, snapshot])

  const dirtyCount = Object.keys(dirty).length

  // ============ 保存 ============
  const handleSave = async () => {
    if (dirtyCount === 0) {
      toast.info('没有未保存的修改')
      return
    }
    setSaving(true)
    try {
      const res = await api<SettingsResponse>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: dirty }),
      })
      const newVals = { ...values }
      for (const [k, v] of Object.entries(res.settings || {})) {
        if (!v.secret) newVals[k] = v.value
      }
      setValues(newVals)
      setSnapshot({ values: { ...newVals } })
      toast.success('设置已保存', {
        description: `${dirtyCount} 项配置已更新`,
      })
    } catch (e) {
      toast.error('保存设置失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  // ============ 放弃修改 ============
  const handleDiscard = () => {
    setValues({ ...snapshot.values })
    toast.info('已放弃所有修改')
  }

  // ============ 加载中骨架 ============
  if (loading) {
    return <SettingsSkeleton />
  }

  // 解析当前值（带 fallback）
  const temperature = getNumber('agent.defaultTemperature', 0.7)
  const maxResults = getNumber('data.maxResults', 20)

  return (
    <div className="space-y-5 max-w-4xl pb-24">
      {/* 顶部标题 */}
      <div>
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
            <SettingsIcon className="h-4 w-4" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">平台设置</h2>
          <Badge variant="outline" className="font-mono text-[10px]">
            {PLATFORM_VERSION}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground mt-1 ml-10">
          配置平台行为、厂商 API Key、智能体默认参数与通知偏好
        </p>
      </div>

      {/* 子标签切换：系统设置 / 插件市场 / 平台配置 */}
      <Tabs value={settingsTab} onValueChange={handleSettingsTabChange}>
        <TabsList>
          <TabsTrigger value="system">系统设置</TabsTrigger>
          <TabsTrigger value="plugins">插件市场</TabsTrigger>
          <TabsTrigger value="platform">平台配置</TabsTrigger>
          <TabsTrigger value="circuit-breaker">工具熔断</TabsTrigger>
          <TabsTrigger value="audit">审计日志</TabsTrigger>
          <TabsTrigger value="billing">套餐账单</TabsTrigger>
          <TabsTrigger value="payment-setup">支付上线向导</TabsTrigger>
        </TabsList>

      <TabsContent value="system" className="space-y-5">
      {/* 1. 通用设置 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <SettingsIcon className="h-3.5 w-3.5" />
            </div>
            通用设置
          </CardTitle>
          <CardDescription className="text-xs">主题、语言与平台基本信息</CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border/60">
          <SettingRow
            title="主题模式"
            desc="切换浅色 / 深色 / 跟随系统"
            icon={theme === 'dark' ? Moon : Sun}
            iconClass="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
          >
            <div className="flex items-center gap-1 p-1 rounded-lg bg-muted/60">
              {(
                [
                  { v: 'light', icon: Sun, label: '浅色' },
                  { v: 'dark', icon: Moon, label: '深色' },
                  { v: 'system', icon: Monitor, label: '系统' },
                ] as const
              ).map(({ v, icon: Icon, label }) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    setTheme(v)
                    setValue('general.theme', v)
                  }}
                  className={cn(
                    'flex items-center gap-1 px-2.5 py-1 rounded-md text-xs transition-all',
                    theme === v
                      ? 'bg-background shadow-sm text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Icon className="h-3 w-3" /> {label}
                </button>
              ))}
            </div>
          </SettingRow>

          <SettingRow
            title="默认模型"
            desc="新智能体使用的默认大语言模型"
            icon={Cpu}
            iconClass="bg-violet-500/15 text-violet-600 dark:text-violet-400"
          >
            <Select
              value={getValue('general.defaultModel', '')}
              onValueChange={(v) => setValue('general.defaultModel', v)}
            >
              <SelectTrigger className="w-44 h-8 text-xs">
                <SelectValue placeholder="选择已配置的模型" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {customProviderModels.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    <span className="flex items-center gap-2">
                      <span className="font-medium">{m.name}</span>
                      <span className="text-[9px] text-muted-foreground">{m.providerName}</span>
                    </span>
                  </SelectItem>
                ))}
                {customProviderModels.length === 0 && (
                  <SelectItem value="_none" disabled>请先在下方配置自定义服务商</SelectItem>
                )}
              </SelectContent>
            </Select>
          </SettingRow>
        </CardContent>
      </Card>

      {/* 账号安全（密码 + OTP 二次验证）— 在通用设置之后、厂商配置之前 */}
      <AccountSecuritySection />

      {/* 自定义 OpenAI 兼容服务商 */}
      <CustomProvidersSection />

      {/* MoonBit 智能路由与负载均衡 */}
      <SmartModelRoutingSection />

      {/* 2.5.1 模型价格配置（DB 自定义价格，优先于内置） */}
      <ModelPricingSection />

      {/* 2.6 运行时管理（CLI 健康检查 + 测试调用） */}
      <RuntimesSection />

      {/* 2.7 Matrix 协议（联邦通信 + 房间管理 + Bot 注册） */}
      <MatrixSection />

      {/* 3. 智能体默认配置 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-teal-500/15 text-teal-600 dark:text-teal-400">
              <Bot className="h-3.5 w-3.5" />
            </div>
            智能体默认配置
          </CardTitle>
          <CardDescription className="text-xs">新建智能体时使用的默认参数</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs flex items-center gap-2">
                <Sparkles className="h-3 w-3 text-emerald-500" />
                默认温度（Temperature）
              </Label>
              <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                {temperature.toFixed(2)}
              </Badge>
            </div>
            <Slider
              value={[temperature]}
              onValueChange={(v) => setValue('agent.defaultTemperature', v[0].toFixed(2))}
              min={0}
              max={2}
              step={0.1}
              className="[&_[data-slot=slider-range]]:bg-gradient-to-r [&_[data-slot=slider-range]]:from-emerald-500 [&_[data-slot=slider-range]]:to-teal-600"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>精确 (0)</span>
              <span>平衡 (1)</span>
              <span>发散 (2)</span>
            </div>
          </div>

          <Separator />

          <div className="space-y-2">
            <Label htmlFor="prompt-tpl" className="text-xs flex items-center gap-2">
              <ScrollText className="h-3 w-3 text-emerald-500" />
              默认系统提示词模板
            </Label>
            <Textarea
              id="prompt-tpl"
              value={getValue('agent.defaultSystemPrompt', '')}
              onChange={(e) => setValue('agent.defaultSystemPrompt', e.target.value)}
              rows={4}
              className="resize-none text-sm"
              placeholder="为新智能体预设的系统提示词..."
            />
            <p className="text-[10px] text-muted-foreground">
              {getValue('agent.defaultSystemPrompt', '').length} 字
            </p>
          </div>

        </CardContent>
      </Card>

      {/* 4. 数据与检索：仅保留后端真正读取的「最大结果数」 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
              <Database className="h-3.5 w-3.5" />
            </div>
            数据与检索
          </CardTitle>
          <CardDescription className="text-xs">资讯与论文列表每次返回的条数上限</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs flex items-center gap-2">
                <Database className="h-3 w-3 text-cyan-500" />
                最大结果数
              </Label>
              <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                {maxResults}
              </Badge>
            </div>
            <Slider
              value={[maxResults]}
              onValueChange={(v) => setValue('data.maxResults', String(v[0]))}
              min={5}
              max={50}
              step={5}
              className="[&_[data-slot=slider-range]]:bg-gradient-to-r [&_[data-slot=slider-range]]:from-cyan-500 [&_[data-slot=slider-range]]:to-teal-500"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>5</span>
              <span>每次检索返回的最大条数</span>
              <span>50</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 5. 通知 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Bell className="h-3.5 w-3.5" />
            </div>
            通知偏好
          </CardTitle>
          <CardDescription className="text-xs">配置平台事件提醒方式</CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border/60">
          <SettingRow
            title="任务完成通知"
            desc="任务执行完成时弹出提醒"
            icon={Bell}
            iconClass="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
          >
            <Switch
              checked={getBool('notify.taskDone')}
              onCheckedChange={(c) => setValue('notify.taskDone', c ? 'true' : 'false')}
            />
          </SettingRow>
          <SettingRow
            title="错误告警"
            desc="智能体执行失败或系统异常时告警"
            icon={Bell}
            iconClass="bg-rose-500/15 text-rose-600 dark:text-rose-400"
          >
            <Switch
              checked={getBool('notify.error')}
              onCheckedChange={(c) => setValue('notify.error', c ? 'true' : 'false')}
            />
          </SettingRow>
        </CardContent>
      </Card>

      {/* 6. 关于 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-violet-500/15 text-violet-600 dark:text-violet-400">
              <Info className="h-3.5 w-3.5" />
            </div>
            关于 T-agent
          </CardTitle>
          <CardDescription className="text-xs">平台版本与构建信息</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { label: '平台版本', value: PLATFORM_VERSION, icon: SettingsIcon },
              { label: '自定义模型', value: `${customProviderModels.length} 款`, icon: Cpu },
              { label: '自定义服务商', value: '自定义管理', icon: Plug },
              { label: '运行环境', value: 'Next.js 16 · TS 5', icon: Bot },
            ].map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.label}
                  className="flex items-center gap-3 rounded-lg border border-border/60 bg-muted/30 p-3"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] text-muted-foreground">{item.label}</div>
                    <div className="text-sm font-mono font-medium truncate">{item.value}</div>
                  </div>
                </div>
              )
            })}
          </div>

          <Separator className="my-4" />

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="text-xs text-muted-foreground">
              T-agent 是一个开源的 AI 智能体管理平台，欢迎参与贡献。
            </div>
            <Button variant="outline" size="sm" asChild>
              <a href="https://github.com" target="_blank" rel="noreferrer">
                <Github className="h-3.5 w-3.5 mr-1.5" />
                查看源码
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 在线更新卡片 */}
      <SystemUpdateSection />

      {/* 数据备份与恢复（管理员） */}
      <BackupSection />
      </TabsContent>

      {/* 插件市场标签：官方技能 / MCP / 模板 / 工作流一键安装 */}
      <TabsContent value="plugins" className="space-y-5">
        <PluginMarketSection />
      </TabsContent>

      {/* 平台配置标签：Agent 平台（ReAct/Skills/MCP/ToolGuard/子智能体） */}
      <TabsContent value="platform">
        <AgentPlatformView />
      </TabsContent>

      {/* 运维监控标签：内置工具熔断器状态 */}
      <TabsContent value="circuit-breaker" className="space-y-5">
        <CircuitBreakerSection />
      </TabsContent>

      {/* 审计日志标签：安全事件留痕（管理员） */}
      <TabsContent value="audit" className="space-y-5">
        <AuditLogSection />
      </TabsContent>

      <TabsContent value="billing" className="space-y-5">
        <BillingSection />
      </TabsContent>
      <TabsContent value="payment-setup" className="space-y-5">
        <PaymentSetupSection />
      </TabsContent>
      </Tabs>

      {/* 底部固定操作栏（sticky） — 仅系统设置标签显示 */}
      {settingsTab === 'system' && (
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <div
              className={cn(
                'flex h-2 w-2 rounded-full',
                dirtyCount > 0 ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
              )}
            />
            {dirtyCount > 0 ? (
              <span className="text-amber-600 dark:text-amber-400 font-medium">
                有 <span className="font-mono">{dirtyCount}</span> 项未保存修改
              </span>
            ) : (
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                所有配置已保存
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={handleDiscard}
              disabled={dirtyCount === 0 || saving}
            >
              <RotateCcw className="h-4 w-4 mr-1.5" />
              放弃修改
            </Button>
            <Button
              onClick={handleSave}
              disabled={dirtyCount === 0 || saving}
              className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : (
                <Save className="h-4 w-4 mr-1.5" />
              )}
              {saving ? '保存中…' : '保存设置'}
            </Button>
          </div>
        </div>
      </div>
      )}
    </div>
  )
}
