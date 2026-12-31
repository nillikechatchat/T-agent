'use client'

import { useState, useEffect, useCallback } from 'react'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from 'sonner'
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
import { RuntimesSection } from '@/components/views/runtimes-section'
import { MatrixSection } from '@/components/views/matrix-section'
import { SystemUpdateSection } from '@/components/settings/system-update-section'
import { BackupSection } from '@/components/settings/backup-section'
import { PLATFORM_VERSION, PLATFORM_INFO } from '@/lib/version'
import {
  Settings as SettingsIcon,
  Sun,
  Moon,
  Monitor,
  Bot,
  Info,
  Save,
  Github,
  Sparkles,
  Languages,
  Cpu,
  Clock,
  ScrollText,
  RotateCcw,
  Loader2,
} from 'lucide-react'

type SettingEntry = {
  value: string
  configured?: boolean
  secret: boolean
  category: string
}
type SettingsResponse = { settings: Record<string, SettingEntry> }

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
    <div className="flex items-start justify-between gap-4 py-3 min-h-[40px]">
      <div className="flex items-center gap-2 min-w-0 flex-shrink">
        {Icon && (
          <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted/60', iconClass)}>
            <Icon className="h-4 w-4" />
          </div>
        )}
        <div className="min-w-0">
          <div className="text-sm font-medium">{title}</div>
          {desc && <div className="text-xs text-muted-foreground">{desc}</div>}
        </div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function SettingsSkeleton() {
  return (
    <div className="space-y-4 p-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton className="h-8 w-8 rounded-md" />
          <div className="space-y-1.5 flex-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
          <Skeleton className="h-8 w-20" />
        </div>
      ))}
    </div>
  )
}

export default function GeneralSettingsPage() {
  const { theme, setTheme } = useTheme()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [snapshot, setSnapshot] = useState<{ values: Record<string, string> }>({ values: {} })
  const [customProviderModels, setCustomProviderModels] = useState<Array<{ id: string; name: string; providerName: string }>>([])

  useEffect(() => {
    api<{ models: Array<{ id: string; name: string; providerName: string }> }>('/api/providers/custom/models')
      .then((d) => setCustomProviderModels(d.models || []))
      .catch(() => {})
  }, [])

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

  useEffect(() => {
    if (!loading && values['general.theme']) {
      const t = values['general.theme'] as 'light' | 'dark' | 'system'
      if (theme !== t) setTheme(t)
    }
  }, [loading])

  const setValue = useCallback((k: string, v: string) => {
    setValues((prev) => ({ ...prev, [k]: v }))
  }, [])

  const getValue = useCallback((k: string, def = '') => values[k] ?? def, [values])
  const getBool = useCallback((k: string) => values[k] === 'true', [values])
  const getNumber = useCallback((k: string, def = 0) => {
    const n = parseFloat(values[k] ?? '')
    return isNaN(n) ? def : n
  }, [values])

  const dirty = Object.keys(values).filter((k) => values[k] !== snapshot.values[k])

  const handleSave = async () => {
    setSaving(true)
    try {
      const body: Record<string, string> = {}
      for (const k of dirty) body[k] = values[k]
      await api('/api/settings', { method: 'PUT', body: JSON.stringify(body) })
      setSnapshot({ values: { ...values } })
      toast.success('设置已保存')
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <SettingsSkeleton />

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><SettingsIcon className="h-5 w-5" /> 通用设置</CardTitle>
          <CardDescription>配置平台基础参数、默认智能体行为和外观偏好</CardDescription>
        </CardHeader>
        <CardContent className="space-y-1">
          <SettingRow title="AI 模型" desc="用于智能体默认推理的 LLM" icon={Bot}>
            <Select value={getValue('general.llmModel')} onValueChange={(v) => setValue('general.llmModel', v)}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="选择模型" />
              </SelectTrigger>
              <SelectContent>
                {customProviderModels.length > 0 ? (
                  customProviderModels.map((m) => (
                    <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                  ))
                ) : (
                  <SelectItem value="glm-4.6">glm-4.6</SelectItem>
                )}
              </SelectContent>
            </Select>
          </SettingRow>
          <Separator />
          <SettingRow title="默认温度" desc="0=严谨, 1=发散" icon={Cpu}>
            <div className="flex items-center gap-2 w-48">
              <Slider
                value={[getNumber('general.temperature', 0.7)]}
                onValueChange={([v]) => setValue('general.temperature', String(v))}
                min={0} max={1} step={0.1}
              />
              <span className="text-xs tabular-nums w-8">{getValue('general.temperature', '0.7')}</span>
            </div>
          </SettingRow>
          <Separator />
          <SettingRow title="最大 Token 数" desc="单次对话上限" icon={ScrollText}>
            <Input
              type="number"
              value={getValue('general.maxTokens', '4096')}
              onChange={(e) => setValue('general.maxTokens', e.target.value)}
              className="w-24"
            />
          </SettingRow>
          <Separator />
          <SettingRow title="上下文窗口" desc="多轮对话历史消息条数" icon={Clock}>
            <Input
              type="number"
              value={getValue('general.contextWindow', '40')}
              onChange={(e) => setValue('general.contextWindow', e.target.value)}
              className="w-24"
            />
          </SettingRow>
          <Separator />
          <SettingRow title="默认语言" desc="智能体默认回复语言" icon={Languages}>
            <Select value={getValue('general.language', 'zh')} onValueChange={(v) => setValue('general.language', v)}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="zh">中文</SelectItem>
                <SelectItem value="en">English</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Monitor className="h-5 w-5" /> 外观主题</CardTitle>
          <CardDescription>选择平台界面的色彩模式</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-3">
            {([
              { key: 'light', label: '浅色', icon: Sun },
              { key: 'dark', label: '深色', icon: Moon },
              { key: 'system', label: '跟随系统', icon: Monitor },
            ] as const).map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => { setValue('general.theme', key); setTheme(key) }}
                className={cn(
                  'flex flex-col items-center gap-1.5 rounded-lg border-2 px-4 py-3 transition-colors',
                  getValue('general.theme') === key
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600'
                    : 'border-border hover:bg-muted/60'
                )}
              >
                <Icon className="h-5 w-5" />
                <span className="text-xs font-medium">{label}</span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <RuntimesSection />
      <MatrixSection />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5" /> 智能体默认配置</CardTitle>
          <CardDescription>新建智能体时预填充的系统提示词和行为参数</CardDescription>
        </CardHeader>
        <CardContent className="space-y-1">
          <SettingRow title="默认系统提示" desc="新建智能体的初始 systemPrompt" icon={Info}>
            <Textarea
              value={getValue('agent.defaultSystemPrompt')}
              onChange={(e) => setValue('agent.defaultSystemPrompt', e.target.value)}
              className="w-80 h-20 text-xs"
              placeholder="You are a helpful assistant."
            />
          </SettingRow>
          <Separator />
          <SettingRow title="自动启用" desc="新建智能体默认为活跃状态" icon={Bot}>
            <Switch checked={getBool('agent.autoEnable')} onCheckedChange={(v) => setValue('agent.autoEnable', String(v))} />
          </SettingRow>
        </CardContent>
      </Card>

      <SystemUpdateSection />
      <BackupSection />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Info className="h-5 w-5" /> 关于</CardTitle>
          <CardDescription>平台版本与技术栈信息</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {[
            { label: '平台版本', value: PLATFORM_VERSION },
            { label: '技术栈', value: 'Next.js + Prisma + Zustand + Tailwind CSS' },
            { label: '运行时支持', value: 'Hermes, OpenClaw, Dify, Coze, Ollama' },
          ].map(({ label, value }) => (
            <div key={label} className="flex justify-between">
              <span className="text-muted-foreground">{label}</span>
              <span className="font-mono text-xs">{value}</span>
            </div>
          ))}
          <div className="flex items-center gap-2 text-muted-foreground text-xs pt-2">
            <Github className="h-3.5 w-3.5" />
            <a
              href="https://github.com/t-agent" target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              github.com/t-agent
            </a>
          </div>
          <div className="text-xs text-muted-foreground mt-1">{PLATFORM_INFO.description}</div>
        </CardContent>
      </Card>

      {dirty.length > 0 && (
        <div className="flex gap-2 justify-end">
          <Button variant="outline" onClick={() => setValues({ ...snapshot.values })}>
            <RotateCcw className="h-4 w-4 mr-1" /> 重置
          </Button>
          <Button onClick={handleSave} disabled={saving} className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
            {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
            保存设置
          </Button>
        </div>
      )}
    </div>
  )
}
