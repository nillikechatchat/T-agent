'use client'

// 设置视图：通用配置、厂商 API 配置、智能体默认配置、数据与检索、通知、关于
// 所有配置通过 /api/settings 加载/保存，敏感字段（API Key）脱敏处理

import { useState, useEffect, useMemo, useCallback } from 'react'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from 'sonner'
import { PLATFORM_VERSION, PLATFORM_INFO } from '@/lib/version'
import { RuntimesSection } from '@/components/views/runtimes-section'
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
import {
  AVAILABLE_MODELS,
  BADGE_STYLES,
} from '@/lib/models'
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
} from 'lucide-react'

// ============ 类型 ============
type SettingEntry = {
  value: string
  configured?: boolean
  secret: boolean
  category: string
}
type SettingsResponse = { settings: Record<string, SettingEntry> }
type ProvidersResponse = { providers: Record<string, boolean> }

// ============ 厂商元数据 ============
const PROVIDER_META: Array<{
  key: string
  label: string
  desc: string
  docsUrl: string
  docsLabel: string
  keyPlaceholder: string
  defaultBaseUrl: string
  required: boolean // 是否必填 Key 才能用
  isDefault?: boolean // 是否默认可用（ZAI）
}> = [
  // ===== 国产厂商 =====
  {
    key: 'zai',
    label: '智谱 Z.AI',
    desc: 'GLM 系列，需配置 API Key 后生效',
    docsUrl: 'https://open.bigmodel.cn/userapi',
    docsLabel: 'open.bigmodel.cn',
    keyPlaceholder: '可选填，留空使用平台内置',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    required: false,
    isDefault: true,
  },
  {
    key: 'qwen',
    label: '阿里通义千问',
    desc: 'Qwen Max/Plus/Turbo/Long，DashScope 平台',
    docsUrl: 'https://dashscope.console.aliyun.com/apiKey',
    docsLabel: 'dashscope.console.aliyun.com',
    keyPlaceholder: 'sk-...',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    required: true,
  },
  {
    key: 'moonshot',
    label: '月之暗面 Kimi',
    desc: 'Kimi / Moonshot v1，长文本能力强',
    docsUrl: 'https://platform.moonshot.cn/console/api-keys',
    docsLabel: 'platform.moonshot.cn',
    keyPlaceholder: 'sk-...',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    required: true,
  },
  {
    key: 'ernie',
    label: '百度文心',
    desc: 'ERNIE 4.0 / 3.5 / Speed / Lite，千帆平台',
    docsUrl: 'https://console.bce.baidu.com/qianfan/ais/console/applicationConsole/application',
    docsLabel: 'console.bce.baidu.com',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://qianfan.baidubce.com/v2',
    required: true,
  },
  {
    key: 'spark',
    label: '科大讯飞星火',
    desc: '星火 4.0 Ultra / 3.5 / 3.0 / Lite',
    docsUrl: 'https://console.xfyun.cn/services/bm4',
    docsLabel: 'console.xfyun.cn',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://spark-api-open.xf-yun.com/v1',
    required: true,
  },
  {
    key: 'minimax',
    label: 'MiniMax',
    desc: 'MiniMax-Text-01 / ABAB 6.5 系列',
    docsUrl: 'https://platform.minimaxi.com/user-center/basic-information/interface-key',
    docsLabel: 'platform.minimaxi.com',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://api.minimax.io/v1',
    required: true,
  },
  {
    key: 'baichuan',
    label: '百川智能',
    desc: 'Baichuan4 Turbo / Air，Baichuan3 系列',
    docsUrl: 'https://platform.baichuan-ai.com/console/apikey',
    docsLabel: 'platform.baichuan-ai.com',
    keyPlaceholder: 'sk-...',
    defaultBaseUrl: 'https://api.baichuan-ai.com/v1',
    required: true,
  },
  {
    key: 'yi',
    label: '零一万物',
    desc: 'Yi Large / Medium / Spark 系列',
    docsUrl: 'https://platform.lingyiwanwu.com/apikeys',
    docsLabel: 'platform.lingyiwanwu.com',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://api.lingyiwanwu.com/v1',
    required: true,
  },
  {
    key: 'hunyuan',
    label: '腾讯混元',
    desc: '混元 Pro / Standard / Lite，腾讯云',
    docsUrl: 'https://console.cloud.tencent.com/hunyuan/api-key',
    docsLabel: 'console.cloud.tencent.com',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    required: true,
  },
  {
    key: 'doubao',
    label: '字节豆包',
    desc: 'Doubao 1.5 Pro / Pro / Lite，火山引擎',
    docsUrl: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',
    docsLabel: 'console.volcengine.com',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    required: true,
  },
  {
    key: 'deepseek',
    label: 'DeepSeek',
    desc: 'DeepSeek V3 / R1 推理模型',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    docsLabel: 'platform.deepseek.com',
    keyPlaceholder: 'sk-...',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    required: true,
  },
  // ===== 海外厂商 =====
  {
    key: 'openai',
    label: 'OpenAI',
    desc: 'GPT-4o / o1 推理模型',
    docsUrl: 'https://platform.openai.com/api-keys',
    docsLabel: 'platform.openai.com',
    keyPlaceholder: 'sk-...',
    defaultBaseUrl: 'https://api.openai.com/v1',
    required: true,
  },
  {
    key: 'anthropic',
    label: 'Anthropic',
    desc: 'Claude 3.5 Sonnet / Haiku',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    docsLabel: 'console.anthropic.com',
    keyPlaceholder: 'sk-ant-...',
    defaultBaseUrl: 'https://api.anthropic.com',
    required: true,
  },
  {
    key: 'google',
    label: 'Google',
    desc: 'Gemini 2.0 Flash / 1.5 Pro',
    docsUrl: 'https://aistudio.google.com/apikey',
    docsLabel: 'aistudio.google.com',
    keyPlaceholder: 'AIza...',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    required: true,
  },
  {
    key: 'mistral',
    label: 'Mistral AI',
    desc: 'Mistral Large 多语言',
    docsUrl: 'https://console.mistral.ai/api-keys',
    docsLabel: 'console.mistral.ai',
    keyPlaceholder: '...',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    required: true,
  },
]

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

// ============ 单个厂商配置子组件 ============
function ProviderCard({
  meta,
  apiKeyState,
  baseUrlValue,
  apiKeyInput,
  isCleared,
  showKey,
  onApiKeyChange,
  onClearApiKey,
  onCancelClear,
  onToggleShowKey,
  onBaseUrlChange,
  onTest,
}: {
  meta: (typeof PROVIDER_META)[number]
  apiKeyState: { configured: boolean; masked: string }
  baseUrlValue: string
  apiKeyInput: string
  isCleared: boolean
  showKey: boolean
  onApiKeyChange: (v: string) => void
  onClearApiKey: () => void
  onCancelClear: () => void
  onToggleShowKey: () => void
  onBaseUrlChange: (v: string) => void
  onTest: () => void
}) {
  const configured = apiKeyState.configured

  const placeholder = isCleared
    ? '已清除（保存后生效）'
    : configured
      ? `已配置 ${apiKeyState.masked}，留空不修改`
      : meta.keyPlaceholder

  return (
    <div
      className={cn(
        'rounded-xl border p-4 space-y-3 transition-colors',
        configured
          ? 'border-emerald-500/30 bg-emerald-500/[0.03]'
          : 'border-border bg-card/40'
      )}
    >
      {/* 厂商标题 */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
              configured
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-muted text-muted-foreground'
            )}
          >
            <Key className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-sm font-semibold">{meta.label}</span>
              {meta.isDefault && (
                <Badge className="h-5 text-[9px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                  默认可用
                </Badge>
              )}
              {configured ? (
                <Badge className="h-5 text-[9px] px-1.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-0">
                  <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                  已配置
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="h-5 text-[9px] px-1.5 font-normal text-amber-600 dark:text-amber-400 border-amber-500/30"
                >
                  <AlertCircle className="h-2.5 w-2.5 mr-0.5" />
                  未配置
                </Badge>
              )}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">{meta.desc}</div>
          </div>
        </div>
        {configured && (
          <Button
            size="sm"
            variant="outline"
            onClick={onTest}
            className="h-7 text-[11px] shrink-0"
          >
            <Zap className="h-3 w-3 mr-1" />
            测试
          </Button>
        )}
      </div>

      {/* API Key */}
      <div className="space-y-1.5">
        <Label className="text-xs flex items-center gap-1.5">
          <Key className="h-3 w-3 text-emerald-500" />
          API Key
          {meta.required && <span className="text-rose-500">*</span>}
          {!meta.required && (
            <span className="text-[10px] text-muted-foreground">（可选）</span>
          )}
        </Label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Input
              type={showKey ? 'text' : 'password'}
              value={isCleared ? '' : apiKeyInput}
              placeholder={placeholder}
              onChange={(e) => onApiKeyChange(e.target.value)}
              disabled={isCleared}
              className="pr-9 font-mono text-xs h-8"
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={onToggleShowKey}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label={showKey ? '隐藏' : '显示'}
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          {configured && !isCleared && apiKeyInput === '' && (
            <Button
              size="sm"
              variant="outline"
              onClick={onClearApiKey}
              className="h-8 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border-rose-500/30"
            >
              <Trash2 className="h-3 w-3 mr-1" />
              清除
            </Button>
          )}
          {isCleared && (
            <Button
              size="sm"
              variant="outline"
              onClick={onCancelClear}
              className="h-8 text-xs"
            >
              <RotateCcw className="h-3 w-3 mr-1" />
              取消
            </Button>
          )}
        </div>
      </div>

      {/* Base URL */}
      <div className="space-y-1.5">
        <Label className="text-xs flex items-center gap-1.5">
          <Server className="h-3 w-3 text-cyan-500" />
          Base URL
        </Label>
        <Input
          type="text"
          value={baseUrlValue}
          onChange={(e) => onBaseUrlChange(e.target.value)}
          className="font-mono text-xs h-8"
          spellCheck={false}
        />
      </div>

      {/* 申请链接 */}
      <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <span>申请 Key：</span>
        <a
          href={meta.docsUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 hover:underline"
        >
          {meta.docsLabel}
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  )
}

// ============ 自定义 OpenAI 兼容服务商管理 ============
interface CustomProvider {
  id: string
  name: string
  baseUrl: string
  apiKeyMasked: string
  apiKeyConfigured: boolean
  models: Array<{ id: string; name: string }>
  enabled: boolean
  createdAt: string
}

function CustomProvidersSection() {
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

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api<{ providers: CustomProvider[] }>('/api/providers/custom')
      setProviders(data.providers)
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
    setDialogOpen(true)
  }

  const openEdit = (p: CustomProvider) => {
    setEditing(p)
    setFormName(p.name)
    setFormBaseUrl(p.baseUrl)
    setFormApiKey('') // 留空=不修改
    setFormModels(p.models.map((m) => `${m.id}=${m.name}`).join('\n'))
    setDialogOpen(true)
  }

  const parseModels = (text: string): Array<{ id: string; name: string }> => {
    return text
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((line) => {
        // 支持 "model-id=展示名" 或 "model-id" 两种格式
        const [id, name] = line.split('=').map((s) => s.trim())
        return { id, name: name || id }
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
          <Button size="sm" onClick={openCreate} className="h-8 gap-1.5 bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white">
            <Plus className="h-3.5 w-3.5" />
            添加服务商
          </Button>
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
            <Button size="sm" variant="outline" onClick={openCreate} className="mt-3 h-8 gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              添加第一个服务商
            </Button>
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
                  <div className="flex items-center gap-1 shrink-0">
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
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑自定义服务商' : '添加自定义服务商'}</DialogTitle>
            <DialogDescription className="text-xs">
              接入任意 OpenAI 兼容 API 端点
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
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
              <Label className="text-xs">模型列表</Label>
              <Textarea
                value={formModels}
                onChange={(e) => setFormModels(e.target.value)}
                placeholder={'gpt-4o=GPT-4o\ngpt-4o-mini=GPT-4o Mini\nclaude-3-5-sonnet=Claude 3.5 Sonnet'}
                className="min-h-[100px] font-mono text-xs"
              />
              <p className="text-[10px] text-muted-foreground">每行一个，格式 <span className="font-mono">model-id=展示名</span> 或直接填 <span className="font-mono">model-id</span></p>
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

// ============ 主组件 ============
export function SettingsView() {
  const { theme, setTheme } = useTheme()

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  // 所有非敏感字段的当前值（key -> value），baseUrl 也存在这里
  const [values, setValues] = useState<Record<string, string>>({})
  // mount 时从服务器加载的快照（用于 dirty 检查 + 重置）
  const [snapshot, setSnapshot] = useState<{
    values: Record<string, string>
    apiKeys: Record<string, { configured: boolean; masked: string }>
    baseUrls: Record<string, string>
  }>({ values: {}, apiKeys: {}, baseUrls: {} })

  // API Key 输入：用户输入的新值（未保存）
  const [apiKeyInputs, setApiKeyInputs] = useState<Record<string, string>>({})
  // 用户点击"清除"的厂商
  const [apiKeyCleared, setApiKeyCleared] = useState<Set<string>>(new Set())
  // 显示/隐藏 API Key
  const [showApiKey, setShowApiKey] = useState<Record<string, boolean>>({})

  // 厂商配置状态（来自 /api/settings/providers）
  const [providerStatus, setProviderStatus] = useState<Record<string, boolean>>({})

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
    Promise.all([
      api<SettingsResponse>('/api/settings'),
      // providers 接口失败时不阻断主流程，降级为从 settings 中推导
      api<ProvidersResponse>('/api/settings/providers').catch(() => null),
    ])
      .then(([s, p]) => {
        if (cancelled) return
        const vals: Record<string, string> = {}
        const apiKeys: Record<string, { configured: boolean; masked: string }> = {}
        const baseUrls: Record<string, string> = {}
        // 降级状态：从 settings 的 configured 字段推导
        const fallbackStatus: Record<string, boolean> = {}
        for (const [k, v] of Object.entries(s.settings || {})) {
          if (v.secret && k.endsWith('.apiKey')) {
            const providerKey = k.replace('provider.', '').replace('.apiKey', '')
            apiKeys[providerKey] = { configured: !!v.configured, masked: v.value || '' }
            fallbackStatus[providerKey] = !!v.configured
          } else if (k.startsWith('provider.') && k.endsWith('.baseUrl')) {
            const providerKey = k.replace('provider.', '').replace('.baseUrl', '')
            baseUrls[providerKey] = v.value
            vals[k] = v.value
          } else {
            vals[k] = v.value
          }
        }
        // ZAI 在当前环境始终可用
        fallbackStatus.zai = true
        setValues(vals)
        setSnapshot({
          values: { ...vals },
          apiKeys,
          baseUrls: { ...baseUrls },
        })
        setProviderStatus(p?.providers || fallbackStatus)
        setLoading(false)
      })
      .catch((e) => {
        if (cancelled) return
        toast.error('加载设置失败', { description: e.message })
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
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

  // paperSources 字符串 -> 数组
  const sources = useMemo(
    () => (getValue('data.paperSources') || '').split(',').filter(Boolean),
    [values]
  )

  const toggleSource = (s: string) => {
    const cur = new Set(sources)
    if (cur.has(s)) cur.delete(s)
    else cur.add(s)
    setValue('data.paperSources', Array.from(cur).join(','))
  }

  // ============ 计算脏字段 ============
  const dirty = useMemo(() => {
    const changed: Record<string, string> = {}
    // 非敏感字段（含 baseUrl）
    for (const k of Object.keys(values)) {
      if (values[k] !== snapshot.values[k]) {
        changed[k] = values[k]
      }
    }
    // API Key 字段（不在 values 中，单独处理）
    for (const p of PROVIDER_META) {
      const apiKeyKey = `provider.${p.key}.apiKey`
      const input = apiKeyInputs[p.key] ?? ''
      if (apiKeyCleared.has(p.key)) {
        changed[apiKeyKey] = '__CLEAR__'
      } else if (input.trim() !== '') {
        changed[apiKeyKey] = input.trim()
      }
    }
    return changed
  }, [values, snapshot, apiKeyInputs, apiKeyCleared])

  const dirtyCount = Object.keys(dirty).length

  // ============ 厂商 API Key 状态变更 ============
  const onApiKeyChange = (providerKey: string, v: string) => {
    setApiKeyInputs((prev) => ({ ...prev, [providerKey]: v }))
    // 用户重新输入则取消"清除"标记
    if (apiKeyCleared.has(providerKey)) {
      setApiKeyCleared((prev) => {
        const n = new Set(prev)
        n.delete(providerKey)
        return n
      })
    }
  }

  const onClearApiKey = (providerKey: string) => {
    setApiKeyCleared((prev) => new Set(prev).add(providerKey))
    setApiKeyInputs((prev) => {
      const n = { ...prev }
      delete n[providerKey]
      return n
    })
  }

  const onCancelClear = (providerKey: string) => {
    setApiKeyCleared((prev) => {
      const n = new Set(prev)
      n.delete(providerKey)
      return n
    })
  }

  const onToggleShowKey = (providerKey: string) => {
    setShowApiKey((prev) => ({ ...prev, [providerKey]: !prev[providerKey] }))
  }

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
      // 用返回的脱敏结果更新快照
      const newVals = { ...values }
      const newApiKeys = { ...snapshot.apiKeys }
      const newBaseUrls = { ...snapshot.baseUrls }
      for (const [k, v] of Object.entries(res.settings || {})) {
        if (v.secret && k.endsWith('.apiKey')) {
          const providerKey = k.replace('provider.', '').replace('.apiKey', '')
          newApiKeys[providerKey] = { configured: !!v.configured, masked: v.value || '' }
        } else if (k.startsWith('provider.') && k.endsWith('.baseUrl')) {
          const providerKey = k.replace('provider.', '').replace('.baseUrl', '')
          newBaseUrls[providerKey] = v.value
          newVals[k] = v.value
        } else {
          newVals[k] = v.value
        }
      }
      setValues(newVals)
      setSnapshot({
        values: { ...newVals },
        apiKeys: newApiKeys,
        baseUrls: newBaseUrls,
      })
      setApiKeyInputs({})
      setApiKeyCleared(new Set())
      // 刷新厂商配置状态（失败时降级为从 settings 推导，已在 load 时实现）
      try {
        const p = await api<ProvidersResponse>('/api/settings/providers')
        setProviderStatus(p.providers || {})
      } catch {
        // 忽略状态刷新失败，下次 mount 时会重新拉取
      }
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
    setApiKeyInputs({})
    setApiKeyCleared(new Set())
    toast.info('已放弃所有修改')
  }

  // ============ 测试连接 ============
  const handleTestConnection = (providerKey: string, label: string) => {
    toast.info('请到对话中测试', {
      description: `${label} 已配置，可在对话视图选择对应模型测试`,
    })
  }

  // ============ 加载中骨架 ============
  if (loading) {
    return <SettingsSkeleton />
  }

  // 已配置的厂商数量（来自 /api/settings/providers）
  const configuredProviderCount = Object.values(providerStatus).filter(Boolean).length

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
          <h2 className="text-xl font-bold tracking-tight">平台设置</h2>
          <Badge variant="outline" className="font-mono text-[10px]">
            {PLATFORM_VERSION}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground mt-1 ml-10">
          配置平台行为、厂商 API Key、智能体默认参数与通知偏好
        </p>
      </div>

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
            title="默认语言"
            desc="平台界面与智能体回复的默认语言"
            icon={Languages}
            iconClass="bg-cyan-500/15 text-cyan-600 dark:text-cyan-400"
          >
            <Select
              value={getValue('general.language', 'zh-CN')}
              onValueChange={(v) => setValue('general.language', v)}
            >
              <SelectTrigger size="sm" className="w-[140px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="zh-CN">简体中文</SelectItem>
                <SelectItem value="en-US">English</SelectItem>
              </SelectContent>
            </Select>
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
                {/* 已配置 API Key 的内置服务商模型 */}
                {AVAILABLE_MODELS.filter(m => {
                  const providerKey = `provider.${m.provider}.apiKey`
                  return snapshot.apiKeys?.[providerKey]?.configured
                }).map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    <span className="flex items-center gap-2">
                      <span className="font-medium">{m.name}</span>
                      {m.badge && (
                        <span className={cn('text-[9px] px-1 rounded', BADGE_STYLES[m.badge].className)}>
                          {BADGE_STYLES[m.badge].label}
                        </span>
                      )}
                    </span>
                  </SelectItem>
                ))}
                {/* 自定义服务商模型 */}
                {customProviderModels.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    <span className="flex items-center gap-2">
                      <span className="font-medium">{m.name}</span>
                      <span className="text-[9px] px-1 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400">自定义</span>
                    </span>
                  </SelectItem>
                ))}
                {/* 空状态 */}
                {AVAILABLE_MODELS.filter(m => {
                  const providerKey = `provider.${m.provider}.apiKey`
                  return snapshot.apiKeys?.[providerKey]?.configured
                }).length === 0 && customProviderModels.length === 0 && (
                  <SelectItem value="_none" disabled>请先配置服务商 API Key</SelectItem>
                )}
              </SelectContent>
            </Select>
          </SettingRow>
        </CardContent>
      </Card>

      {/* 2. 厂商 API 配置 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Plug className="h-3.5 w-3.5" />
            </div>
            厂商 API 配置
          </CardTitle>
          <CardDescription className="text-xs">
            配置各厂商 API Key 以启用对应模型，所有 Key 加密存储不会明文返回
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {PROVIDER_META.map((meta) => {
              const apiKeyState = snapshot.apiKeys[meta.key] || {
                configured: false,
                masked: '',
              }
              const baseUrlKey = `provider.${meta.key}.baseUrl`
              const baseUrlValue =
                values[baseUrlKey] ?? snapshot.baseUrls[meta.key] ?? meta.defaultBaseUrl

              return (
                <ProviderCard
                  key={meta.key}
                  meta={meta}
                  apiKeyState={apiKeyState}
                  baseUrlValue={baseUrlValue}
                  apiKeyInput={apiKeyInputs[meta.key] ?? ''}
                  isCleared={apiKeyCleared.has(meta.key)}
                  showKey={!!showApiKey[meta.key]}
                  onApiKeyChange={(v) => onApiKeyChange(meta.key, v)}
                  onClearApiKey={() => onClearApiKey(meta.key)}
                  onCancelClear={() => onCancelClear(meta.key)}
                  onToggleShowKey={() => onToggleShowKey(meta.key)}
                  onBaseUrlChange={(v) => setValue(baseUrlKey, v)}
                  onTest={() => handleTestConnection(meta.key, meta.label)}
                />
              )
            })}
          </div>

          <Separator className="my-4" />

          <div className="flex items-start gap-2 text-[11px] text-muted-foreground">
            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-cyan-500" />
            <div className="space-y-1">
              <div>
                敏感字段（API Key）保存策略：留空 = 不修改；输入新值 = 更新；点击"清除" = 删除。
              </div>
              <div>
                已配置 <span className="font-mono text-emerald-600 dark:text-emerald-400">{configuredProviderCount}</span> / {PROVIDER_META.length} 个厂商。
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2.5 自定义 OpenAI 兼容服务商 */}
      <CustomProvidersSection />

      {/* 2.6 运行时管理（CLI 健康检查 + 测试调用） */}
      <RuntimesSection />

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

          <Separator />

          <SettingRow
            title="自动保存对话"
            desc="智能体回复后自动持久化到数据库"
            icon={Save}
            iconClass="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
          >
            <Switch
              checked={getBool('agent.autoSaveConversation')}
              onCheckedChange={(c) => setValue('agent.autoSaveConversation', c ? 'true' : 'false')}
            />
          </SettingRow>
        </CardContent>
      </Card>

      {/* 4. 数据与检索 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
              <Database className="h-3.5 w-3.5" />
            </div>
            数据与检索
          </CardTitle>
          <CardDescription className="text-xs">AI 资讯抓取与论文检索源配置</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <SettingRow
            title="资讯抓取频率"
            desc="自动抓取 AI 前沿资讯的间隔"
            icon={Clock}
            iconClass="bg-cyan-500/15 text-cyan-600 dark:text-cyan-400"
          >
            <Select
              value={getValue('data.crawlFrequency', '6h')}
              onValueChange={(v) => setValue('data.crawlFrequency', v)}
            >
              <SelectTrigger size="sm" className="w-[130px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1h">每小时</SelectItem>
                <SelectItem value="6h">每 6 小时</SelectItem>
                <SelectItem value="12h">每 12 小时</SelectItem>
                <SelectItem value="24h">每天</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>

          <Separator />

          <div className="space-y-2 py-1">
            <Label className="text-xs flex items-center gap-2">
              <Database className="h-3 w-3 text-cyan-500" />
              论文检索源
            </Label>
            <p className="text-[11px] text-muted-foreground">选择启用的学术资源平台</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              {[
                { key: 'arxiv', label: 'arXiv', desc: '预印本论文库' },
                { key: 'github', label: 'GitHub', desc: '开源项目' },
                { key: 'blogs', label: 'Research Blogs', desc: '研究博客' },
              ].map((s) => {
                const checked = sources.includes(s.key)
                return (
                  <div
                    key={s.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleSource(s.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        toggleSource(s.key)
                      }
                    }}
                    className={cn(
                      'flex items-start gap-2 rounded-lg border p-2.5 text-left transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                      checked
                        ? 'border-emerald-500/50 bg-emerald-500/5 shadow-sm'
                        : 'border-border hover:border-emerald-500/30 hover:bg-accent/40'
                    )}
                  >
                    <Checkbox checked={checked} className="mt-0.5 pointer-events-none" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium">{s.label}</div>
                      <div className="text-[10px] text-muted-foreground">{s.desc}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <Separator />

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
          <SettingRow
            title="资讯摘要"
            desc="每日推送 AI 前沿资讯摘要"
            icon={Bell}
            iconClass="bg-amber-500/15 text-amber-600 dark:text-amber-400"
          >
            <Switch
              checked={getBool('notify.digest')}
              onCheckedChange={(c) => setValue('notify.digest', c ? 'true' : 'false')}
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
              { label: '可用模型', value: `${AVAILABLE_MODELS.length} 款`, icon: Cpu },
              { label: '已配置厂商', value: `${configuredProviderCount} / ${PROVIDER_META.length}`, icon: Plug },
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

      {/* 底部固定操作栏（sticky） */}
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
    </div>
  )
}
