'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Settings, Bot, Shield, Save, Loader2, RotateCcw } from 'lucide-react'

interface AgentConfig {
  id: string
  name: string
  type: string
  model: string
  temperature: number
  maxTokens: number
  status: string
}

interface PlatformSettings {
  defaultRuntime: string
  maxConcurrentAgents: number
  rateLimitPerMin: number
  enableAutoOptimize: boolean
  enableDreamModule: boolean
  enableMemoryModule: boolean
  logLevel: string
}

export default function PlatformConfigPage() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [agents, setAgents] = useState<AgentConfig[]>([])
  const [config, setConfig] = useState<PlatformSettings>({
    defaultRuntime: 'hermes',
    maxConcurrentAgents: 5,
    rateLimitPerMin: 20,
    enableAutoOptimize: true,
    enableDreamModule: false,
    enableMemoryModule: true,
    logLevel: 'info',
  })

  useEffect(() => {
    Promise.all([
      api<AgentConfig[]>('/api/agents'),
      api<PlatformSettings>('/api/settings/platform'),
    ])
      .then(([agentData, configData]) => {
        setAgents(agentData.slice(0, 10))
        if (configData) setConfig(configData)
        setLoading(false)
      })
      .catch((e) => {
        toast.error('加载配置失败', { description: e.message })
        setLoading(false)
      })
  }, [])

  const handleSave = async () => {
    setSaving(true)
    try {
      await api('/api/settings/platform', {
        method: 'PUT',
        body: JSON.stringify(config),
      })
      toast.success('配置已保存')
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5" /> 运行时配置
          </CardTitle>
          <CardDescription>配置智能体运行时的核心参数</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>默认运行时</Label>
              <Select
                value={config.defaultRuntime}
                onValueChange={(v) => setConfig({ ...config, defaultRuntime: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hermes">Hermes (内置)</SelectItem>
                  <SelectItem value="openclaw">OpenClaw</SelectItem>
                  <SelectItem value="dify">Dify</SelectItem>
                  <SelectItem value="coze">Coze</SelectItem>
                  <SelectItem value="ollama">Ollama (本地)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>最大并发智能体数</Label>
              <Input
                type="number"
                value={config.maxConcurrentAgents}
                onChange={(e) => setConfig({ ...config, maxConcurrentAgents: parseInt(e.target.value) || 1 })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>每分钟请求限制</Label>
              <Input
                type="number"
                value={config.rateLimitPerMin}
                onChange={(e) => setConfig({ ...config, rateLimitPerMin: parseInt(e.target.value) || 1 })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>日志级别</Label>
              <Select
                value={config.logLevel}
                onValueChange={(v) => setConfig({ ...config, logLevel: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="debug">Debug</SelectItem>
                  <SelectItem value="info">Info</SelectItem>
                  <SelectItem value="warn">Warn</SelectItem>
                  <SelectItem value="error">Error</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Separator />
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">自动优化</div>
                <div className="text-xs text-muted-foreground">pi-agent 对话后自动调整人格/规则</div>
              </div>
              <Switch
                checked={config.enableAutoOptimize}
                onCheckedChange={(v) => setConfig({ ...config, enableAutoOptimize: v })}
              />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">做梦模块</div>
                <div className="text-xs text-muted-foreground">智能体定期进行反思与知识内化</div>
              </div>
              <Switch
                checked={config.enableDreamModule}
                onCheckedChange={(v) => setConfig({ ...config, enableDreamModule: v })}
              />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">记忆模块</div>
                <div className="text-xs text-muted-foreground">跨对话记忆与上下文关联</div>
              </div>
              <Switch
                checked={config.enableMemoryModule}
                onCheckedChange={(v) => setConfig({ ...config, enableMemoryModule: v })}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-5 w-5" /> 智能体概览
          </CardTitle>
          <CardDescription>平台中已注册的智能体列表</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left py-2 px-3 font-medium text-muted-foreground">名称</th>
                  <th className="text-left py-2 px-3 font-medium text-muted-foreground">类型</th>
                  <th className="text-left py-2 px-3 font-medium text-muted-foreground">模型</th>
                  <th className="text-left py-2 px-3 font-medium text-muted-foreground">状态</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((a) => (
                  <tr key={a.id} className="border-b border-border/40">
                    <td className="py-2 px-3 font-medium">{a.name}</td>
                    <td className="py-2 px-3">
                      <Badge variant="outline" className="text-[10px]">{a.type}</Badge>
                    </td>
                    <td className="py-2 px-3 font-mono text-xs">{a.model}</td>
                    <td className="py-2 px-3">
                      <Badge variant={a.status === 'active' ? 'default' : 'secondary'} className="text-[10px]">
                        {a.status === 'active' ? '活跃' : '停用'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-2 justify-end">
        <Button variant="outline" onClick={() => window.location.reload()}>
          <RotateCcw className="h-4 w-4 mr-1" /> 重置
        </Button>
        <Button onClick={handleSave} disabled={saving} className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
          {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
          保存配置
        </Button>
      </div>
    </div>
  )
}
